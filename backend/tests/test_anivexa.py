import json
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.auth import current_user
from app.core.config import Settings
from app.main import create_app
from app.modules.playback import anivexa

BASE = "/api/v1/playback"
CATALOG = Path(__file__).parent / "fixtures/commons.json"
REF = "anilist-6654"
WATCH = "watch/commons/6654/sub/commons-1"
BODY = {"reference": REF, "episode_key": "1"}


@pytest.fixture
def data(monkeypatch):
    entry = json.loads(CATALOG.read_text())[0]
    episode = {"id": WATCH, "audio": "sub", "number": 1}
    inventory = {"commons": {"episodes": {"sub": [episode]}}}
    stream = {"type": "webm", "url": entry["sources"][0]["url"]}
    result = {"anilistId": 6654, "episode": 1, "audio": "sub", "streams": [stream]}
    responses = {"episodes/commons/6654?map=false": inventory, WATCH: result}
    monkeypatch.setattr(anivexa, "fetch", lambda path: responses[path])
    return episode, result


def client(manifest=CATALOG, local=None, env="test"):
    return TestClient(
        create_app(
            Settings(
                _env_file=None,
                app_env=env,
                playback_manifest=local,
                playback_anivexa_manifest=str(manifest),
            )
        )
    )


def test_external_inventory_and_progress(data, monkeypatch):
    with client() as c:
        assert (
            c.get(f"{BASE}/media/{REF}/episodes").json()[0]["source_episode_id"] == "anidb:102737"
        )
        response = c.post(BASE + "/resolve", json=BODY)
        assert response.headers["cache-control"] == "no-store"
        assert response.json()["sources"][0]["url"] == data[1]["streams"][0]["url"]
        monkeypatch.setattr(anivexa, "fetch", lambda _: pytest.fail("Unexpected resolver request"))
        assert c.app.state.playback.languages(REF, "1") == ({"zxx"}, set())
        assert c.get(BASE + "/media/anilist-1/episodes").json() == []
        assert c.post(BASE + "/resolve", json={**BODY, "episode_key": "01"}).status_code == 404


def test_history_off_does_not_use_default_database(data):
    with client() as c:
        c.app.state.settings.playback_history_enabled = False
        c.app.dependency_overrides[current_user] = uuid4
        assert c.get("/api/v1/me/playback").status_code == 503
        assert c.delete(f"/api/v1/me/playback/{uuid4()}").status_code == 503
        assert c.post(BASE + "/resolve", json=BODY).status_code == 200


def test_approved_captions_and_wrong_audio(tmp_path, data):
    row = json.loads(CATALOG.read_text())[0]
    row["subtitles"] = [{"url": "https://media.example/en.vtt", "language": "en"}]
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps([row]))
    with client(path) as c:
        assert c.post(BASE + "/resolve", json=BODY).json()["subtitles"] == row["subtitles"]
        assert c.app.state.playback.languages(REF, "1") == ({"zxx"}, {"en"})
        data[1]["streams"][0]["audio"] = "dub"
        assert c.post(BASE + "/resolve", json=BODY).status_code == 503


@pytest.mark.parametrize(
    "problem", ["mapping", "episode", "audio", "ref", "url", "headers", "malformed"]
)
def test_resolve_fails_closed(data, problem):
    ep, result = data
    if problem == "mapping":
        ep["id"] += "1"
    elif problem == "episode":
        result["episode"] = 2
    elif problem == "audio":
        result["audio"] = "dub"
    elif problem == "ref":
        result["anilistId"] = 1
    elif problem == "malformed":
        result["streams"] = [None, {"url": {}}]
    elif problem == "headers":
        result["streams"][0]["headers"] = {"Referer": "secret"}
    else:
        result["streams"][0]["url"] += "?unapproved"
    with client() as c:
        r = c.post(BASE + "/resolve", json=BODY)
        assert r.status_code == 503
        assert "secret" not in r.text and "wikimedia" not in r.text


def test_outage_preserves_local_playback(monkeypatch, tmp_path):
    path = tmp_path / "local.json"
    (tmp_path / "a.mp4").write_bytes(b"local")
    path.write_text(
        json.dumps(
            [
                dict(
                    reference=REF,
                    key="2",
                    label="2",
                    released_at="2001-01-01T00:00:00Z",
                    sources=[dict(file="a.mp4")],
                )
            ]
        )
    )

    def unavailable(*args, **kwargs):
        assert kwargs["follow_redirects"] is False and kwargs["trust_env"] is False
        raise anivexa.httpx.ConnectError("offline")

    monkeypatch.setattr(anivexa.httpx, "stream", unavailable)
    with client(local=str(path)) as c:
        assert [r["key"] for r in c.get(f"{BASE}/media/{REF}/episodes").json()] == ["2"]
        assert c.post(BASE + "/resolve", json=BODY).status_code == 503
        assert c.post(BASE + "/resolve", json={**BODY, "episode_key": "2"}).status_code == 200


