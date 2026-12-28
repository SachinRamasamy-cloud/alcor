"""Opt-in, rollback-only tests against a separately migrated local test database.

No default URLs and no schema changes. Require ALCOR_RUN_ADAPTIVE_INTEGRATION=1,
ALCOR_ADAPTIVE_TEST_DATABASE_URL, literal loopback, and a database name starting
alcor_adaptive_test. The maintenance connection SET LOCAL ROLEs into each tested
restricted role; it never asserts isolation while running as a superuser.
"""
import json
import os
from contextlib import asynccontextmanager
from types import SimpleNamespace
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.modules.intelligence.controls import change_control, read_status
from app.modules.intelligence.schemas import AdaptiveControlWrite, AdaptiveRankRequest
from app.modules.intelligence.service import adaptive_rank
from app.modules.intelligence.worker import process_claim
from test_worker_compute import vector

pytestmark = [pytest.mark.integration, pytest.mark.skipif(
    os.getenv('ALCOR_RUN_ADAPTIVE_INTEGRATION') != '1',
    reason='Real dedicated local PostgreSQL adaptive integration is not enabled')]


@pytest_asyncio.fixture
async def pg():
    target = os.getenv('ALCOR_ADAPTIVE_TEST_DATABASE_URL')
    if not target:
        pytest.fail('Explicit dedicated local database URL required')
    url = make_url(target)
    if url.drivername != 'postgresql+asyncpg' or url.host not in {'127.0.0.1','::1'} or not (url.database or '').startswith('alcor_adaptive_test'):
        pytest.fail('Only an explicitly named loopback adaptive test database is allowed')
    engine = create_async_engine(target, pool_size=1, max_overflow=0, hide_parameters=True)
    async with engine.connect() as connection:
        outer = await connection.begin()
        try:
            assert await connection.scalar(text('SELECT version_num FROM alembic_version')) == '011_adaptive_learning'
            assert await connection.scalar(text('SELECT count(*) FROM personal.taste_learning_jobs')) == 0, 'Use an isolated test database'
            owner, other, permission = uuid4(), uuid4(), 'fixture-'+str(uuid4())
            await connection.execute(text("INSERT INTO catalogue.adaptive_permissions(id,description,enabled,source_kind,approved_at) VALUES(:p,'Original synthetic test features',true,'original_editorial',now())"),{'p':permission})
            ids = [uuid4() for _ in range(14)]
            for i, mid in enumerate(ids):
                payload = dict(id=str(mid),external_id=str(mid),media_type='anime',title=f'Synthetic {i}',genres=['Action'],total_units=12,
                  source=dict(name='Original fixture',url='https://example.test/',retrieved_at='2026-01-01T00:00:00Z',is_fixture=True))
                await connection.execute(text("INSERT INTO catalogue.media(id,media_type,external_id,payload) VALUES(:id,'anime',:external,CAST(:payload AS jsonb))"),{'id':mid,'external':str(mid),'payload':json.dumps(payload)})
                await connection.execute(
                    text("INSERT INTO catalogue.media_feature_revisions(media_id,schema_id,revision,values_json,permission_id,provenance,observed_at) VALUES(:id,'narrative-v1',1,CAST(:v AS jsonb),:p,CAST(:provenance AS jsonb),now())"),
                    {'id': mid, 'v': json.dumps(vector(float(i % 2))), 'p': permission,
                     'provenance': json.dumps({'safe_for_general_audience': True})},
                )
                await connection.execute(text("INSERT INTO catalogue.media_feature_heads VALUES(:id,'narrative-v1',1)"),{'id':mid})

            class Bound:
                def __init__(self, role): self.role = role
                @asynccontextmanager
                async def transaction(self, user):
                    assert self.role in {'alcor_runtime','alcor_adaptive_worker'}
                    try:
                        async with connection.begin_nested():
                            await connection.execute(text('SET LOCAL ROLE '+self.role))
                            assert await connection.scalar(text('SELECT current_user')) == self.role
                            await connection.execute(text("SELECT set_config('alcor.user_id',:u,true)"),{'u':str(user)})
                            yield connection
                    finally:
                        await connection.execute(text('RESET ROLE'))
            runtime, worker = Bound('alcor_runtime'), Bound('alcor_adaptive_worker')
            settings = Settings(adaptive_learning_enabled=True, adaptive_rank_mode='pilot',adaptive_cursor_secret='local-test-not-a-deployed-secret-'*2)
            async with runtime.transaction(owner) as c:
                for i, mid in enumerate(ids[:12]):
                    await c.execute(text("INSERT INTO personal.library_entries(user_id,media_id,status,rating,ever_completed) VALUES(:u,:m,'completed',:r,true)"),{'u':owner,'m':mid,'r':9 if i%2 else 3})
            await change_control(runtime,owner,'anime',AdaptiveControlWrite(enabled=True,expected_version=0,acknowledge_rating_use=True),settings)

            async def claim():
                try:
                    await connection.execute(text('SET LOCAL ROLE alcor_adaptive_dispatch'))
                    result = (await connection.execute(text('SELECT * FROM personal.adaptive_claim()'))).mappings().one()
                    assert result['user_id'] == owner
                    return result
                finally:
                    await connection.execute(text('RESET ROLE'))
            async def train():
                result = await claim()
                return await process_claim(worker,result['user_id'],result['media_type'],result['lease_token'])
            yield SimpleNamespace(connection=connection,runtime=runtime,worker=worker,owner=owner,other=other,ids=ids,settings=settings,train=train,claim=claim,permission=permission)
        finally:
            await outer.rollback()
    await engine.dispose()


