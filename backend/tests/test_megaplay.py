from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.modules.playback import megaplay

BASE = "/api/v1/playback"
REF = "anilist-113415"


def test_megaplay_default(monkeypatch):
    monkeypatch.setattr(megaplay.AniKoto, "episodes", lambda *_: {})
    settings = Settings(
        _env_file=None,
        app_env="production",
        metadata_provider="disabled",
        allowed_origins=["https://alcor.example"],
        supabase_url="https://auth.example",
        jwt_issuer="https://auth.example",
        playback_manifest="private",
    )
    assert not settings.playback_anivexa_checkout and not settings.playback_manifest
    app = create_app(settings)
    calls = []

    async def limit(*args):
        return 0

    def fetch(aid):
        calls.append(aid)
        return {
            "mappings": {"anilist_id": 113415, "mal_id": 40748},
            "episodes": {
                "1": {"episode": "1", "airDate": "2020-10-03"},
                "2": {"episode": "2", "airDate": "2099-01-01"},
                "3": {"episode": "4", "airDate": "2020-01-01"},
                "SP1": {"airDate": "2020-01-01"},
            },
        }

    monkeypatch.setattr(app.state.limiter, "check", limit)
    monkeypatch.setattr(megaplay, "fetch", fetch)
    with TestClient(app) as c:

        def resolve(key):
            return c.post(BASE + "/resolve", json={"reference": REF, "episode_key": key})

        assert [r["key"] for r in c.get(BASE + f"/media/{REF}/episodes").json()] == ["1"]
        assert resolve("1").json() == {"embed": "megaplay", "mal_id": 40748}
        monkeypatch.setattr(megaplay.AniKoto, "episodes", lambda *_: {"1": {"sub": 10789}})
        assert resolve("1").json()["anikoto"] == {"sub": 10789}
        assert 113415 in c.get(BASE + "/availability").json()
        for key in ["2", "3", "SP1", "01", "1/2"]:
            assert resolve(key).status_code == 404
        assert c.get(BASE + "/mapping/113415").json()["mappings"]["mal_id"] == 40748
        assert calls == ["113415"]
        assert c.get(BASE + "/media/anilist-20/episodes").status_code == 503
        assert c.get(BASE + "/files/private").status_code == 404
        assert c.get("/api/v1/me/playback").status_code == 401
        assert app.state.playback.languages(REF, "1") == ({"ja", "en"}, set())


def test_lowercase_release_and_no_unverified_alternate(monkeypatch):
    monkeypatch.setattr(megaplay.AniKoto, "episodes", lambda *_: {})
    library = megaplay.MegaPlay()
    monkeypatch.setattr(
        megaplay,
        "fetch",
        lambda aid: {
            "mappings": {"anilist_id": aid, "mal_id": "1/extra"},
            "episodes": {
                "1": {"episode": "1", "airdate": "2020-09-19"},
                "9": {},
                "2": {
                    "episode": "2",
                    "airdate": "2099-09-01",
                    "airDateUtc": "2020-01-01T00:00:00Z",
                },
            },
        },
    )
    assert [row.key for row in library.inventory(REF)] == ["1"]
    assert library.resolve(REF, "1").mal_id is None


def test_production_never_starts_old_worker_by_default():
    settings = Settings(
        _env_file=None,
        app_env="production",
        metadata_provider="disabled",
        allowed_origins=["https://alcor.example"],
        supabase_url="https://auth.example",
        jwt_issuer="https://auth.example",
        playback_anivexa_checkout="unused",
        playback_anivexa_manifest="unused",
    )
    assert not settings.playback_anivexa_checkout
    assert not settings.playback_anivexa_manifest
    assert isinstance(create_app(settings).state.playback, megaplay.MegaPlay)
