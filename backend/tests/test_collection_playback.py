"""Opt-in discovery uses a dedicated, operator-controlled directory only."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

BASE = "/api/v1/playback"


@pytest.fixture
def discovery(tmp_path):
    marker = tmp_path / "library.json"
    marker.write_text('{"discover":"anilist-v1"}')
    settings = Settings(_env_file=None, app_env="test", playback_manifest=str(marker))
    with TestClient(create_app(settings)) as client:
        yield client


def test_automatic_inventory_and_removal(tmp_path, discovery):
    def keys(title):
        response = discovery.get(f"{BASE}/media/anilist-{title}/episodes")
        assert response.status_code == 200
        return [row["key"] for row in response.json()]

    def add(title, key, date="20200101"):
        file = tmp_path / f"anilist-{title}.{key}.{date}.ja.webm"
        file.write_bytes(b"test")
        return file

    assert keys(1) == []
    add(2, 1)
    add(1, 10)
    add(1, "02")
    add(1, 3, "29990101")
    (tmp_path / "other.mp4").touch()
    episode = add(1, 2)
    assert keys(1) == ["2", "10"]
    assert keys(2) == ["1"]
    future = {"reference": "anilist-1", "episode_key": "3"}
    assert discovery.post(BASE + "/resolve", json=future).status_code == 404
    selection = {"reference": "anilist-1", "episode_key": "2"}
    url = discovery.post(BASE + "/resolve", json=selection).json()["sources"][0]["url"]
    assert discovery.get(url).content == b"test"
    conflict = add(1, 2, "20210101")
    assert discovery.get(BASE + "/health").status_code == 503
    conflict.unlink()
    assert keys(1) == ["2", "10"]
    episode.unlink()
    assert keys(1) == ["10"]
    assert discovery.get(url).status_code == 404
    assert discovery.post(BASE + "/resolve", json=selection).status_code == 404


def test_link_is_never_admitted(tmp_path, discovery):
    target = tmp_path / "private.txt"
    target.write_bytes(b"private")
    (tmp_path / "anilist-1.1.20200101.ja.mp4").hardlink_to(target)
    assert discovery.get(BASE + "/media/anilist-1/episodes").json() == []


def test_ambiguous_marker_and_invalid_dates_block_discovery(tmp_path, discovery):
    (tmp_path / "anilist-1.1.20200101.ja.webm").touch()
    marker = tmp_path / "library.json"
    marker.write_text('{"discover":"off","discover":"anilist-v1"}')
    assert discovery.get(BASE + "/health").status_code == 503
    marker.write_text('{"discover":"anilist-v1"}')
    (tmp_path / "anilist-1.2.20230229.ja.mp4").touch()
    assert discovery.get(BASE + "/health").status_code == 503


def test_symlink_is_not_a_release(tmp_path, discovery):
    private = tmp_path / "private.txt"
    private.write_text("private")
    try:
        (tmp_path / "anilist-1.1.20200101.ja.webm").symlink_to(private)
    except OSError as error:
        if getattr(error, "winerror", None) == 1314:
            pytest.skip("Windows symlink privilege unavailable")
        raise
    assert discovery.get(BASE + "/media/anilist-1/episodes").json() == []
