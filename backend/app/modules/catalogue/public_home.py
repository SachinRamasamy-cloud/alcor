"""Bounded public homepage cache. Never accept arbitrary GraphQL or account data."""

import asyncio
import json
from datetime import UTC, datetime, timedelta

import httpx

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
        for kind, size in (("anime", 12), ("manga", 6))
    ]
    pages.extend(
        f"{name}: Page(page: 1, perPage: 24) {{ pageInfo {{ hasNextPage }} "
        f"media(type: ANIME, isAdult: false, sort: {sort}) {{ ...Tile }} }}"
        for name, sort in filters.items()
    )
    query = (
        "query AlcorHomeBatch($tomorrow: FuzzyDateInt) { genres: GenreCollection "
        + " ".join(pages)
        + " } fragment Tile on Media { " + FIELDS + " }"
    )
    return {"query": query, "variables": {"tomorrow": int(tomorrow.strftime("%Y%m%d"))}}


async def public_home(redis, expanded: bool):
    payload = home_request(expanded)
    key = f"alcor:public:home:v1:{int(expanded)}:{payload['variables']['tomorrow']}"
    cached = await redis.get(key)
    if cached:
        return json.loads(cached)
    # Bound cold fills to one per variant across workers, including on upstream failure.
    if await redis.get("alcor:public:home:cooldown") or not await redis.set(
        key + ":fill", "1", nx=True, ex=15
    ):
        raise AppError(503, "UPSTREAM_UNAVAILABLE", "Shared catalogue busy.")
    async with asyncio.timeout(5), httpx.AsyncClient(trust_env=False) as client:
        response = await client.post("https://graphql.anilist.co", json=payload)
    if response.status_code == 429:
        retry = response.headers.get("Retry-After", "")
        seconds = int(retry) if retry.isdecimal() and len(retry) < 8 else 60
        await redis.set("alcor:public:home:cooldown", "1", ex=max(60, seconds))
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
        if not isinstance(page, dict) or not isinstance(page.get("media"), list) or any(
            not isinstance(item, dict) or item.get("isAdult") is not False
            or not item.get("title") or not item.get("id") for item in page["media"]
        ):
            raise AppError(503, "UPSTREAM_UNAVAILABLE", "Invalid catalogue.")
    await redis.set(key, json.dumps(data), ex=120)
    return data
