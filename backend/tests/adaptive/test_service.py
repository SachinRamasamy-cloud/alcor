from contextlib import asynccontextmanager
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.modules.intelligence import repository as repo
from app.modules.intelligence.schemas import AdaptiveRankRequest
from app.modules.intelligence.service import adaptive_rank
from app.modules.intelligence.worker import Work, compute


def vector(strategy):
    return [1.,1.,1.,0.,0.,1.,0.,0.,None,None,None,None] + [strategy]*3 + [0.,1.,1.,0.,1.,1.,0.,1.,1.-strategy,0.,0.,0.,1.] + [None]*4


def setup(monkeypatch, size=90):
    owner, generation = uuid4(), uuid4()
    train = [dict(id=uuid4(),library_version=1,rating=9 if i%2 else 3,deleted_at=None,
                  feature_revision=1,values_json=vector(float(i%2))) for i in range(12)]
    work = Work(owner,'anime',uuid4(),generation,1,1,0,True,True,None,False,None,train,{},[r['id'] for r in train])
    stats, _, _ = compute(work)
    model = dict(enabled=True,version=1,generation=generation,model_generation=generation,
                 desired_revision=1,applied_revision=1,model_revision=1,model_epoch=1,current_epoch=1,
                 model_state='ready',statistics=stats.encode(),job_state=None)
    rows = []
    for i in range(size):
        identity = uuid4()
        rows.append(dict(id=identity,media_type='anime',payload=dict(id=str(identity),external_id=str(i+1),
          media_type='anime',title=f'Synthetic title {i}',genres=['Action','Fantasy'],total_units=12,
          source=dict(name='Test',url='https://example.test/title',retrieved_at='2026-01-01T00:00:00Z',is_fixture=True)),
          values_json=vector(float(i%2)),provenance={'safe_for_general_audience':True},
          status=None,ever_completed=None,deleted_at=None,dismissed=False))
    rows.sort(key=lambda r:r['id'])
    monkeypatch.setattr(repo,'model_row',AsyncMock(return_value=model))
    monkeypatch.setattr(repo,'preferences_row',AsyncMock(return_value=({},0)))
    async def corpus(session, user, kind, after, limit):
        assert user == owner and kind == 'anime'
        return [r for r in rows if after is None or str(r['id'])>after][:limit+1]
    async def features(session, user, kind, ids):
        assert user == owner
        return [r for r in rows if r['id'] in ids]
    monkeypatch.setattr(repo,'corpus_rows',corpus)
    monkeypatch.setattr(repo,'feature_rows',features)
    class Database:
        @asynccontextmanager
        async def transaction(self, user):
            assert user == owner
            yield object()
    settings = Settings(adaptive_learning_enabled=True, adaptive_rank_mode='pilot', adaptive_cursor_secret='test-secret-do-not-use-in-production-'*2)
    return owner, Database(), settings, rows, model


@pytest.mark.asyncio
async def test_serving_uses_current_eligibility_and_preserves_all_unread_candidates(monkeypatch):
    owner, database, settings, rows, _ = setup(monkeypatch)
    rows[0]['ever_completed'] = True; rows[0]['status'] = 'in_progress'  # rewatch
    rows[1]['dismissed'] = True
    rows[2]['provenance']['safe_for_general_audience'] = False
    first = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    assert first.status == 'ready' and len(first.items) == 24
    seen = [item.media.id for item in first.items]
    cursor = first.next_cursor
    while cursor:
        page = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime',cursor=cursor),settings)
        seen.extend(item.media.id for item in page.items)
        cursor = page.next_cursor
    assert len(seen) == len(set(seen)) == 87
    assert set(seen) == {r['id'] for r in rows[3:]}


@pytest.mark.asyncio
async def test_model_change_between_pages_forces_restart(monkeypatch):
    owner, database, settings, rows, model = setup(monkeypatch)
    first = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    model['model_revision'] = 2
    with pytest.raises(AppError) as error:
        await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime',cursor=first.next_cursor),settings)
    assert error.value.code == 'ADAPTIVE_CONTEXT_CHANGED'


@pytest.mark.asyncio
async def test_new_completion_after_scoring_is_rechecked(monkeypatch):
    owner, database, settings, rows, _ = setup(monkeypatch,size=2)
    original = repo.feature_rows
    async def changed(session,user,kind,ids):
        if ids:
            rows[0]['ever_completed'] = True
        return await original(session,user,kind,ids)
    monkeypatch.setattr(repo,'feature_rows',changed)
    result = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    assert rows[0]['id'] not in {item.media.id for item in result.items}


@pytest.mark.asyncio
async def test_profile_likes_not_hard_filters_but_exclusions_are(monkeypatch):
    owner, database, settings, rows, _ = setup(monkeypatch,size=3)
    monkeypatch.setattr(repo,'preferences_row',AsyncMock(return_value=({'preferred_genres':['Sports']},1)))
    result = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    assert len(result.items) == 3
    monkeypatch.setattr(repo,'preferences_row',AsyncMock(return_value=({'intelligence_profile':{'excluded_genres':['Fantasy']}},2)))
    result = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    assert not result.items


@pytest.mark.asyncio
async def test_missing_final_total_cannot_pass_a_strict_limit(monkeypatch):
    owner, database, settings, rows, _ = setup(monkeypatch,size=2)
    rows[0]['payload']['total_units'] = None
    result = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime',constraints={'max_units':24}),settings)
    assert [item.media.id for item in result.items] == [rows[1]['id']]


@pytest.mark.asyncio
async def test_consent_revocation_during_computation_does_not_publish(monkeypatch):
    owner, database, settings, rows, model = setup(monkeypatch,size=2)
    monkeypatch.setattr(repo,'model_row',AsyncMock(side_effect=[model,{**model,'enabled':False}]))
    with pytest.raises(AppError):
        await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)


@pytest.mark.asyncio
async def test_small_model_returns_honest_fallback(monkeypatch):
    owner, database, settings, rows, model = setup(monkeypatch,size=2)
    model['model_state'] = 'insufficient'
    result = await adaptive_rank(database,owner,AdaptiveRankRequest(media_type='anime'),settings)
    assert result.status == 'insufficient' and not result.items
