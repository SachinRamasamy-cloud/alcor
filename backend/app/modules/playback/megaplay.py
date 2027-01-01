"""Release-checked embed selection. No arbitrary URLs or media relay."""

import json
import re
from collections import OrderedDict
from threading import Lock
from time import monotonic
from typing import Literal

import httpx
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.modules.playback.anikoto import AniKoto
from app.modules.playback.provider import Listing
from app.modules.playback.release import release_evidence


class Embedded(BaseModel):
    embed: Literal["megaplay"]
    mal_id: int | None
    anikoto: dict[Literal["sub", "dub"], int] = Field(
        default_factory=dict, exclude_if=lambda links: not links
    )


def fetch(aid: str) -> dict:
    with httpx.stream(
        "GET",
        "https://api.ani.zip/mappings",
        params={"anilist_id": aid},
        timeout=10,
        follow_redirects=False,
    ) as response:
        response.raise_for_status()
        data = bytearray()
        for part in response.iter_bytes():
            data.extend(part)
            if len(data) > 4_000_000:
                raise ValueError("Oversized mapping")
        return json.loads(data)


def missing():
    return AppError(404, "SOURCE_NOT_FOUND", "Episode unavailable.")


class MegaPlay:
    def __init__(self):
        self.primary = AniKoto()
        self.cache = OrderedDict()
        self.lock = Lock()
        self.lanes = [Lock() for _ in range(32)]
        self.size = 0

    def current(self):
        return self

    def mapping(self, aid: str):
        if not re.fullmatch(r"[1-9][0-9]{0,9}", aid) or int(aid) > 2147483647:
            raise missing()
        # Coalesce the detail, watch and metadata requests for one title.
        with self.lanes[int(aid) % len(self.lanes)]:
            with self.lock:
                hit = self.cache.get(aid)
                if hit and hit[0] > monotonic():
                    self.cache.move_to_end(aid)
                    return hit[1]
            try:
                body = fetch(aid)
                if not isinstance(body, dict) or not isinstance(body.get("episodes"), dict):
                    raise ValueError()
                ids = body.get("mappings")
                if not isinstance(ids, dict) or str(ids.get("anilist_id")) != aid:
                    raise ValueError()
                weight = len(json.dumps(body))
            except (ValueError, httpx.HTTPError, RecursionError) as exc:
                raise AppError(
                    503, "PROVIDER_UNAVAILABLE", "Episode list unavailable.", retryable=True
                ) from exc
            with self.lock:
                old = self.cache.pop(aid, None)
                self.size += weight - (old[2] if old else 0)
                self.cache[aid] = (monotonic() + 300, body, weight)
                while len(self.cache) > 128 or self.size > 24_000_000:
                    self.size -= self.cache.popitem(last=False)[1][2]
            return body

    def catalogue(self, ref):
        match = re.fullmatch(r"anilist-([1-9][0-9]{0,9})", ref)
        if not match:
            raise missing()
        return self.mapping(match[1])

    @staticmethod
    def listing(key, item):
        if (
            not re.fullmatch(r"[1-9][0-9]{0,8}", key)
            or not isinstance(item, dict)
            or str(item.get("episode", key)) != key
        ):
            return None
        when = release_evidence({**item, "airDate": item.get("airDate") or item.get("airdate")})
        if when:
            return Listing(key=key, label=key, released_at=when)
        return None

    def inventory(self, ref):
        body = self.catalogue(ref)
        episodes = body["episodes"]
        primary = self.primary.episodes(ref[8:], body["mappings"].get("mal_id"))
        return sorted(
            [
                row.model_copy(update={"modes": list(primary[k])}) if k in primary else row
                for k, v in episodes.items()
                if (row := self.listing(k, v))
            ],
            key=lambda row: int(row.key),
        )

    def resolve(self, ref, key):
        body = self.catalogue(ref)
        if not self.listing(key, body["episodes"].get(key)):
            raise missing()
        mal = str(body["mappings"].get("mal_id"))
        return Embedded(
            embed="megaplay",
            anikoto=self.primary.episodes(ref[8:], body["mappings"].get("mal_id")).get(key, {}),
            mal_id=int(mal) if re.fullmatch("[1-9][0-9]{0,8}", mal) else None,
        )

    def languages(self, ref, key):
        self.resolve(ref, key)
        return {"ja", "en"}, set()

    def asset(self, token):
        raise missing()
