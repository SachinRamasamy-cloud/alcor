from contextlib import asynccontextmanager
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.auth import current_user
from app.core.config import Settings
from app.core.errors import AppError, app_error_handler
from app.infrastructure.body_limit import BoundedCandidateBodyMiddleware
from app.infrastructure.rate_policy import private_rate_policy
from app.modules.intelligence.controls import status_response
from app.modules.intelligence.cursors import context_hash, decode_cursor, encode_cursor
from app.modules.intelligence.policy import status_name
from app.modules.intelligence.schemas import AdaptiveControlWrite, AdaptiveRankRequest
from app.routing import create_api

SECRET = 'cursor-test-secret-not-production-' * 2


def client(authenticated=True):
    app = create_api()
    app.state.settings = Settings()
    class NoDatabase:
        @asynccontextmanager
        async def transaction(self, user):
            raise AssertionError('Disabled endpoint must never access new tables')
            yield  # noqa: unreachable; async-contextmanager shape
    app.state.database = NoDatabase()
    if authenticated:
        app.dependency_overrides[current_user] = lambda: uuid4()
    @app.middleware('http')
    async def request_id(request, call_next):
        request.state.request_id = 'adaptive-test'
        return await call_next(request)
    app.add_exception_handler(AppError, app_error_handler)
    app.add_middleware(BoundedCandidateBodyMiddleware)
    return TestClient(app)


def test_disabled_routes_are_no_schema_reads():
    with client() as api:
        result = api.get('/api/v1/me/adaptive/anime')
        assert result.status_code == 200
        assert result.headers['cache-control'] == 'private, no-store'
        assert result.json()['status'] == 'disabled'
        assert api.post('/api/v1/me/adaptive/rank', json={'media_type':'anime'}).json()['status'] == 'disabled'
        assert api.put('/api/v1/me/adaptive/anime', json={
            'enabled':True,'expected_version':0,'acknowledge_rating_use':True}).status_code == 503


def test_auth_input_bounds_and_no_vectors_or_owner():
    with client(False) as api:
        assert api.get('/api/v1/me/adaptive/anime').status_code == 401
    with client() as api:
        for extra in ({'user_id':str(uuid4())}, {'features':[1.] * 65}, {'rating':10}):
            assert api.post('/api/v1/me/adaptive/rank', json={'media_type':'anime', **extra}).status_code == 422
        assert api.post('/api/v1/me/adaptive/rank', content=b' ' * 65537).status_code == 413
        assert api.get('/api/v1/me/adaptive/invalid').status_code == 422


def test_consent_and_media_namespace():
    with pytest.raises(ValidationError):
        AdaptiveControlWrite(enabled=True, expected_version=0)
    assert AdaptiveControlWrite(enabled=False, expected_version=1).enabled is False
    with pytest.raises(ValidationError):
        AdaptiveRankRequest(media_type='anime', candidates=[{'media_type':'manga','external_id':'1'}])
    with pytest.raises(ValidationError):
        AdaptiveRankRequest(media_type='anime', cursor='x', candidates=[{'media_type':'anime','external_id':'1'}])
    assert private_rate_policy('POST','/api/v1/me/adaptive/rank')[0] == 'read-batch'
    assert private_rate_policy('POST','/api/v1/me/adaptive/anime/rebuild')[0] == 'write'


def test_cursor_is_signed_scoped_expiring_and_bounded():
    owner = uuid4(); generation = uuid4()
    body = AdaptiveRankRequest(media_type='anime')
    model = {'generation':generation,'model_revision':1,'current_epoch':2}
    fingerprint = context_hash(owner, body, model, 0)
    state = {'context':fingerprint,'remaining':[str(uuid4())],'seen':[], 'has_more':False,'after':None,'provider_ids':[]}
    token = encode_cursor(state, SECRET, now=100)
    assert decode_cursor(token, SECRET, fingerprint, now=101)['remaining'] == state['remaining']
    for changed_token, secret, context, now in [
        (token[:-5]+'aaaaa',SECRET,fingerprint,101), (token,'different',fingerprint,101),
        (token,SECRET,context_hash(uuid4(),body,model,0),101),
        (token,SECRET,context_hash(owner,body,{**model,'model_revision':2},0),101),
        (token,SECRET,context_hash(owner,body,model,1),101), (token,SECRET,fingerprint,1001),
    ]:
        with pytest.raises(AppError):
            decode_cursor(changed_token,secret,context,now=now)


def test_status_never_serves_stale_or_revoked_models():
    generation = uuid4()
    row = dict(enabled=True,version=1,generation=generation,model_generation=generation,
        model_revision=3,model_epoch=4,current_epoch=4,applied_revision=5,desired_revision=5,
        model_state='ready',job_state=None,observations=12,waiting=0)
    assert status_name(row) == 'ready'
    assert status_response(row).covered_ratings == 12
    for changes in ({'current_epoch':5},{'desired_revision':6},{'model_generation':uuid4()},{'model_state':'building'}):
        assert status_name({**row, **changes}) == 'pending'
    assert status_name({**row,'enabled':False}) == 'opted_out'
    assert status_name({**row,'job_state':'failed'}) == 'failed'
    assert status_name(None) == 'opted_out'


def test_rank_configuration_requires_secret_and_learning():
    with pytest.raises(ValidationError):
        Settings(adaptive_rank_mode='pilot')
    with pytest.raises(ValidationError):
        Settings(adaptive_learning_enabled=True, adaptive_rank_mode='pilot')
    settings = Settings(adaptive_learning_enabled=True,adaptive_rank_mode='pilot',adaptive_cursor_secret=SECRET)
    assert settings.adaptive_rank_mode == 'pilot'


def test_openapi_contains_new_bounds_without_touching_old_routes():
    schema = create_api().openapi()
    assert '/api/v1/me/candidate-state' in schema['paths']
    assert '/api/v1/me/adaptive/rank' in schema['paths']
    body = schema['components']['schemas']['AdaptiveRankRequest']
    assert body['additionalProperties'] is False
    assert body['properties']['candidates']['maxItems'] == 100
    assert body['properties']['cursor']['anyOf'][0]['maxLength'] == 32768
