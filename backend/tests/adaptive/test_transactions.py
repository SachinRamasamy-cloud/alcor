"""Execute mutation/worker code at controlled SQL seams; not PostgreSQL tests."""
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.intelligence import controls, ingestion, repository, worker
from app.modules.intelligence.schemas import AdaptiveControlWrite, AdaptiveRebuild
from test_worker_compute import row, work


class Result:
    def __init__(self, value=None): self.value = value
    def mappings(self): return self
    def one_or_none(self): return self.value
    def all(self): return self.value or []
    def scalar_one_or_none(self): return self.value


class Bound:
    def __init__(self, owner, response=None, scalars=()):
        self.owner, self.calls = owner, []
        self.response = response or (lambda sql, args: None)
        self.scalars = iter(scalars)
    @asynccontextmanager
    async def transaction(self, owner):
        assert owner == self.owner
        yield self
    async def execute(self, query, args=None):
        sql = str(query); self.calls.append((sql, args or {}))
        return Result(self.response(sql, args or {}))
    async def scalar(self, query, args=None):
        self.calls.append((str(query), args or {}))
        return next(self.scalars)


@pytest.mark.parametrize('fence', ['generation', 'desired_revision', 'enabled', 'lease_token', 'lease_valid', 'epoch'])
async def test_worker_publication_rejects_every_changed_fence(fence):
    batch = work([row(uuid4(), 9, 1.)]); state, model, records = worker.compute(batch)
    control = dict(enabled=True, generation=batch.generation, desired_revision=batch.target)
    job = dict(lease_token=batch.token, lease_valid=True)
    epoch = batch.epoch
    if fence in control:
        control[fence] = False if fence == 'enabled' else uuid4() if fence == 'generation' else batch.target+1
    elif fence in job: job[fence] = uuid4() if fence == 'lease_token' else False
    else: epoch += 1
    database = Bound(batch.user, lambda sql, _: control if 'FROM personal.taste_controls' in sql else job,
                     [epoch])
    assert await worker.publish(database, batch, state, model, records) == 'superseded'
    assert not any(sql.lstrip().startswith(('INSERT','DELETE')) for sql, _ in database.calls)
    release = database.calls[-1]
    assert 'lease_token=:token' in release[0] and release[1]['token'] == batch.token


@pytest.mark.parametrize('pending', [False, True])
async def test_worker_publication_atomic_records_and_continuation(pending):
    batch = work([row(uuid4(), 9, 1.)]); state, model, records = worker.compute(batch)
    control = dict(enabled=True, generation=batch.generation, desired_revision=batch.target)
    job = dict(lease_token=batch.token, lease_valid=True)
    database = Bound(batch.user, lambda sql, _: control if 'FROM personal.taste_controls' in sql else job,
                     [batch.epoch, pending, 0])
    result = await worker.publish(database, batch, state, model, records)
    assert result == ('continued' if pending else 'published')
    sql, arguments = next(c for c in database.calls if 'INSERT INTO personal.taste_models' in c[0])
    assert arguments['state'] == ('building' if pending else 'insufficient')
    assert arguments['statistics'] == state.encode()
    assert arguments['revision'] == batch.revision+1
    assert all('library_entries' not in sql for sql, _ in database.calls)


async def test_failed_worker_keeps_safe_retry_and_forces_numerical_rebuild(monkeypatch):
    batch = work([], blob=b'corrupt')
    async def snapshot(*_): return batch
    monkeypatch.setattr(worker, 'snapshot', snapshot)
    database = Bound(batch.user)
    assert await worker.process_claim(database, batch.user, batch.kind, batch.token) == 'failed_attempt'
    sql, arguments = database.calls[-1]
    assert 'attempts>=5' in sql and 'lease_token=:token' in sql
    assert arguments['numerical'] and arguments['error'] == 'NUMERICAL_FAILURE'


async def test_opt_out_deletes_only_derived_data_and_stale_version_has_no_writes(monkeypatch):
    owner = uuid4(); stored = dict(enabled=True, version=3)
    database = Bound(owner, lambda sql, _: stored if 'SELECT *' in sql else None)
    settings = Settings(adaptive_learning_enabled=True)
    async def model(*_): return dict(enabled=False, version=4)
    monkeypatch.setattr(repository, 'model_row', model)
    result = await controls.change_control(database, owner, 'anime', AdaptiveControlWrite(enabled=False,expected_version=3),settings)
    assert not result.enabled and result.version == 4
    deletions = [sql for sql,_ in database.calls if sql.startswith('DELETE')]
    assert len(deletions) == 4 and all('personal.taste_' in sql for sql in deletions)
    assert not any('library_entries' in sql for sql,_ in database.calls)
    database.calls.clear()
    with pytest.raises(AppError):
        await controls.change_control(database,owner,'anime',AdaptiveControlWrite(enabled=False,expected_version=2),settings)
    assert not any(sql.lstrip().startswith(('INSERT','UPDATE','DELETE')) for sql,_ in database.calls)