def test_future_duplicate_and_loopback(tmp_path, monkeypatch):
    entry = json.loads(CATALOG.read_text())[0]
    entry["released_at"] = "2999-01-01T00:00:00Z"
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps([entry]))
    monkeypatch.setattr(anivexa, "fetch", lambda _: pytest.fail("Unexpected resolver request"))
    with client(path) as c:
        assert c.get(f"{BASE}/media/{REF}/episodes").json() == []
        assert c.post(BASE + "/resolve", json=BODY).status_code == 404
    path.write_text(json.dumps([entry, entry]))
    with client(path) as c:
        assert c.get(BASE + "/health").status_code == 503
    with client(env="development") as c:
        assert c.get(BASE + "/health").status_code == 403


def test_dynamic_inventory_and_revocation(tmp_path, monkeypatch):
    path = tmp_path / "approved.json"
    path.write_text("[]")
    row = dict(
        json.loads(CATALOG.read_text())[0],
        provider="video",
        audio="ja",
        sources=[dict(url="https://video.example/a.mp4", quality="HD")],
    )
    second = dict(row, key="2", label="2", source_episode_id="anidb:42")
    another = dict(row, reference="anilist-77", source_episode_id="anidb:43")
    calls = []

    def fetch(route):
        calls.append(route)
        if route.startswith("episodes/down/"):
            return {}
        if route.startswith("episodes/video/"):
            aid = route.split("/")[2].split("?")[0]
            return {
                "video": {
                    "episodes": {
                        mode: [
                            dict(number=i, audio=mode, id=f"watch/video/{aid}/{mode}/video-{i}")
                            for i in (1, 2, 3)
                        ]
                        for mode in ("sub", "dub")
                    }
                }
            }
        return dict(
            anilistId=6654,
            episode=1,
            audio=route.split("/")[3],
            streams=[dict(url=row["sources"][0]["url"], type="mp4")],
        )

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client(path) as c:
        url = f"{BASE}/media/{REF}/episodes"
        assert c.get(url).json() == []
        path.write_text(
            json.dumps(
                [
                    dict(row, provider="down"),
                    row,
                    dict(row, mode="dub", audio="en"),
                    second,
                    another,
                ]
            )
        )
        inventory = c.get(url).json()
        assert [item["key"] for item in inventory] == ["1", "2"]
        assert inventory[0]["modes"] == ["sub", "dub"]
        assert len(c.get(f"{BASE}/media/anilist-77/episodes").json()) == 1
        assert len(calls) == 3 and all(path.startswith("episodes/") for path in calls)
        sources = c.post(BASE + "/resolve", json=BODY).json()["sources"]
        assert [(s["server"], s["mode"]) for s in sources] == [("video", "sub"), ("video", "dub")]
        calls.clear()
        assert c.app.state.playback.languages(REF, "1") == ({"ja", "en"}, set())
        path.write_text(json.dumps([row, dict(row, provider="other", label="wrong")]))
        assert c.post(BASE + "/resolve", json=BODY).status_code == 503
        path.write_text("[]")
        assert c.get(url).json() == []
        assert c.post(BASE + "/resolve", json=BODY).status_code == 404
        assert calls == []


def test_duplicate_inventory_key_is_ambiguous(monkeypatch):
    episode = dict(id=WATCH, audio="sub", number=1)

    def fetch(path):
        assert path.startswith("episodes/")
        return {"commons": {"episodes": {"sub": [episode, episode, episode]}}}

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client() as c:
        assert c.get(f"{BASE}/media/{REF}/episodes").json() == []
        assert c.post(BASE + "/resolve", json=BODY).status_code == 503


