"""Bounded public homepage cache. Never accept arbitrary GraphQL or account data."""

import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta

import httpx
from fastapi import BackgroundTasks
from redis.exceptions import RedisError

from app.core.errors import AppError

FIELDS = """id idMal type title { romaji english native } description(asHtml: false)
coverImage { large } bannerImage format countryOfOrigin status season seasonYear
startDate { year month day } episodes chapters duration trailer { site id }
nextAiringEpisode { airingAt episode } averageScore genres isAdult"""


def home_request(expanded: bool):
    tomorrow = datetime.now(UTC) + timedelta(days=1)
    filters = {
        "newMovies": "START_DATE_DESC, format: MOVIE, status_not: NOT_YET_RELEASED, "
        "startDate_lesser: $tomorrow",
        "topAnime": "SCORE_DESC",
    }
    if expanded:
        filters.update(
            trending="TRENDING_DESC",
            airing="POPULARITY_DESC, status: RELEASING",
            upcoming="POPULARITY_DESC, status: NOT_YET_RELEASED",
        )
    pages = [
        f"{kind}: Page(perPage: {size}) {{ media(type: {kind.upper()}, "
        "isAdult: false, sort: POPULARITY_DESC) { ...Tile } }"
        for kind, size in (("anime", 24), ("manga", 6))
    ]
    pages.extend(
        f"{name}: Page(page: 1, perPage: 24) {{ pageInfo {{ hasNextPage }} "
        f"media(type: ANIME, isAdult: false, sort: {sort}) {{ ...Tile }} }}"
        for name, sort in filters.items()
    )
    query = (
        "query AlcorHomeBatch($tomorrow: FuzzyDateInt) { genres: GenreCollection "
        + " ".join(pages)
        + " } fragment Tile on Media { "
        + FIELDS
        + " }"
    )
    return {"query": query, "variables": {"tomorrow": int(tomorrow.strftime("%Y%m%d"))}}


COOLDOWN = "alcor:public:home:cooldown"


async def _refresh(redis, key, payload, expanded):
    # Run only after sending the cached response. Never renew a failed fill.
    try:
        ttl = await redis.ttl(key)
        if (
            0 <= ttl <= 30
            and not await redis.get(COOLDOWN)
            and await redis.set(key + ":fill", "1", nx=True, ex=15)
        ):
            await _fill(redis, key, payload, expanded)
    except (RedisError, httpx.HTTPError, ValueError, TimeoutError, AppError) as exc:
        logging.getLogger(__name__).warning("Homepage refresh failed: %s", type(exc).__name__)


async def public_home(redis, expanded: bool, background: BackgroundTasks | None = None):
    payload = home_request(expanded)
    key = f"alcor:public:home:v2:{int(expanded)}:{payload['variables']['tomorrow']}"
    cached = await redis.get(key)
    if cached:
        data = json.loads(cached)
        if background is not None:
            background.add_task(_refresh, redis, key, payload, expanded)
        return data
    if await redis.get(COOLDOWN):
        raise AppError(503, "UPSTREAM_UNAVAILABLE", "Shared catalogue busy.")
    if not await redis.set(key + ":fill", "1", nx=True, ex=15):
        # Give the filling worker a short head start within the browser timeout.
        for delay in (0.05, 0.1, 0.2, 0.3):
            await asyncio.sleep(delay)
            cached = await redis.get(key)
            if cached:
                return json.loads(cached)
        raise AppError(503, "UPSTREAM_UNAVAILABLE", "Shared catalogue busy.")
    return await _fill(redis, key, payload, expanded)


async def _fill(redis, key, payload, expanded):
    async with asyncio.timeout(5), httpx.AsyncClient(trust_env=False) as client:
        response = await client.post("https://graphql.anilist.co", json=payload)
    if response.status_code == 429:
        retry = response.headers.get("Retry-After", "")
        seconds = int(retry) if retry.isdecimal() and len(retry) < 8 else 60
        await redis.set(COOLDOWN, "1", ex=max(60, seconds))
    response.raise_for_status()
    body = response.json()
    data = body.get("data") if isinstance(body, dict) else None
    if not isinstance(data, dict) or body.get("errors") or not isinstance(data.get("genres"), list):
        raise AppError(503, "UPSTREAM_UNAVAILABLE", "Incomplete catalogue.")
    names = ["anime", "manga", "topAnime", "newMovies"]
    if expanded:
        names.extend(["trending", "airing", "upcoming"])
    for name in names:
        page = data.get(name)
        if (
            not isinstance(page, dict)
            or not isinstance(page.get("media"), list)
            or any(
                not isinstance(item, dict)
                or item.get("isAdult") is not False
                or not item.get("title")
                or not item.get("id")
                for item in page["media"]
            )
        ):
            raise AppError(503, "UPSTREAM_UNAVAILABLE", "Invalid catalogue.")
    await redis.set(key, json.dumps(data), ex=120)
    return data
