import unittest
from unittest.mock import AsyncMock, patch

import httpx

from app.core.errors import AppError
from app.modules.catalogue.public_home import home_request, public_home


class SharedHomeTests(unittest.IsolatedAsyncioTestCase):
    def test_public_variants(self):
        self.assertNotIn("trending:", home_request(False)["query"])
        self.assertIn("trending:", home_request(True)["query"])
        self.assertEqual(home_request(True)["query"].count("isAdult: false"), 7)

    async def test_hit_and_miss(self):
        redis = AsyncMock()
        redis.get.return_value = None
        data = {key: {"media": []} for key in ("anime", "manga", "topAnime", "newMovies")}
        data["genres"] = []
        response = httpx.Response(200, json={"data": data}, request=httpx.Request("POST","https://example.org"))
        with patch.object(httpx.AsyncClient, "post", return_value=response) as send:
            self.assertEqual(await public_home(redis, False), data)
            self.assertEqual(redis.set.await_args.kwargs["ex"], 120)
            redis.get.return_value = redis.set.await_args.args[1]
            self.assertEqual(await public_home(redis, False), data)
            send.assert_awaited_once()

    async def test_partial_fills_are_discarded(self):
        redis = AsyncMock()
        redis.get.return_value = None
        response = httpx.Response(200, json={"data": {"genres":[]}}, request=httpx.Request("POST","https://example.org"))
        with patch.object(httpx.AsyncClient, "post", return_value=response):
            with self.assertRaises(AppError):
                await public_home(redis, True)
        redis.set.assert_awaited_once()
        self.assertTrue(redis.set.await_args.kwargs["nx"])

    async def test_429_sets_shared_cooldown(self):
        redis = AsyncMock()
        redis.get.return_value = None
        response = httpx.Response(429, headers={"Retry-After":"100"}, request=httpx.Request("POST","https://example.org"))
        with patch.object(httpx.AsyncClient, "post", return_value=response):
            with self.assertRaises(httpx.HTTPStatusError):
                await public_home(redis, True)
        redis.set.assert_awaited_with("alcor:public:home:cooldown","1",ex=100)