def test_discovery_without_title_registration(tmp_path, monkeypatch):
    path = tmp_path / "rules.json"
    rule = dict(provider="video", mode="sub", audio="ja", directory="https://media.example/shows/")
    path.write_text(json.dumps({"discover": [dict(rule, provider="down"), rule]}))
    calls = []
    keys = [1, 2, 3, 3]
    stream = dict(type="mp4", url=rule["directory"] + "episode.mp4")

    def fetch(route):
        calls.append(route)
        if route.startswith("episodes/down/"):
            return {}
        if route.startswith("episodes/video/"):
            aid = route.split("/")[2].split("?")[0]
            items = [
                dict(
                    number=i,
                    audio="sub",
                    id=f"watch/video/{aid}/sub/video-{i}",
                    airDate="2999-01-01" if i == 2 else "2020-01-01",
                )
                for i in keys
            ]
            return {"video": {"episodes": {"sub": items}}}
        assert route == "watch/video/1535/sub/video-4"
        return dict(anilistId=1535, audio="sub", episode=4, streams=[stream])

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client(path) as c:
        for aid in (1535, 21, 20, 16498):
            url = f"{BASE}/media/anilist-{aid}/episodes"
            assert [ep["key"] for ep in c.get(url).json()] == ["1"]
        keys.append(4)
        assert [ep["key"] for ep in c.get(url).json()] == ["1", "4"]
        assert all(call.startswith("episodes/") for call in calls)
        body = dict(reference="anilist-1535", episode_key="4")
        assert c.post(BASE + "/resolve", json=body).json()["sources"][0]["url"] == stream["url"]
        calls.clear()
        assert c.app.state.playback.languages("anilist-1535", "4") == ({"ja"}, set())
        assert c.post(BASE + "/resolve", json=dict(body, episode_key="../4")).status_code == 404
        assert not calls
        for suffix in ("../x.mp4", "%2e%2e/x.mp4", "x.mp4?token=x", "x.m3u8"):
            stream["url"] = rule["directory"] + suffix
            assert c.post(BASE + "/resolve", json=body).status_code == 503
        stream["url"] = "https://media.example/shows2/x.mp4"
        assert c.post(BASE + "/resolve", json=body).status_code == 503
        keys.remove(4)
        assert c.post(BASE + "/resolve", json=body).status_code == 404
        path.write_text("[]")
        assert c.get(url).json() == []


def test_native_providers(tmp_path, monkeypatch):
    path = tmp_path / "all.json"
    path.write_text('{"providers":"all"}')
    url = "https://cdn.example/movie.m3u8?signature=abc"
    episode = dict(number=1, airDate="2020-01-01", audio="sub", id=WATCH)
    stream = dict(type="hls", url=url)

    def fetch(route, port):
        assert port == 4001
        if route == "episodes/6654":
            return {"commons": {"episodes": {"sub": [episode]}}, "bad": None}
        assert route == WATCH
        return dict(
            anilistId=6654,
            audio="sub",
            episode=1,
            streams=[
                stream,
                dict(stream, url="https://localhost/x"),
                dict(stream, key="private"),
                dict(stream, url="https://127.0.0.1/x"),
                dict(stream, type="embed"),
            ],
        )

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client(path) as c:
        assert c.get(f"{BASE}/media/{REF}/episodes").json()[0]["modes"] == ["sub"]
        sources = c.post(BASE + "/resolve", json=BODY).json()["sources"]
        assert len(sources) == 1
        assert sources[0]["url"] == url
        assert sources[0]["type"] == "application/vnd.apple.mpegurl"
        episode["id"] = WATCH.replace("6654", "1535")
        assert c.post(BASE + "/resolve", json=BODY).status_code == 404


def test_production_native_only(monkeypatch):
    settings = Settings(
        playback_provider="anivexa",
        _env_file=None,
        app_env="production",
        metadata_provider="disabled",
        allowed_origins=["https://alcor.example"],
        supabase_url="https://auth.example",
        jwt_issuer="https://auth.example",
        playback_manifest="private.json",
    )
    app = create_app(settings)
    assert app.state.playback is not None
    assert app.state.playback.local is None
    assert app.state.playback.current().rules == "all"
    assert Path(settings.playback_anivexa_checkout).name == "Anivexa-API"
    episode = dict(number=1, airDate="2020-01-01", audio="sub", id=WATCH)
    monkeypatch.setattr(
        anivexa, "fetch", lambda route, port: {"commons": {"episodes": {"sub": [episode]}}}
    )

    async def check(scope, budget):
        assert scope.startswith("playback:")
        return 0

    monkeypatch.setattr(app.state.limiter, "check", check)
    client = TestClient(app)
    response = client.get(
        f"{BASE}/media/{REF}/episodes", headers={"Origin": "https://alcor.example"}
    )
    assert response.headers["access-control-allow-origin"] == "https://alcor.example"
    assert response.json()[0]["key"] == "1"
    assert client.get(BASE + "/files/private").status_code == 404
    assert client.get("/api/v1/me/playback").status_code == 401

    async def limited(scope, budget):
        return 1

    monkeypatch.setattr(app.state.limiter, "check", limited)
    assert client.post(BASE + "/resolve", json=BODY).status_code == 429


@pytest.mark.parametrize(
    "kind",
    [
        "application/dash+xml",
        "video/ogg",
        "video/quicktime",
        "video/x-matroska",
        "video/webm",
        "video/mp4",
    ],
)
def test_native_video_types(kind):
    url = "https://cdn.example/object?sig=xyz"
    mime = anivexa.browser_type(url, kind)
    assert mime == kind
    assert anivexa.Video(url=url, type=mime, quality="Auto", audio="ja").type == kind
    for invalid in ("text/html", "video/", "video/mp4\n", "embed", {}, None):
        assert anivexa.browser_type(url, invalid) is None


