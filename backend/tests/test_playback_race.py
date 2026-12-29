"""No network access. Gate a slow server to prove that startup is independent of it."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import TestCase
from unittest.mock import patch

from app.core.errors import AppError
from app.modules.playback import anivexa


class PlaybackRaceTests(TestCase):
    def setUp(self):
        self.library = anivexa.PlaybackLibrary(None, b'{"providers":"all"}', None, None)
        self.origin = "https://alcor.example"

    def resolve(self, **kwargs):
        return self.library.resolve("anilist-1", "1", origin=self.origin, **kwargs)

    @staticmethod
    def fake(path, port):
        if path == "episodes/1":
            return {
                name: {
                    "episodes": {
                        "sub": [
                            dict(
                                id=f"watch/{name}/1/sub/{name}-1",
                                number=1,
                                audio="sub",
                                airDate="2020-01-01",
                            )
                        ]
                    }
                }
                for name in ("slow", "fast")
            }
        name = path.split("/")[1]
        stream = dict(url=f"https://{name}.example/v.mp4", type="mp4")
        return dict(anilistId=1, episode=1, audio="sub", streams=[stream, stream])

    def test_first_valid_probe_then_alternatives(self):
        release = Event()
        started = Event()
        stalled = Event()

        def probe(source, origin):
            self.assertEqual(origin, self.origin)
            if source.server == "slow":
                started.set()
                if not release.wait(3):
                    stalled.set()
            else:
                self.assertTrue(started.wait(2))
            return True

        with (
            patch.object(anivexa, "fetch", self.fake),
            patch.object(anivexa, "is_browser_playable", probe),
            ThreadPoolExecutor(max_workers=1) as executor,
        ):
            joined = Event()
            original = self.library.races.resolve

            def joining(*args):
                joined.set()
                return original(*args)

            try:
                first = self.resolve()
                self.assertFalse(stalled.is_set())
                self.assertTrue(first.pending)
                self.assertEqual([s.server for s in first.sources], ["fast"])
                with patch.object(self.library.races, "resolve", joining):
                    later = executor.submit(self.resolve, complete=True)
                    self.assertTrue(joined.wait(2))
                    self.assertEqual(self.library.languages("anilist-1", "1")[0], {"und"})
            finally:
                release.set()
            all_sources = later.result(timeout=3)
            self.assertEqual(sorted(s.server for s in all_sources.sources), ["fast", "slow"])
            self.assertFalse(all_sources.pending)

    def test_rejected_sources_never_returned(self):
        with (
            patch.object(anivexa, "fetch", self.fake),
            patch.object(anivexa, "is_browser_playable", return_value=False),
            self.assertRaises(AppError) as failure,
        ):
            self.resolve()
        self.assertEqual(failure.exception.code, "PROVIDER_UNAVAILABLE")

    def test_retry_once_and_never_reuse_finished_urls(self):
        calls = []

        def fetch(path, port):
            if "watch/" in path:
                calls.append(path)
                if len(calls) <= 2:
                    return None
            return self.fake(path, port)

        with (
            patch.object(anivexa, "fetch", fetch),
            patch.object(anivexa, "is_browser_playable", return_value=True),
        ):
            self.assertEqual(len(self.resolve(complete=True).sources), 2)
            self.assertEqual(len(calls), 4)
            self.assertEqual(len(self.resolve(complete=True).sources), 2)
            self.assertEqual(len(calls), 6)

    def test_failed_probe_is_deprioritized_and_cannot_poison_alternatives(self):
        with (
            patch.object(anivexa, "fetch", self.fake),
            patch.object(
                anivexa, "is_browser_playable", lambda source, origin: source.server == "fast"
            ),
        ):
            result = self.resolve(complete=True)
        self.assertEqual([s.server for s in result.sources], ["fast"])
        health = self.library.races.health
        self.assertLess(health["fast", "sub"], health["slow", "sub"])
        self.assertFalse(self.library.races.active)

    def test_failed_connector_and_late_refresh_preserve_active_languages(self):
        def provider(row):
            if row.provider == "slow":
                raise RuntimeError("connector unavailable")
            return original(row)

        original = anivexa.streams_for
        with (
            patch.object(anivexa, "fetch", self.fake),
            patch.object(anivexa, "is_browser_playable", return_value=True),
            patch.object(anivexa, "streams_for", provider),
        ):
            self.library.resolved_audio["anilist-1", "1"] = frozenset({"en"})
            self.assertEqual(self.resolve(complete=True).sources[0].server, "fast")
            self.assertEqual(self.library.languages("anilist-1", "1")[0], {"en", "und"})
