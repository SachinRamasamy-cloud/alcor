import pytest

from app.infrastructure.body_limit import BoundedCandidateBodyMiddleware


async def invoke(chunks, *, path='/api/v1/me/candidate-state', method='POST', maximum=10):
    calls = []
    sent = []
    messages = iter([{'type': 'http.request', 'body': chunk, 'more_body': i + 1 < len(chunks)}
                     for i, chunk in enumerate(chunks)])
    async def receive():
        return next(messages, {'type': 'http.disconnect'})
    async def send(message):
        sent.append(message)
    async def app(scope, receive, send):
        calls.append(await receive())
    await BoundedCandidateBodyMiddleware(app, maximum)({'type': 'http', 'path': path, 'method': method}, receive, send)
    return calls, sent


@pytest.mark.parametrize('chunks', [[b'12345678901'], [b'12345', b'678901']])
async def test_body_cap_also_handles_chunked_transfer(chunks):
    calls, sent = await invoke(chunks)
    assert not calls
    assert sent[0]['status'] == 413
    assert (b'cache-control', b'private, no-store') in sent[0]['headers']


async def test_exact_limit_replayed_unchanged():
    calls, sent = await invoke([b'12345', b'67890'])
    assert calls == [{'type': 'http.request', 'body': b'1234567890', 'more_body': False}]
    assert not sent


async def test_unrelated_route_and_method_preserved():
    calls, sent = await invoke([b'x' * 20], path='/api/v1/me/library')
    assert len(calls[0]['body']) == 20 and not sent
    calls, sent = await invoke([b'x' * 20], method='PUT')
    assert len(calls[0]['body']) == 20 and not sent
