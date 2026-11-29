"""Durable, coalescing, owner-scoped rating worker with optimistic publication.

No provider requests. CPU work runs outside database transactions. A generation,
source epoch, desired revision and lease-token check fences every publication.
"""
import asyncio
import json
from dataclasses import dataclass

from sqlalchemy import text

from . import repository as repo

BATCH_SIZE = 256


@dataclass
class Work:
    user: object
    kind: str
    token: object
    generation: object
    target: int
    epoch: int
    revision: int
    reset: bool
    rebuilding: bool
    after: object
    more_backfill: bool
    blob: bytes | None
    rows: list
    previous: dict
    ids: list


async def snapshot(database, user, kind, token):
    async with database.transaction(user) as session:
        row = await repo.model_row(session, user, kind)
        job = (await session.execute(text('''SELECT * FROM personal.taste_learning_jobs
          WHERE user_id=:user AND media_type=:kind AND state='running'
          AND lease_token=:token AND lease_until>now()'''),
          {'user': user, 'kind': kind, 'token': token})).mappings().one_or_none()
        if not row or not row['enabled'] or not job:
            return None
        incompatible = (row['model_revision'] is None or row['model_epoch'] != row['current_epoch']
                        or row['model_generation'] != row['generation'])
        rebuilding = job['rebuilding'] or incompatible
        after = None if incompatible else job['rebuild_after']
        reset = rebuilding and after is None
        if rebuilding:
            keys = (await session.execute(text('''
              SELECT e.media_id FROM personal.library_entries e JOIN catalogue.media m ON m.id=e.media_id
              WHERE e.user_id=:user AND m.media_type=:kind AND e.rating IS NOT NULL AND e.deleted_at IS NULL
                AND (CAST(:after AS uuid) IS NULL OR e.media_id>CAST(:after AS uuid))
              ORDER BY e.media_id LIMIT :limit
            '''), {'user': user, 'kind': kind, 'after': after, 'limit': BATCH_SIZE + 1})).scalars().all()
            more = len(keys) > BATCH_SIZE
            ids = list(keys[:BATCH_SIZE])
            after = ids[-1] if ids else after
        else:
            ids = list((await session.execute(text('''
              SELECT media_id FROM personal.taste_pending_changes
              WHERE user_id=:user AND media_type=:kind AND desired_revision<=:target
              ORDER BY desired_revision,media_id LIMIT :limit
            '''), {'user': user, 'kind': kind, 'target': row['desired_revision'], 'limit': BATCH_SIZE})).scalars().all())
            more = False
        rows = await repo.training_rows(session, user, kind, ids)
        previous = {} if reset else {
            record['media_id']: dict(record)
            for record in (await session.execute(text('''
              SELECT * FROM personal.taste_applied_evidence WHERE user_id=:user
              AND media_type=:kind AND media_id=ANY(CAST(:ids AS uuid[]))
            '''), {'user': user, 'kind': kind, 'ids': ids})).mappings().all()
        }
        return Work(user, kind, token, row['generation'], row['desired_revision'], row['current_epoch'],
                    row['model_revision'] or 0, reset, rebuilding, after, more,
                    None if reset else bytes(row['statistics']), [dict(r) for r in rows], previous, ids)


def compute(work: Work):
    from app.algorithms.adaptive.features import FeatureVector, normalize_rating
    from app.algorithms.adaptive.learner import fit
    from app.algorithms.adaptive.statistics import Statistics

    state = Statistics.empty() if work.reset else Statistics.decode(work.blob)
    # A dropped SQL row must not silently retain or erase one old contribution.
    if len(work.ids) != len(set(work.ids)) or {r['id'] for r in work.rows} != set(work.ids) or len(work.rows) != len(work.ids):
        raise ValueError('Incomplete or duplicate training evidence batch')
    applied = []
    for row in work.rows:
        old = work.previous.get(row['id'])
        old_observation = None
        if old and old['used']:
            old_observation = FeatureVector(tuple(old['values_json'])).encode(), normalize_rating(old['rating'])
        active = row['library_version'] is not None and row['rating'] is not None and row['deleted_at'] is None
        features = FeatureVector(tuple(row['values_json'])) if row['values_json'] is not None else None
        used = bool(active and features and features.usable)
        new_observation = (features.encode(), normalize_rating(row['rating'])) if used else None
        state = state.replace(old_observation, new_observation)
        if active:
            applied.append({'media_id': str(row['id']), 'library_version': row['library_version'],
                'rating': row['rating'], 'feature_revision': row['feature_revision'],
                'values_json': row['values_json'], 'used': used})
    model = fit(state)
    return state, model, applied


