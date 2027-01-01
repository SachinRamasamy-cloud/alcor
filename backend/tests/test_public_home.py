import unittest
from unittest.mock import AsyncMock, patch

import httpx

from app.core.errors import AppError
from app.modules.catalogue.public_home import home_request, public_home


class SharedHomeTests(unittest.IsolatedAsyncioTestCase):
    def test_public_variants(self):
        self.assertNotIn("trending:", home_request(False)["query"])
        self.assertIn("anime: Page(perPage: 24)", home_request(True)["query"])
        self.assertIn("trending:", home_request(True)["query"])
        self.assertEqual(home_request(True)["query"].count("isAdult: false"), 7)

    async def test_hit_and_miss(self):
        redis = AsyncMock()
        redis.get.return_value = None
        data = {key: {"media": []} for key in ("anime", "manga", "topAnime", "newMovies")}
        data["genres"] = []
        response = httpx.Response(
            200, json={"data": data}, request=httpx.Request("POST", "https://example.org")
        )
        with patch.object(httpx.AsyncClient, "post", return_value=response) as send:
            self.assertEqual(await public_home(redis, False), data)
            self.assertEqual(redis.set.await_args.kwargs["ex"], 120)
            redis.get.return_value = redis.set.await_args.args[1]
            self.assertEqual(await public_home(redis, False), data)
            send.assert_awaited_once()

    async def test_partial_fills_are_discarded(self):
        redis = AsyncMock()
        redis.get.return_value = None
        response = httpx.Response(
            200, json={"data": {"genres": []}}, request=httpx.Request("POST", "https://example.org")
        )
        with patch.object(httpx.AsyncClient, "post", return_value=response):
            with self.assertRaises(AppError):
                await public_home(redis, True)
        redis.set.assert_awaited_once()
        self.assertTrue(redis.set.await_args.kwargs["nx"])

    async def test_429_sets_shared_cooldown(self):
        redis = AsyncMock()
        redis.get.return_value = None
        response = httpx.Response(
            429,
            headers={"Retry-After": "100"},
            request=httpx.Request("POST", "https://example.org"),
        )
        with patch.object(httpx.AsyncClient, "post", return_value=response):
            with self.assertRaises(httpx.HTTPStatusError):
                await public_home(redis, True)
        redis.set.assert_awaited_with("alcor:public:home:cooldown", "1", ex=100)

    async def test_refresh_runs_after_hit_and_leaves_last_good_data_on_failure(self):
        from fastapi import BackgroundTasks

        redis = AsyncMock()
        redis.get.side_effect = ['{"genres":["Action"]}', None]
        redis.ttl.return_value = 15
        redis.set.return_value = True
        tasks = BackgroundTasks()
        with patch.object(httpx.AsyncClient, "post", side_effect=httpx.ReadTimeout("slow")) as send:
            result = await public_home(redis, False, tasks)
            self.assertEqual(result["genres"], ["Action"])
            send.assert_not_called()
            await tasks()
            send.assert_awaited_once()
            redis.set.assert_awaited_once()
            self.assertTrue(redis.set.await_args.args[0].endswith(":fill"))

    async def test_coalesces_cold_misses(self):
        redis = AsyncMock()
        redis.get.side_effect = [None, None, '{"genres":["Action"]}']
        redis.set.return_value = False
        with patch.object(httpx.AsyncClient, "post") as send:
            self.assertEqual(await public_home(redis, False), {"genres": ["Action"]})
            send.assert_not_called()

    async def test_cooldown_never_starts_refresh(self):
        from fastapi import BackgroundTasks

        redis = AsyncMock()
        redis.get.side_effect = ['{"genres":["Action"]}', "1"]
        redis.ttl.return_value = 15
        tasks = BackgroundTasks()
        with patch.object(httpx.AsyncClient, "post") as send:
            await public_home(redis, False, tasks)
            await tasks()
            send.assert_not_called()
