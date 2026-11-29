"""Authenticated, bounded continuation state. Contains IDs, never private models."""
import base64
import hashlib
import hmac
import json
import time
from uuid import UUID

from app.core.errors import AppError

MAX_CURSOR_BYTES = 24000
TTL_SECONDS = 900


def context_hash(user, body, model, preferences_version):
    context = [str(user), body.media_type, body.mode,
               body.constraints.model_dump(mode='json'),
               str(model['generation']), model['model_revision'], model['current_epoch'], preferences_version]
    return hashlib.sha256(json.dumps(context, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def encode_cursor(state, secret: str, *, now=None):
    payload = json.dumps({**state, 'expires': int(time.time() if now is None else now) + TTL_SECONDS},
                         sort_keys=True, separators=(',', ':')).encode()
    if len(payload) > MAX_CURSOR_BYTES:
        raise ValueError('Continuation budget exceeded')
    signature = hmac.new(secret.encode(), payload, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(payload + signature).decode().rstrip('=')


def decode_cursor(token, secret: str, expected_context: str, *, now=None):
    try:
        if len(token) > 32768:
            raise ValueError('Oversize cursor')
        data = base64.b64decode(token + '=' * (-len(token) % 4), altchars=b'-_', validate=True)
        payload, signature = data[:-32], data[-32:]
        if len(payload) > MAX_CURSOR_BYTES or not hmac.compare_digest(signature, hmac.new(secret.encode(), payload, hashlib.sha256).digest()):
            raise ValueError('Invalid signature')
        state = json.loads(payload)
        if state['context'] != expected_context or state['expires'] <= (time.time() if now is None else now):
            raise ValueError('Expired or changed context')
        if len(state['remaining']) > 300 or len(state['seen']) > 300 or len(state.get('provider_ids', [])) > 100:
            raise ValueError('Invalid window budget')
        for identity in [*state['remaining'], *state['seen'], *state.get('provider_ids', [])]:
            UUID(identity)
        if state.get('after') is not None:
            UUID(state['after'])
        if not isinstance(state['has_more'], bool):
            raise ValueError('Invalid continuation state')
        return state
    except (ValueError, TypeError, KeyError, UnicodeError) as exc:
        raise AppError(409, 'ADAPTIVE_CONTEXT_CHANGED', 'Refresh recommendations to use your latest preferences.') from exc
