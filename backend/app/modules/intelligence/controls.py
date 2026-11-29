"""Versioned opt-in/out. Derived data can be removed without touching history."""
from uuid import uuid4

from sqlalchemy import text

from app.core.errors import AppError
from . import repository as repo
from .policy import status_name
from .schemas import AdaptiveStatus


def status_response(row, *, available=True):
    return AdaptiveStatus(available=available, enabled=bool(row and row['enabled']),
        version=row['version'] if row else 0, status=status_name(row) if available else 'disabled',
        model_revision=row.get('model_revision') if row else None,
        covered_ratings=(row.get('observations') or 0) if row else 0,
        waiting_for_features=(row.get('waiting') or 0) if row else 0)


async def read_status(database, user, kind, settings):
    if not settings.adaptive_learning_enabled:
        return status_response(None, available=False)
    async with database.transaction(user) as session:
        row = await repo.model_row(session, user, kind)
    return status_response(row)


async def change_control(database, user, kind, body, settings, *, rebuild=False):
    if not settings.adaptive_learning_enabled:
        raise AppError(503, 'ADAPTIVE_DISABLED', 'Personal learning is not available.')
    async with database.transaction(user) as session:
        await session.execute(text('SELECT pg_advisory_xact_lock(hashtextextended(:key,0))'),
                              {'key': f'adaptive:{user}:{kind}'})
        row = (await session.execute(text('''SELECT * FROM personal.taste_controls
            WHERE user_id=:user AND media_type=:kind FOR UPDATE'''), {'user': user, 'kind': kind})).mappings().one_or_none()
        expected = row['version'] if row else 0
        if body.expected_version != expected:
            raise AppError(409, 'CONFLICT', 'Review the latest personal learning setting.')
        enabled = row['enabled'] if rebuild and row else getattr(body, 'enabled', False)
        if rebuild and not enabled:
            raise AppError(409, 'CONFLICT', 'Enable personal learning before rebuilding.')
        if row and enabled == row['enabled'] and not rebuild:
            return status_response(await repo.model_row(session, user, kind))
        await session.execute(text('''
          INSERT INTO personal.taste_controls(user_id,media_type,enabled,generation)
          VALUES(:user,:kind,:enabled,:generation)
          ON CONFLICT(user_id,media_type) DO UPDATE SET enabled=:enabled,generation=:generation,
            version=personal.taste_controls.version+1,
            desired_revision=personal.taste_controls.desired_revision+1,updated_at=now()
        '''), {'user': user, 'kind': kind, 'enabled': enabled, 'generation': uuid4()})
        # Fences any in-flight worker. Delete only derived learning state.
        for table in ('taste_learning_jobs', 'taste_pending_changes', 'taste_applied_evidence', 'taste_models'):
            await session.execute(text(f'DELETE FROM personal.{table} WHERE user_id=:user AND media_type=:kind'),
                                  {'user': user, 'kind': kind})
        if enabled:
            await session.execute(text('''INSERT INTO personal.taste_learning_jobs(user_id,media_type,rebuilding)
              VALUES(:user,:kind,true)'''), {'user': user, 'kind': kind})
        result = status_response(await repo.model_row(session, user, kind))
    return result