async def test_rebuild_requires_existing_consent_and_enable_queues_backfill(monkeypatch):
    owner = uuid4(); database = Bound(owner)
    settings = Settings(adaptive_learning_enabled=True)
    with pytest.raises(AppError):
        await controls.change_control(database,owner,'anime',AdaptiveRebuild(expected_version=1),settings,rebuild=True)
    async def model(*_): return dict(enabled=True,version=1,model_revision=None)
    monkeypatch.setattr(repository,'model_row',model)
    database.calls.clear()
    result = await controls.change_control(database,owner,'anime',AdaptiveControlWrite(enabled=True,expected_version=0,acknowledge_rating_use=True),settings)
    assert result.status == 'pending'
    assert any('INSERT INTO personal.taste_learning_jobs' in sql for sql,_ in database.calls)


def document():
    return ingestion.FeatureImport(permission_id='owned-test-annotations',approval_reference='Original test authorship',source_kind='original_editorial',approved_at=datetime.now(UTC),annotations=[dict(media_id=uuid4(),attributes={'action':1.},author='Test author',reviewer='Test reviewer',evidence_reference='Independent fictional fixture',observed_at=datetime.now(UTC),safe_for_general_audience=True)])


async def test_feature_ingestion_is_idempotent_and_permission_revoke_is_guarded():
    body = document(); item = body.annotations[0]
    from app.algorithms.adaptive.features import FeatureVector
    prior = dict(enabled=True,description=body.approval_reference,source_kind=body.source_kind)
    existing = dict(values_json=list(FeatureVector.from_mapping(item.attributes).values),permission_id=body.permission_id,
        provenance=dict(author=item.author,reviewer=item.reviewer,evidence_reference=item.evidence_reference,safe_for_general_audience=True))
    database = Bound(None,lambda sql,_: prior if 'adaptive_permissions' in sql else existing if 'SELECT f.*' in sql else None,
                     [{'source':{'is_fixture':False}}])
    assert await ingestion.ingest(database,body) == 0
    assert not any(sql.lstrip().startswith('INSERT') for sql,_ in database.calls)
    prior['enabled'] = False
    with pytest.raises(ValueError,match='revoked'):
        await ingestion.ingest(database,body)


async def test_feature_ingestion_rejects_unknown_canonical_then_inserts_versioned_features():
    body = document()
    database = Bound(None,scalars=[None])
    with pytest.raises(ValueError,match='canonical'):
        await ingestion.ingest(database,body)
    # The caller rolls back that transaction, including any new permission row.
    database = Bound(None,scalars=[{'source':{'is_fixture':False}},1])
    assert await ingestion.ingest(database,body) == 1
    writes = [sql for sql,_ in database.calls if sql.lstrip().startswith('INSERT')]
    assert len(writes) == 3
    assert not any('INSERT INTO catalogue.media(' in sql for sql in writes)


def test_worker_rejects_missing_or_duplicate_evidence_rows():
    batch = work([row(uuid4(),9,1.)]); batch.ids.append(uuid4())
    with pytest.raises(ValueError,match='evidence batch'):
        worker.compute(batch)


@pytest.mark.parametrize('bad', [None,'rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','runtime_member','worker_member','dispatch_member'])
async def test_worker_refuses_privileged_or_wrong_credentials(bad):
    record = dict(rolsuper=False,rolbypassrls=False,rolcreatedb=False,rolcreaterole=False,rolreplication=False,
                  runtime_member=False,worker_member=True,dispatch_member=True)
    if bad is not None: record[bad] = not record[bad]
    connection = Bound(None,lambda *_:record)
    class Engine:
        @asynccontextmanager
        async def connect(self): yield connection
    database = SimpleNamespace(engine=Engine())
    if bad is None:
        await worker.validate_worker_role(database)
    else:
        with pytest.raises(ValueError,match='restricted'): await worker.validate_worker_role(database)
