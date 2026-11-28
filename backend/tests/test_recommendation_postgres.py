"""Opt-in real PostgreSQL checks; no SQLite, mocked SQL or remote fallback.

Run after local migrations through 009 with ALCOR_RUN_INTEGRATION=1 and an
explicit loopback ALCOR_TEST_DATABASE_URL for the restricted runtime role.
All fixture rows are rolled back, even after a test fails. No DDL is applied.
"""
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from random import SystemRandom
from types import SimpleNamespace
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.modules.discovery.candidates import (
    CANDIDATE_STATE_SQL,
    candidate_payload,
    read_candidate_state,
)
from app.modules.discovery.exposures import ExposureBatch, record_exposures
from app.modules.discovery.schemas import SourceCandidate

pytestmark = [pytest.mark.integration, pytest.mark.skipif(
    os.getenv('ALCOR_RUN_INTEGRATION') != '1', reason='Real local PostgreSQL opt-in not enabled'
)]


@pytest_asyncio.fixture
async def pg():
    url = os.getenv('ALCOR_TEST_DATABASE_URL')
    if not url:
        pytest.fail('Set explicit loopback ALCOR_TEST_DATABASE_URL; no production/default fallback')
    target = make_url(url)
    if target.drivername != 'postgresql+asyncpg' or target.host not in {'127.0.0.1', '::1'}:
        pytest.fail('Only literal loopback PostgreSQL is authorized for this test')
    engine = create_async_engine(url, pool_size=1, max_overflow=0, hide_parameters=True)
    async with engine.connect() as connection:
        outer = await connection.begin()
        try:
            roles = (await connection.execute(text("""
              SELECT rolsuper,rolbypassrls,pg_has_role(current_user,'alcor_runtime','MEMBER') AS member
              FROM pg_roles WHERE rolname=current_user
            """))).mappings().one()
            assert not roles['rolsuper'] and not roles['rolbypassrls'] and roles['member']
            policies = (await connection.execute(text("""
              SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
              JOIN pg_namespace n ON n.oid=c.relnamespace
              WHERE n.nspname='personal' AND c.relname IN
              ('library_entries','recommendation_feedback','recommendation_exposures')
            """))).mappings().all()
            assert len(policies) == 3, 'Apply the reviewed local 009 migration first'
            assert all(row['relrowsecurity'] and row['relforcerowsecurity'] for row in policies)
            owner_a, owner_b, anime, manga = uuid4(), uuid4(), uuid4(), uuid4()
            external = str(SystemRandom().randrange(1_000_000_000, 1_900_000_000))
            for mid, kind in ((anime, 'anime'), (manga, 'manga')):
                await connection.execute(text("INSERT INTO catalogue.media(id,media_type,external_id,payload) VALUES(:id,:kind,:external,'{}'::jsonb)"), {'id': mid, 'kind': kind, 'external': f'anilist:{external}'})
                await connection.execute(text("INSERT INTO catalogue.source_ids(namespace,media_type,external_id,media_id) VALUES('anilist',:kind,:external,:id)"), {'id': mid, 'kind': kind, 'external': external})
            await connection.execute(text("SELECT set_config('alcor.user_id',:owner,true)"), {'owner': str(owner_a)})
            await connection.execute(text("INSERT INTO personal.library_entries(user_id,media_id,status,ever_completed) VALUES(:owner,:media,'in_progress',true)"), {'owner': owner_a, 'media': anime})

            class BoundDatabase:
                @asynccontextmanager
                async def transaction(self, user):
                    async with connection.begin_nested():
                        await connection.execute(text("SELECT set_config('alcor.user_id',:owner,true)"), {'owner': str(user)})
                        yield connection

            yield SimpleNamespace(database=BoundDatabase(), connection=connection, a=owner_a,
                                  b=owner_b, anime=anime, manga=manga, external=external)
        finally:
            await outer.rollback()
    await engine.dispose()


async def test_real_identity_lookup_rewatch_typed_ids_unknown_and_zero_writes(pg):
    refs = [SourceCandidate(media_type=kind, external_id=pg.external) for kind in ('anime', 'manga')]
    refs.append(SourceCandidate(media_type='anime', external_id='2147483647'))
    before = await pg.connection.scalar(text('SELECT count(*) FROM catalogue.media'))
    result = await read_candidate_state(pg.database, pg.a, refs, 'new_to_me', True)
    assert result.items[0].canonical_id == pg.anime
    assert result.items[0].ever_completed and not result.items[0].include
    assert result.items[1].canonical_id == pg.manga and result.items[1].include
    assert result.items[1].personal_history == 'unrecorded'
    after = await pg.connection.scalar(text('SELECT count(*) FROM catalogue.media'))
    assert before == after
    other = await read_candidate_state(pg.database, pg.b, refs[:2], 'new_to_me', True)
    assert all(item.include and item.ever_completed is None for item in other.items)
    async with pg.database.transaction(pg.b) as connection:
        assert await connection.scalar(text('SELECT count(*) FROM personal.library_entries WHERE user_id=:a'), {'a': pg.a}) == 0


async def test_real_exposure_retry_day_dedup_and_owner_rls(pg):
    now = datetime.now(UTC)
    values = dict(event_id=uuid4(), media_type='anime', external_id=pg.external, kind='favorites', context_hash='a' * 64, observed_at=now)
    body = ExposureBatch(events=[values])
    settings = SimpleNamespace(recommendation_exposure_day_policy='utc')
    first = await record_exposures(pg.database, pg.a, body, settings, now=now)
    second = await record_exposures(pg.database, pg.a, body, settings, now=now)
    third = await record_exposures(pg.database, pg.a, ExposureBatch(events=[{**values, 'event_id': uuid4()}]), settings, now=now)
    assert first.accepted == 1 and second.unchanged == 1 and third.unchanged == 1
    async with pg.database.transaction(pg.b) as connection:
        assert await connection.scalar(text('SELECT count(*) FROM personal.recommendation_exposures WHERE user_id=:a'), {'a': pg.a}) == 0
        with pytest.raises(DBAPIError):
            async with connection.begin_nested():
                await connection.execute(text("""
                  INSERT INTO personal.recommendation_exposures
                  (user_id,event_id,namespace,media_type,external_id,kind,context_hash,first_seen_at,event_day)
                  VALUES(:a,:id,'anilist','anime',:external,'favorites',:hash,:now,:day)
                """), {'a': pg.a, 'id': uuid4(), 'external': pg.external, 'hash': 'b' * 64, 'now': now, 'day': now.date()})


async def test_real_read_query_explain_is_executable_not_a_speed_assertion(pg, tmp_path):
    import json

    refs = [SourceCandidate(media_type='anime', external_id=pg.external)]
    async with pg.database.transaction(pg.a) as connection:
        plan = await connection.scalar(text('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + CANDIDATE_STATE_SQL), {'user': pg.a, 'candidates': candidate_payload(refs)})
    assert plan[0]['Plan']['Actual Rows'] == 1
    (tmp_path / 'candidate-state-explain.json').write_text(json.dumps(plan, indent=2))
