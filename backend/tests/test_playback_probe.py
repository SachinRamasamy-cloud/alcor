import socket
from types import SimpleNamespace

import httpx
import pytest

from app.modules.playback import anivexa

ORIGIN = "https://alcor.example"
URL = "https://cdn.example/video.mp4?sig=one%2Btwo"


def video(url=URL):
    return anivexa.Video(url=url, type="video/mp4", quality="Auto", audio="ja")


@pytest.fixture
def network(monkeypatch):
    calls = []
    answers = ["8.8.8.8"]
    response = httpx.Response(206, headers={"Access-Control-Allow-Origin": ORIGIN})

    def connect(self, request):
        calls.append(request)
        return response

    monkeypatch.setattr(
        socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", (ip, 443)) for ip in answers]
    )
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", connect)
    return calls, answers, response


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.12.0.1",
        "169.254.169.254",
        "100.64.0.1",
        "224.0.0.1",
        "::1",
        "fc00::1",
        "fe80::1",
        "::ffff:127.0.0.1",
        "2002:7f00:1::",
        "64:ff9b::7f00:1",
    ],
)
def test_no_connect_on_mixed_dns(network, address):
    calls, answers, _ = network
    answers.append(address)
    assert not anivexa.is_browser_playable(video(), ORIGIN)
    assert not calls


@pytest.mark.parametrize(
    "url",
    [
        "http://cdn.example/a",
        "https://user@cdn.example/a",
        "https://127.0.0.1/a",
        "https://cdn.example:8443/a",
        "https://dev.local/a",
    ],
)
def test_reject_untrusted_target(network, url):
    assert not anivexa.is_browser_playable(video(url), ORIGIN)
    assert not network[0]


def test_pin_public_address_keep_tls_name_and_query(network):
    assert anivexa.is_browser_playable(video(), ORIGIN)
    [request] = network[0]
    assert str(request.url) == URL.replace("cdn.example", "8.8.8.8")
    assert request.headers["Host"] == request.extensions["sni_hostname"] == "cdn.example"
    assert request.headers["Origin"] == ORIGIN
    assert not {"cookie", "referer", "authorization"} & set(request.headers)


@pytest.mark.parametrize(
    ("status", "allow", "mime", "ok"),
    [
        (200, "*", "video/mp4", True),
        (206, None, "video/mp4", False),
        (200, ORIGIN + ".bad", "video/mp4", False),
        (403, "*", "video/mp4", False),
        (302, "*", "video/mp4", False),
        (200, "*", "text/html; charset=utf-8", False),
    ],
)
def test_require_browser_access_even_for_mp4(network, status, allow, mime, ok):
    calls, _, response = network
    response.status_code = status
    response.headers.clear()
    response.headers["content-type"] = mime
    response.headers["location"] = "https://other.example/a"
    if allow:
        response.headers["access-control-allow-origin"] = allow
    assert anivexa.is_browser_playable(video(), ORIGIN) is ok
    assert len(calls) == 1


def connector(name):
    return SimpleNamespace(provider=name, mode="sub", watch=f"watch/{name}/1/sub/{name}-1", key="1")


def test_late_provider_after_blocked_media(monkeypatch):
    library = anivexa.PlaybackLibrary(None, b'{"providers":"all"}', None, None)
    monkeypatch.setattr(anivexa, "discover", lambda *a: {"1": [connector("blocked"), connector("slow")]})
    slow = iter([None, [video()]])
    monkeypatch.setattr(
        anivexa, "streams_for", lambda row: next(slow) if row.provider == "slow" else [video(URL + "bad")]
    )
    monkeypatch.setattr(anivexa, "is_browser_playable", lambda source, origin: source.url == URL)
    result = library.resolve("anilist-1", "1", ORIGIN)
    assert result.sources == [video()] and not result.pending


def test_dns_outage_does_not_suppress_healthy_alternative(network, monkeypatch):
    original = socket.getaddrinfo

    def dns(host, *args, **kwargs):
        if host == "down.example":
            raise socket.gaierror()
        return original(host, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", dns)
    group = [video(URL.replace("cdn.", "down.")), video(), video()]
    assert anivexa.native_sources([group], ORIGIN) == [video()]
    assert len(network[0]) == 1


def test_probe_only_uses_allowlisted_browser_origin(monkeypatch):
    from fastapi.testclient import TestClient

    from app.core.config import Settings
    from app.main import create_app
    from app.modules.playback.routes import provider

    app = create_app(Settings(_env_file=None, app_env="test", allowed_origins=[ORIGIN]))
    library = anivexa.PlaybackLibrary(None, b'{"providers":"all"}', None, None)
    app.dependency_overrides[provider] = lambda: library
    monkeypatch.setattr(anivexa, "discover", lambda *args: {"1": [connector("one")]})
    monkeypatch.setattr(anivexa, "streams_for", lambda row: [video()])
    probes = []
    monkeypatch.setattr(
        anivexa, "is_browser_playable", lambda source, origin: probes.append(origin) or False
    )
    body = {"reference": "anilist-1", "episode_key": "1"}
    with TestClient(app) as c:
        for headers in [{}, {"Origin": "https://other.example"}]:
            assert c.post("/api/v1/playback/resolve", json=body, headers=headers).status_code == 200
        assert not probes
        r = c.post("/api/v1/playback/resolve", json=body, headers={"Origin": ORIGIN})
        assert r.status_code == 503 and r.json()["error"]["code"] == "PROVIDER_UNAVAILABLE"
        assert probes == [ORIGIN]
