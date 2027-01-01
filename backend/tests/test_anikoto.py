from app.modules.playback import anikoto, megaplay


def series():
    return {
        "ok": True,
        "data": {
            "anime": {"id": 1103, "ani_id": "113415", "mal_id": "40748"},
            "episodes": [
                {
                    "number": 1,
                    "episode_embed_id": "10789",
                    "embed_url": {
                        "sub": "https://megaplay.buzz/stream/s-2/10789/sub",
                        "dub": "https://example.com/dub",
                    },
                }
            ],
        },
    }


def test_identity_and_origin():
    doc = series()

    def parse():
        return anikoto.parse(doc, "113415", 1103, 40748)

    assert parse() == {"1": {"sub": 10789}}
    doc["data"]["episodes"] *= 2
    assert parse() == {}
    assert anikoto.parse(series(), "113416", 1103, 40748) == {}
    assert anikoto.parse(series(), "113415", 1102, 40748) == {}
    assert anikoto.parse(series(), "113415", 1103, 40749) == {}


def test_primary_and_fallback(monkeypatch):
    player = megaplay.MegaPlay()
    monkeypatch.setattr(anikoto, "INDEX", {"113415": (1103, True), "20": (71, False)})
    calls = []

    def read(path):
        calls.append(path)
        return series()

    monkeypatch.setattr(anikoto, "read", read)
    monkeypatch.setattr(
        megaplay,
        "fetch",
        lambda aid: {
            "mappings": {"anilist_id": aid, "mal_id": 40748},
            "episodes": {"1": {"airdate": "2020-01-01"}, "2": {"airdate": "2020-02-01"}},
        },
    )
    ref = "anilist-113415"
    assert [x.modes for x in player.inventory(ref)] == [["sub"], None]
    assert player.resolve(ref, "1").anikoto == {"sub": 10789}
    assert player.resolve(ref, "2").anikoto == {}
    assert calls == ["series/1103"]
    assert player.resolve("anilist-20", "1").anikoto == {}
    assert calls == ["series/1103"]
    assert anikoto.listed() == [113415]


def test_index():
    a = {"ani_id": "20", "id": 1, "episodes": "3", "status": "Finished Airing"}
    assert anikoto.index_rows([a, {**a, "ani_id": 21, "episodes": ""}]) == {
        "20": (1, True),
        "21": (1, False),
    }
    assert anikoto.index_rows([a, {**a, "id": 2}]) == {}


def test_duplicate_prefers_dual_identity():
    first = {"id": 1, "ani_id": "20"}
    second = {"id": 2, "ani_id": "20", "mal_id": "20"}
    assert (
        anikoto.index_rows([first, second])
        == anikoto.index_rows([second, first])
        == {"20": (2, False)}
    )
    assert anikoto.index_rows([second, {**second, "id": 3}]) == {}


def test_refresh_and_rejection(tmp_path, monkeypatch):
    import pytest

    target = tmp_path / "test.tsv"
    monkeypatch.setattr(anikoto, "FILE", target)
    monkeypatch.setattr(anikoto, "INDEX", {})
    doc = {
        "ok": True,
        "pagination": {"page": 1, "total_pages": 1},
        "data": [{"id": 2, "ani_id": "20"}],
    }
    monkeypatch.setattr(anikoto, "read", lambda path: doc)
    anikoto.refresh()
    assert target.read_text() == "20\t2\t0\n"
    doc["ok"] = False
    with pytest.raises(ValueError):
        anikoto.refresh()
    assert target.read_text() == "20\t2\t0\n"


def test_provider_unavailable(monkeypatch):
    import httpx

    monkeypatch.setattr(anikoto, "INDEX", {"20": (71, True)})

    def unavailable(path):
        raise httpx.ReadTimeout("Provider timeout")

    monkeypatch.setattr(anikoto, "read", unavailable)
    assert anikoto.AniKoto().episodes("20", 20) == {}


def test_film_and_tv_share_external_id():
    film = {"id": 6780, "ani_id": "101922", "mal_id": "38000", "terms_by_type": {"type": ["Movie"]}}
    tv = {"id": 1551, "ani_id": "", "mal_id": "38000", "terms_by_type": {"type": ["TV"]}}
    assert anikoto.index_rows([film, tv]) == {}
    assert anikoto.index_rows([film]) == {"101922": (6780, False)}