async def test_real_train_serve_correction_removal_and_no_read_inserts(pg):
    assert await pg.train() == 'published'
    status = await read_status(pg.runtime,pg.owner,'anime',pg.settings)
    assert status.status == 'ready' and status.covered_ratings == 12
    before = await pg.connection.scalar(text('SELECT count(*) FROM catalogue.media'))
    page = await adaptive_rank(pg.runtime,pg.owner,AdaptiveRankRequest(media_type='anime'),pg.settings)
    assert [i.media.id for i in page.items] == [pg.ids[13],pg.ids[12]]
    assert before == await pg.connection.scalar(text('SELECT count(*) FROM catalogue.media'))
    async with pg.runtime.transaction(pg.owner) as connection:
        # No global flag is set: opted-in changes must remain queued during pauses.
        await connection.execute(text('UPDATE personal.library_entries SET rating=1,version=version+1 WHERE user_id=:u AND media_id=:m'),{'u':pg.owner,'m':pg.ids[1]})
    assert (await read_status(pg.runtime,pg.owner,'anime',pg.settings)).status == 'pending'
    assert await pg.train() == 'published'
    assert (await read_status(pg.runtime,pg.owner,'anime',pg.settings)).covered_ratings == 12
    async with pg.runtime.transaction(pg.owner) as connection:
        await connection.execute(text('UPDATE personal.library_entries SET rating=NULL,version=version+1 WHERE user_id=:u AND media_id=:m'),{'u':pg.owner,'m':pg.ids[1]})
    assert await pg.train() == 'published'
    assert (await read_status(pg.runtime,pg.owner,'anime',pg.settings)).covered_ratings == 11


async def test_real_rls_worker_privileges_and_runtime_cannot_claim(pg):
    await pg.train()
    for database in (pg.runtime,pg.worker):
        async with database.transaction(pg.other) as connection:
            assert await connection.scalar(text('SELECT count(*) FROM personal.taste_models WHERE user_id=:u'),{'u':pg.owner}) == 0
    async with pg.worker.transaction(pg.owner) as connection:
        assert await connection.scalar(text('SELECT count(rating) FROM personal.library_entries')) == 12
        with pytest.raises(DBAPIError):
            async with connection.begin_nested():
                await connection.execute(text('SELECT * FROM personal.library_entries'))
    async with pg.runtime.transaction(pg.owner) as connection:
        with pytest.raises(DBAPIError):
            async with connection.begin_nested():
                await connection.execute(text('SELECT * FROM personal.adaptive_claim()'))
        with pytest.raises(DBAPIError):
            async with connection.begin_nested():
                await connection.execute(text("INSERT INTO personal.taste_controls(user_id,media_type) VALUES(:other,'anime')"),{'other':pg.other})


async def test_real_rollback_preserves_rating_and_outbox_atomically(pg):
    await pg.train()
    with pytest.raises(RuntimeError):
        async with pg.runtime.transaction(pg.owner) as connection:
            await connection.execute(text('UPDATE personal.library_entries SET rating=1,version=version+1 WHERE user_id=:u AND media_id=:m'),{'u':pg.owner,'m':pg.ids[1]})
            raise RuntimeError('Rollback fixture')
    assert (await read_status(pg.runtime,pg.owner,'anime',pg.settings)).status == 'ready'
    async with pg.runtime.transaction(pg.owner) as connection:
        assert await connection.scalar(text('SELECT count(*) FROM personal.taste_learning_jobs')) == 0
        assert await connection.scalar(text('SELECT rating FROM personal.library_entries WHERE media_id=:id'),{'id':pg.ids[1]}) == 9


async def test_real_revocation_and_optout_fence_cached_model(pg):
    await pg.train()
    await pg.connection.execute(text('UPDATE catalogue.adaptive_permissions SET enabled=false WHERE id=:p'),{'p':pg.permission})
    assert (await adaptive_rank(pg.runtime,pg.owner,AdaptiveRankRequest(media_type='anime'),pg.settings)).status == 'pending'
    control = await read_status(pg.runtime,pg.owner,'anime',pg.settings)
    await change_control(pg.runtime,pg.owner,'anime',AdaptiveControlWrite(enabled=False,expected_version=control.version),pg.settings)
    async with pg.runtime.transaction(pg.owner) as connection:
        assert await connection.scalar(text('SELECT count(*) FROM personal.taste_models')) == 0
        assert await connection.scalar(text('SELECT count(*) FROM personal.library_entries')) == 12
