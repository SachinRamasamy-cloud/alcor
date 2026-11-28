from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.discovery.exposures import (
    ExposureBatch,
    ExposureEvent,
    exposure_policy,
    prepare_events,
    record_exposures,
)

NOW = datetime(2026, 11, 27, 12, 0, tzinfo=UTC)


def event(**kwargs):
    return ExposureEvent(**{
        'namespace': 'anilist', 'media_type': 'anime', 'external_id': '1',
        'event_id': uuid4(), 'kind': 'favorites', 'context_hash': 'a' * 64,
        'observed_at': NOW, **kwargs,
    })


def test_telemetry_disabled_by_default_and_explicit_utc_policy():
    assert not exposure_policy(Settings()).enabled
    policy = exposure_policy(Settings(recommendation_exposure_day_policy='utc'))
    assert policy.enabled and policy.day_policy == 'utc'
    assert (policy.visible_ratio, policy.dwell_ms, policy.retention_days) == (0.5, 1000, 90)
    with pytest.raises(ValidationError):
        Settings(recommendation_exposure_day_policy='server-local')


def test_utc_day_is_not_user_or_server_local_day():
    observed = datetime.fromisoformat('2026-11-27T00:15:00+05:30')
    item = prepare_events([event(observed_at=observed)], NOW)[0]
    assert item['event_day'] == '2026-11-26'
    assert item['first_seen_at'] == '2026-11-26T18:45:00+00:00'


@pytest.mark.parametrize('delta', [timedelta(hours=-24, microseconds=-1), timedelta(minutes=5, microseconds=1)])
def test_old_or_implausibly_future_events_rejected(delta):
    with pytest.raises(AppError) as error:
        prepare_events([event(observed_at=NOW + delta)], NOW)
    assert error.value.status == 422


@pytest.mark.parametrize('delta', [timedelta(hours=-24), timedelta(minutes=5)])
def test_timestamp_boundaries_are_inclusive(delta):
    assert len(prepare_events([event(observed_at=NOW + delta)], NOW)) == 1


def test_day_context_and_media_type_form_distinct_events():
    events = [event(), event(media_type='manga'), event(context_hash='b' * 64),
              event(observed_at=NOW - timedelta(days=1))]
    assert len(prepare_events(events, NOW)) == 4


def test_same_card_context_day_dedupes_different_browser_ids():
    events = [event(), event(observed_at=NOW + timedelta(seconds=1))]
    assert len(prepare_events(events, NOW)) == 1


def test_reused_event_id_with_different_semantics_rejected():
    first = event()
    with pytest.raises(AppError) as error:
        prepare_events([first, event(event_id=first.event_id, external_id='2')], NOW)
    assert error.value.code == 'CONFLICT'


def test_repeated_identical_event_is_idempotent():
    first = event()
    assert len(prepare_events([first, first], NOW)) == 1


@pytest.mark.parametrize('patch', [{'context_hash': 'x' * 64}, {'context_hash': 'a' * 65},
                                 {'kind': 'other'}, {'user_id': str(uuid4())},
                                 {'notes': 'private'}, {'observed_at': datetime(2026, 11, 27)}])
def test_exposure_contract_rejects_unapproved_or_unbounded_fields(patch):
    with pytest.raises(ValidationError):
        event(**patch)


def test_batch_is_bounded():
    with pytest.raises(ValidationError):
        ExposureBatch(events=[])
    with pytest.raises(ValidationError):
        ExposureBatch(events=[event()] * 101)


async def test_disabled_policy_never_touches_database():
    class Never:
        def transaction(self, user):
            raise AssertionError('Disabled telemetry must not access storage')
    with pytest.raises(AppError) as error:
        await record_exposures(Never(), uuid4(), ExposureBatch(events=[event()]), Settings(), now=NOW)
    assert error.value.code == 'EXPOSURES_DISABLED'


async def test_batch_service_uses_owned_dedupe_and_retention_not_catalogue_writes():
    owner = uuid4()
    first = event()
    calls = []
    class Database:
        @asynccontextmanager
        async def transaction(self, user):
            assert user == owner
            yield self
        async def execute(self, statement, values):
            sql = str(statement); calls.append((sql, values))
            if sql.startswith('\nINSERT'):
                return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: [first.event_id]))
            return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: []))
    result = await record_exposures(Database(), owner, ExposureBatch(events=[first, first]),
                                   Settings(recommendation_exposure_day_policy='utc'), now=NOW)
    assert result.accepted == 1 and result.unchanged == 1
    assert len(calls) == 4
    assert all('catalogue.' not in sql and 'library_entries' not in sql for sql, _ in calls)
    assert calls[-1][1]['cutoff'] == NOW - timedelta(days=90)
    assert calls[-1][1]['user'] == owner


async def test_retry_id_collision_with_existing_row_rejected_before_insert():
    first = event()
    class Database:
        @asynccontextmanager
        async def transaction(self, user):
            yield self
        async def execute(self, statement, values):
            sql = str(statement)
            assert not sql.startswith('\nINSERT')
            existing = dict(event_id=first.event_id, namespace='anilist', media_type='anime',
                            external_id='2', kind='favorites', context_hash='a' * 64, event_day=NOW.date())
            return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: [existing]))
    with pytest.raises(AppError) as error:
        await record_exposures(Database(), uuid4(), ExposureBatch(events=[first]),
                               Settings(recommendation_exposure_day_policy='utc'), now=NOW)
    assert error.value.code == 'CONFLICT'
