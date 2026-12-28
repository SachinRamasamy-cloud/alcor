import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

REF = "anilist-52991"


@pytest.fixture
def library(tmp_path):
    (tmp_path / "test.mp4").write_bytes(b"0123456789")
    entry = dict(
        reference=REF,
        key="001",
        label="1",
        released_at="2020-01-01T00:00:00Z",
        sources=[dict(file="test.mp4")],
    )
    path = tmp_path / "library.json"
    path.write_text(json.dumps([entry, dict(entry, key="S1", released_at="2999-01-01T00:00:00Z")]))
    return path, entry


def client(path):
    return TestClient(
        create_app(Settings(_env_file=None, app_env="test", playback_manifest=str(path)))
    )


def test_exact_mapping_range_and_privacy(library):
    path, _ = library
    with client(path) as c:
        base = "/api/v1/playback"
        assert [x["key"] for x in c.get(f"{base}/media/{REF}/episodes").json()] == ["001"]
        for key in ("1", "S1", "../"):
            assert (
                c.post(base + "/resolve", json={"reference": REF, "episode_key": key}).status_code
                == 404
            )
        result = c.post(base + "/resolve", json={"reference": REF, "episode_key": "001"})
        assert "test.mp4" not in result.text
        url = result.json()["sources"][0]["url"]
        part = c.get(url, headers={"Range": "bytes=2-4"})
        assert part.status_code == 206 and part.content == b"234"
        assert c.get("/api/v1/me/playback").status_code == 401
        assert c.delete(f"/api/v1/me/playback/{uuid4()}").status_code == 401


@pytest.mark.parametrize("bad", ["../test.mp4", "https://example.org/test.mp4", "file.html", None])
def test_bad_library_isolated(library, bad):
    path, entry = library
    if bad:
        entry["sources"][0]["file"] = bad
    path.write_text(json.dumps([entry] if bad else [entry, entry]))
    with client(path) as c:
        assert c.get("/api/v1/health").status_code == 200
        assert c.get("/api/v1/playback/health").status_code == 503


def test_disabled():
    with TestClient(create_app(Settings(_env_file=None))) as c:
        assert c.get("/api/v1/playback/health").status_code == 404


@pytest.mark.parametrize(
    "destination",
    [
        "segment.ts",
        "../escape.ts",
        "https://example.org/test.ts",
        "#EXT-X-KEY:METHOD=AES-128,URI=bad",
    ],
)
def test_hls_only_registered_files(library, destination):
    path, entry = library
    entry["sources"] = [{"file": "movie.m3u8"}]
    path.write_text(json.dumps([entry]))
    (path.parent / "movie.m3u8").write_text(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200000\nvariant.m3u8\n"
    )
    (path.parent / "variant.m3u8").write_text(
        "#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3.0,\n" + destination + "\n#EXT-X-ENDLIST\n"
    )
    (path.parent / "segment.ts").write_bytes(b"test")
    with client(path) as c:
        if destination != "segment.ts":
            assert c.get("/api/v1/playback/health").status_code == 503
            return
        result = c.post("/api/v1/playback/resolve", json={"reference": REF, "episode_key": "001"})
        master = c.get(result.json()["sources"][0]["url"])
        variant = c.get(master.text.splitlines()[-1])
        assert "segment.ts" not in variant.text
        assert c.get(variant.text.splitlines()[-2]).content == b"test"


def test_refresh_local_without_invalidating_unchanged_assets(library):
    path, row = library
    with client(path) as c:
        base = "/api/v1/playback"
        url = f"{base}/media/{REF}/episodes"
        selection = {"reference": REF, "episode_key": row["key"]}
        token = c.post(base + "/resolve", json=selection).json()["sources"][0]["url"]
        path.write_text(json.dumps([row, dict(row, key="002", label="2")]))
        assert [ep["key"] for ep in c.get(url).json()] == ["001", "002"]
        assert c.get(token).status_code == 200
        path.write_text("invalid")
        assert c.get(token).status_code == 503
        path.write_text("[]")
        assert c.get(token).status_code == 404
        assert c.get(url).json() == []