def test_partial_native_timeout_preserves_alternatives(tmp_path, monkeypatch):
    path = tmp_path / "all.json"
    path.write_text('{"providers":"all"}')
    episode = dict(number=1, airDate="2020-01-01", audio="sub", id=WATCH)
    url = "https://cdn.example/movie.m3u8"
    pending = True

    def fetch(route, port):
        if route == "episodes/6654":
            return {
                name: {"episodes": {"sub": [dict(episode, id=WATCH.replace("commons", name))]}}
                for name in ("commons", "slow")
            }
        if route.startswith("watch/slow/") and pending:
            return None
        stream = dict(type="hls", url=url if route == WATCH else url + "?late")
        return dict(anilistId=6654, audio="sub", episode=1, streams=[stream, stream])

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client(path) as c:
        partial = c.post(BASE + "/resolve", json=BODY).json()
        assert partial["pending"]
        assert [s["url"] for s in partial["sources"]] == [url]
        pending = False
        complete = c.post(BASE + "/resolve", json=BODY).json()
        assert not complete["pending"]
        assert [s["url"] for s in complete["sources"]] == [url, url + "?late"]


def test_only_slow_native_provider_gets_one_more_wait(tmp_path, monkeypatch):
    path = tmp_path / "all.json"
    path.write_text('{"providers":"all"}')
    episode = dict(number=1, airDate="2020-01-01", audio="sub", id=WATCH)
    url = "https://cdn.example/movie.m3u8"
    calls = []

    def fetch(route, port):
        if route == "episodes/6654":
            return {"commons": {"episodes": {"sub": [episode]}}}
        calls.append(route)
        if len(calls) != 2:
            return None
        return dict(anilistId=6654, audio="sub", episode=1, streams=[dict(type="hls", url=url)])

    monkeypatch.setattr(anivexa, "fetch", fetch)
    with client(path) as c:
        result = c.post(BASE + "/resolve", json=BODY).json()
        assert result["sources"][0]["url"] == url
        assert not result["pending"]
        assert calls == [WATCH, WATCH]
        assert c.post(BASE + "/resolve", json=BODY).status_code == 503
        assert calls == [WATCH] * 4


@pytest.mark.parametrize(
    "failure", [503, "timeout", b"[1]", b"invalid", pytest.param(b" " * 4_000_001, id="oversize")]
)
def test_native_inventory_failure_is_retryable_not_absence(tmp_path, monkeypatch, failure):
    path = tmp_path / "all.json"
    path.write_text('{"providers":"all"}')
    reply = failure

    def request(req):
        assert str(req.url) == "http://127.0.0.1:4001/episodes/6654"
        if reply == "timeout":
            raise anivexa.httpx.ReadTimeout("unavailable")
        if reply == 503:
            return anivexa.httpx.Response(503)
        return anivexa.httpx.Response(200, content=reply)

    monkeypatch.setattr(anivexa.httpx.HTTPTransport, "handle_request", lambda _, req: request(req))
    with client(path) as c:
        url = f"{BASE}/media/{REF}/episodes"
        for result in [c.get(url), c.post(BASE + "/resolve", json=BODY)]:
            assert result.status_code == 503
            assert result.json()["error"]["code"] == "PROVIDER_UNAVAILABLE"
            assert result.json()["error"]["retryable"] is True
        reply = b"{}"
        assert c.get(url).json() == []
        assert c.post(BASE + "/resolve", json=BODY).status_code == 404
        episode = dict(number=1, airDate="2020-01-01", audio="sub", id=WATCH)
        reply = json.dumps({"commons": {"episodes": {"sub": [episode]}}}).encode()
        assert c.get(url).json()[0]["key"] == "1"


def test_native_outage_keeps_local_episodes(tmp_path, monkeypatch):
    path = tmp_path / "all.json"
    path.write_text('{"providers":"all"}')
    local = tmp_path / "local.json"
    (tmp_path / "test.mp4").write_bytes(b"local")
    entry = dict(
        reference=REF,
        key="1",
        label="1",
        released_at="2001-01-01T00:00:00Z",
        sources=[dict(file="test.mp4")],
    )
    local.write_text(json.dumps([entry]))

    def offline(*args, **kwargs):
        raise anivexa.httpx.ConnectError("offline")

    monkeypatch.setattr(anivexa.httpx, "stream", offline)
    with client(path, str(local)) as c:
        assert c.get(f"{BASE}/media/{REF}/episodes").json()[0]["key"] == "1"
        assert c.post(BASE + "/resolve", json=BODY).status_code == 200
