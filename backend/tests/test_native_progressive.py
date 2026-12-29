"""L3. Native inventory progress, exact episode identity and bounded startup."""

from datetime import UTC, datetime, timedelta
from threading import Event
from time import monotonic
from unittest import TestCase
from unittest.mock import patch

import httpx

from app.core.errors import AppError
from app.modules.playback import anivexa, native_race


def episode(number, **fields):
    return {
        "id": f"watch/abc/1/sub/abc-{number}",
        "audio": "sub",
        "number": number,
        "airDate": "2001-01-01",
        **fields,
    }


def inventory(*episodes, pending=False):
    return anivexa.Inventory({"abc": {"episodes": {"sub": list(episodes)}}},
                             pending=pending)


def stream(number):
    return {
        "anilistId": 1, "audio": "sub", "episode": number,
        "streams": [{"url": "https://example.com/movie.mp4", "type": "mp4"}],
    }


class InventoryTests(TestCase):
    def setUp(self):
        self.lib = anivexa.PlaybackLibrary(None, b'{"providers":"all"}', None, None)
        self.ref = "anilist-1"

    def test_native_forms_ambiguous_rows_and_exact_duplicates(self):
        raw = inventory(
            episode("001"), episode("001"), episode("12.5"), episode("0"),
            episode("SP1"), episode("ova-01"), episode("99", airDate=None),
            episode("2"), episode("2", id="watch/abc/1/sub/abc-9"),
            episode("3", audio="dub"), episode("4", airDate="2999-02-03"),
            episode("5", airDate=None, airDateUtc="2020-01-02T00:00:00Z"),
            episode("6", airDateUtc="2999-02-03T23:59:59Z"), episode("../7"),
        )
        with patch.object(anivexa, "fetch", return_value=raw):
            result = self.lib.inventory(self.ref)
        self.assertEqual(
            [(ep.key, ep.kind) for ep in result],
            [
                ("0", "extra"), ("1", "regular"), ("5", "regular"), ("12.5", "extra"),
                ("OVA-01", "extra"), ("SP1", "extra"),
            ],
        )

    def test_release_needs_exact_evidence(self):
        now = datetime.now(UTC)
        today = now.date().isoformat()
        self.assertIsNone(anivexa.release_evidence({"airDate": today}))
        self.assertIsNone(anivexa.release_evidence({"airDateUtc": "2020-02-03T12:00:00"}))
        row = {"airDate": today, "airDateUtc": now.isoformat()}
        self.assertEqual(anivexa.release_evidence(row), now)
        row["airDate"] = (now.date() + timedelta(days=2)).isoformat()
        self.assertIsNone(anivexa.release_evidence(row))

    def test_header_round_trip_and_absent_selected_row(self):
        calls = []

        def request(transport, req):
            complete = req.headers.get("X-Alcor-Complete") == "1"
            calls.append((req.url.path, complete))
            if req.url.path.startswith("/watch/"):
                return httpx.Response(200, json=stream(2))
            if complete:
                return httpx.Response(200, json=inventory(episode(1), episode("002")))
            return httpx.Response(
                200, headers={"X-Alcor-Pending": "1"}, json=inventory(episode(1))
            )

        with patch.object(httpx.HTTPTransport, "handle_request", request):
            rows, pending = self.lib.inventory_status(self.ref)
            self.assertTrue(pending)
            self.assertEqual([r.key for r in rows], ["1"])
            self.assertEqual(self.lib.resolve(self.ref, "2").sources[0].server, "abc")
        self.assertEqual(
            calls,
            [
                ("/episodes/1", False), ("/episodes/1", False), ("/episodes/1", True),
                ("/watch/abc/1/sub/abc-002", False),
            ],
        )

    def test_slow_inventory_preserves_watch_budget(self):
        clock = [monotonic() - 12]

        def fetch(path, port):
            if path == "episodes/1":
                clock[0] += 12
                return inventory(episode(1))
            return stream(1)

        with (
            patch.object(anivexa, "monotonic", lambda: clock[0]),
            patch.object(anivexa, "fetch", fetch),
        ):
            self.assertEqual(self.lib.resolve(self.ref, "1").sources[0].server, "abc")

    def test_selected_episode_fallback_does_not_repeat_failed_lookup(self):
        calls = []

        def fetch(path, port, *, complete=False):
            if path == "episodes/1":
                data = inventory(episode(1), pending=not complete)
                if complete:
                    fallback = episode(1, id="watch/xyz/1/sub/xyz-1")
                    data["xyz"] = {"episodes": {"sub": [fallback]}}
                return data
            calls.append(path)
            return stream(1 if path.startswith("watch/xyz/") else 2)

        with patch.object(anivexa, "fetch", fetch):
            self.assertEqual(self.lib.resolve(self.ref, "1").sources[0].server, "xyz")
        self.assertEqual(calls, ["watch/abc/1/sub/abc-1", "watch/xyz/1/sub/xyz-1"])

    def test_release_gate_is_not_relaxed_for_operator_rules(self):
        rule = anivexa.Rule(provider="abc", mode="sub", audio="ja", directory="https://a.org/x/")
        data = inventory(episode(1), episode(1), episode("SP1"), episode("03"))
        with patch.object(anivexa, "fetch", return_value=data):
            self.assertEqual(anivexa.discover(self.ref, [rule]), {})

    def test_repeat_failure_cools_off_unless_needed(self):
        calls = []
        rows = inventory(episode(1))
        rows["xyz"] = {"episodes": {"sub": [episode(1, id="watch/xyz/1/sub/xyz-1")]}}
        healthy = True

        def fetch(path, port):
            if path == "episodes/1":
                return rows
            provider = path.split("/")[1]
            calls.append(provider)
            return stream(1) if (provider == "xyz") == healthy else {}

        with patch.object(anivexa, "fetch", fetch):
            for _ in range(3):
                self.assertEqual(self.lib.resolve(self.ref, "1").sources[0].server, "xyz")
            self.assertEqual(calls.count("abc"), 2)
            healthy = False
            self.assertEqual(self.lib.resolve(self.ref, "1").sources[0].server, "abc")

    def test_stuck_provider_does_not_hold_request(self):
        release = Event()

        def fetch(path, port):
            if path == "episodes/1":
                return inventory(episode(1))
            release.wait(2)
            return {}

        try:
            with (
                patch.object(anivexa, "fetch", fetch),
                patch.object(native_race, "RESOLVE_SECONDS", 0.15),
            ):
                start = monotonic()
                with self.assertRaises(AppError) as failure:
                    self.lib.resolve(self.ref, "1", origin="https://alcor.example")
                self.assertEqual(failure.exception.code, "PROVIDER_UNAVAILABLE")
                self.assertLess(monotonic() - start, 1)
        finally:
            release.set()


class PublicMapping(TestCase):
    def test_fixed_loopback_mapping_and_missing_data(self):
        import asyncio
        from types import SimpleNamespace

        from app.modules.playback.routes import mapping

        native = SimpleNamespace(rules="all")
        with patch.object(httpx.AsyncClient, "get") as get:
            for aid in ("0", "../1", "1?other", "012"):
                with self.assertRaises(AppError):
                    asyncio.run(mapping(aid, native))
            get.assert_not_called()
            url = "http://127.0.0.1:4001/mapping/20"
            get.return_value = httpx.Response(200, json={}, request=httpx.Request("GET", url))
            result = asyncio.run(mapping("20", native))
            get.assert_awaited_once_with(url)
            self.assertEqual(result.headers["cache-control"], "no-store")
            get.return_value = httpx.Response(404)
            self.assertEqual(asyncio.run(mapping("20", native)).status_code, 204)