async def publish(database, work: Work, state, model, applied):
    args = {'user': work.user, 'kind': work.kind, 'token': work.token}
    async with database.transaction(work.user) as session:
        # Same lock order as mutation triggers: control -> job; never lock library.
        control = (await session.execute(text('''SELECT * FROM personal.taste_controls
          WHERE user_id=:user AND media_type=:kind FOR UPDATE'''), args)).mappings().one_or_none()
        job = (await session.execute(text('''SELECT *,lease_until>now() AS lease_valid
          FROM personal.taste_learning_jobs WHERE user_id=:user AND media_type=:kind FOR UPDATE'''), args)).mappings().one_or_none()
        epoch = await session.scalar(text('SELECT epoch FROM catalogue.adaptive_feature_epoch WHERE singleton'))
        if (not control or not control['enabled'] or control['generation'] != work.generation
            or control['desired_revision'] != work.target or epoch != work.epoch
            or not job or job['lease_token'] != work.token or not job['lease_valid']):
            await repo.release_claim(session, work.user, work.kind, work.token)
            return 'superseded'
        if work.reset:
            await session.execute(text('DELETE FROM personal.taste_applied_evidence WHERE user_id=:user AND media_type=:kind'), args)
        if work.ids:
            await session.execute(text('''DELETE FROM personal.taste_applied_evidence
              WHERE user_id=:user AND media_type=:kind AND media_id=ANY(CAST(:ids AS uuid[]))'''), {**args, 'ids': work.ids})
        if applied:
            await session.execute(text('''
              INSERT INTO personal.taste_applied_evidence(user_id,media_type,media_id,library_version,rating,feature_revision,values_json,used)
              SELECT :user,:kind,i.media_id,i.library_version,i.rating,i.feature_revision,i.values_json,i.used
              FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS i(media_id uuid,library_version integer,rating smallint,feature_revision bigint,values_json jsonb,used boolean)
            '''), {**args, 'rows': json.dumps(applied)})
        if work.ids:
            await session.execute(text('''DELETE FROM personal.taste_pending_changes
              WHERE user_id=:user AND media_type=:kind AND desired_revision<=:target
              AND media_id=ANY(CAST(:ids AS uuid[]))'''), {**args, 'ids': work.ids, 'target': work.target})
        pending = await session.scalar(text('''SELECT EXISTS(SELECT 1 FROM personal.taste_pending_changes
          WHERE user_id=:user AND media_type=:kind)'''), args)
        waiting = await session.scalar(text('''SELECT count(*) FROM personal.taste_applied_evidence
          WHERE user_id=:user AND media_type=:kind AND NOT used'''), args)
        more = work.more_backfill or pending
        await session.execute(text('''
          INSERT INTO personal.taste_models(user_id,media_type,generation,epoch,revision,applied_revision,state,observations,waiting,statistics)
          VALUES(:user,:kind,:generation,:epoch,:revision,:target,:state,:observations,:waiting,:statistics)
          ON CONFLICT(user_id,media_type) DO UPDATE SET generation=excluded.generation,epoch=excluded.epoch,
            revision=excluded.revision,applied_revision=excluded.applied_revision,state=excluded.state,
            observations=excluded.observations,waiting=excluded.waiting,statistics=excluded.statistics,updated_at=now()
        '''), {**args, 'generation': work.generation, 'epoch': work.epoch, 'revision': work.revision+1,
               'target': work.target, 'state': 'building' if more else 'ready' if model.ready else 'insufficient',
               'observations': state.n, 'waiting': waiting, 'statistics': state.encode()})
        if more:
            await session.execute(text('''UPDATE personal.taste_learning_jobs SET state='ready',available_at=now(),
              lease_token=NULL,lease_until=NULL,attempts=0,last_error=NULL,
              rebuilding=:rebuilding,rebuild_after=:after WHERE user_id=:user AND media_type=:kind'''),
              {**args, 'rebuilding': work.more_backfill, 'after': work.after if work.more_backfill else None})
        else:
            await session.execute(text('DELETE FROM personal.taste_learning_jobs WHERE user_id=:user AND media_type=:kind'), args)
    return 'continued' if more else 'published'


async def process_claim(database, user, kind, token):
    try:
        work = await snapshot(database, user, kind, token)
        if work is None:
            return 'superseded'
        state, model, applied = await asyncio.to_thread(compute, work)
        return await publish(database, work, state, model, applied)
    except Exception as exc:
        numerical = isinstance(exc, (ValueError, ArithmeticError))
        async with database.transaction(user) as session:
            await session.execute(text('''
              UPDATE personal.taste_learning_jobs SET state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'ready' END,
                available_at=now()+least(300,power(2,least(attempts,8))) * interval '1 second',
                lease_token=NULL,lease_until=NULL,last_error=:error,
                rebuilding=CASE WHEN :numerical THEN true ELSE rebuilding END,
                rebuild_after=CASE WHEN :numerical THEN NULL ELSE rebuild_after END
              WHERE user_id=:user AND media_type=:kind AND lease_token=:token
            '''), {'user': user, 'kind': kind, 'token': token, 'numerical': numerical,
                   'error': 'NUMERICAL_FAILURE' if numerical else 'WORKER_FAILURE'})
        # Do not log raw database exceptions or private evidence.
        return 'failed_attempt'


async def validate_worker_role(database):
    """Refuse runtime/admin credentials instead of relying on deployment intent."""
    async with database.engine.connect() as connection:
        role = (await connection.execute(text("""
          SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,
            pg_has_role(current_user,'alcor_runtime','MEMBER') AS runtime_member,
            pg_has_role(current_user,'alcor_adaptive_worker','MEMBER') AS worker_member,
            pg_has_role(current_user,'alcor_adaptive_dispatch','MEMBER') AS dispatch_member
          FROM pg_roles WHERE rolname=current_user
        """))).mappings().one_or_none()
    if (not role or any(role[key] for key in ('rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','runtime_member'))
            or not role['worker_member'] or not role['dispatch_member']):
        raise ValueError('Use a dedicated restricted adaptive worker login, never runtime or migration credentials')


async def run_once(database):
    # This connection uses the dedicated dispatcher membership; no caller-supplied
    # owner ID is passed to either security-definer function.
    async with database.engine.begin() as connection:
        await connection.execute(text('SELECT personal.adaptive_reconcile()'))
        claim = (await connection.execute(text('SELECT * FROM personal.adaptive_claim()'))).mappings().one_or_none()
    if not claim:
        return 'idle'
    return await process_claim(database, claim['user_id'], claim['media_type'], claim['lease_token'])
