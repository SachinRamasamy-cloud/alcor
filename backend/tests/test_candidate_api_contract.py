"""Actual route/model serialization with a fake database boundary, not live auth/RLS."""
from contextlib import asynccontextmanager
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.auth import current_user
from app.core.config import Settings
from app.core.errors import AppError, app_error_handler
from app.infrastructure.body_limit import BoundedCandidateBodyMiddleware
from app.modules.discovery.service import DiscoveryService
from app.routing import create_api


def client(*, authenticated=True):
    api = create_api()
    @api.middleware('http')
    async def request_id(request, call_next):
        request.state.request_id = 'contract-test'
        return await call_next(request)
    api.add_exception_handler(AppError, app_error_handler)
    api.add_middleware(BoundedCandidateBodyMiddleware)
    owner = uuid4()
    if authenticated:
        api.dependency_overrides[current_user] = lambda: owner
    class Database:
        @asynccontextmanager
        async def transaction(self, user):
            assert user == owner
            yield self
        async def execute(self, statement, values):
            import json
            rows = [dict(position=i['position'], namespace=i['namespace'], media_type=i['media_type'],
                         external_id=i['external_id'], ids=None, type_matches=None, status=None,
                         ever_completed=None, library_version=None, deleted_at=None,
                         dismissed=None, feedback_version=None, feedback_updated_at=None, feedback_context=None,
                         preferences=None, preferences_version=None)
                    for i in json.loads(values['candidates'])]
            return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: rows))
    api.state.database = Database()
    api.state.discovery = DiscoveryService(api.state.database, None)
    api.state.settings = Settings()
    return TestClient(api)


def test_typed_endpoint_returns_explicit_unknown_and_two_media_namespaces():
    with client() as api:
        response = api.post('/api/v1/me/candidate-state', json={'mode': 'new_to_me', 'candidates': [
            {'namespace': 'anilist', 'media_type': type, 'external_id': '1'} for type in ('anime', 'manga')]})
        assert response.status_code == 200
        body = response.json()
        assert [i['source_key'] for i in body['items']] == ['anilist:anime:1', 'anilist:manga:1']
        assert all(i['include'] and i['ever_completed'] is None for i in body['items'])


def test_no_auth_no_personal_read():
    with client(authenticated=False) as api:
        response = api.post('/api/v1/me/candidate-state', json={'candidates': [
            {'namespace': 'anilist', 'media_type': 'anime', 'external_id': '1'}]})
        assert response.status_code == 401
        assert response.headers['cache-control'] == 'private, no-store'


def test_legacy_routes_keep_their_response_shapes():
    body = {'candidates': [{'anilist_id': 1, 'media_type': 'anime'}]}
    with client() as api:
        assert api.post('/api/v1/me/discovery-exclusions', json={**body, 'mode': 'new_to_me'}).json() == []
        response = api.post('/api/v1/me/recommendation-feedback/read', json=body)
        assert response.status_code == 200
        assert response.json()[0] == dict(anilist_id=1, media_id=None, dismissed=False, version=0, updated_at=None, context=None)


def test_extra_owner_and_oversized_requests_fail():
    with client() as api:
        response = api.post('/api/v1/me/candidate-state', json={'user_id': str(uuid4()), 'candidates': [
            {'media_type': 'anime', 'external_id': '1'}]})
        assert response.status_code == 422
        response = api.post('/api/v1/me/candidate-state', content=b' ' * 65537)
        assert response.status_code == 413
        assert response.headers['cache-control'] == 'private, no-store'


def test_disabled_exposure_endpoint_returns_policy_without_touching_table():
    with client() as api:
        policy = api.get('/api/v1/me/recommendation-exposure-policy').json()
        assert policy == dict(enabled=False, day_policy=None, visible_ratio=0.5, dwell_ms=1000, retention_days=90)
        response = api.post('/api/v1/me/recommendation-exposures', json={'events': [{
            'event_id': str(uuid4()), 'media_type': 'anime', 'external_id': '1', 'kind': 'favorites',
            'context_hash': 'a' * 64, 'observed_at': '2026-11-27T12:00:00Z'}]})
        assert response.status_code == 503
        assert response.json()['error']['code'] == 'EXPOSURES_DISABLED'


def test_openapi_registers_new_contracts_and_bounds():
    schema = create_api().openapi()
    request = schema['components']['schemas']['CandidateStateRequest']
    assert request['additionalProperties'] is False
    assert request['properties']['candidates']['maxItems'] == 100
    assert request['properties']['candidates']['minItems'] == 1
    assert '/api/v1/me/discovery-exclusions' in schema['paths']
    assert '/api/v1/me/candidate-state' in schema['paths']
