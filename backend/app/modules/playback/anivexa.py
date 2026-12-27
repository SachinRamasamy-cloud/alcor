"""Local Anivexa adapter. Never follow URLs supplied by a client or resolver."""

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator

from app.core.errors import AppError
from app.modules.playback.provider import Caption, Listing, LocalProvider, Streams, Video


class Destination(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str

    @field_validator("url")
    @classmethod
    def public_host(cls, value):
        host = urlsplit(value).hostname or ""
        if (
            "." not in host
            or not host.split(".")[-1].isalpha()
            or host.endswith((".localhost", ".local"))
        ):
            raise ValueError("Expected a public media domain")
        return value


class ApprovedFile(Destination):
    url: str = Field(pattern=r"^https://[a-z0-9.-]+/[a-zA-Z0-9_./%~-]+\.(webm|mp4)$")
    quality: str = Field(min_length=1, max_length=24)


class ApprovedTrack(Destination):
    url: str = Field(pattern=r"^https://[a-z0-9.-]+/[a-zA-Z0-9_./%~-]+\.vtt$")
    language: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]+)*$")


class Mapping(Listing):
    model_config = ConfigDict(extra="forbid")
    reference: str = Field(pattern=r"^anilist-[1-9][0-9]{0,9}$")
    key: str = Field(pattern=r"^[1-9][0-9]{0,8}$")
    provider: str = Field(pattern=r"^[a-z0-9]{1,32}$")
    mode: Literal["sub", "dub"]
    audio: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]+)*$")
    sources: list[ApprovedFile] = Field(min_length=1)
    subtitles: list[ApprovedTrack] = Field(default_factory=list)

    @property
    def aid(self):
        return self.reference.removeprefix("anilist-")

    @property
    def watch(self):
        return f"watch/{self.provider}/{self.aid}/{self.mode}/{self.provider}-{self.key}"

    @property
    def inventory_path(self):
        return f"episodes/{self.provider}/{self.aid}?map=false"

    @property
    def listing(self):
        return Listing.model_validate(self.model_dump(include=set(Listing.model_fields)))


def fetch(path):
    try:
        with httpx.stream(
            "GET",
            "http://127.0.0.1:4000/" + path,
            trust_env=False,
            timeout=12,
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            content = bytearray()
            for chunk in response.iter_bytes():
                content.extend(chunk)
                if len(content) > 4_000_000:
                    return {}
            data = json.loads(content)
            return data if isinstance(data, dict) else {}
    except (httpx.HTTPError, ValueError, RecursionError):
        return {}


def matching(row, payload):
    provider = payload.get(row.provider)
    episodes = provider.get("episodes") if isinstance(provider, dict) else None
    items = episodes.get(row.mode) if isinstance(episodes, dict) else None
    if not isinstance(items, list):
        return False
    matches = [ep for ep in items if isinstance(ep, dict) and str(ep.get("number")) == row.key]
    return (
        len(matches) == 1
        and matches[0].get("id") == row.watch
        and matches[0].get("audio") == row.mode
    )


def streams_for(row):
    payload = fetch(row.watch)
    if (
        str(payload.get("anilistId")) != row.aid
        or str(payload.get("episode")) != row.key
        or payload.get("audio") != row.mode
        or not isinstance(payload.get("streams"), list)
    ):
        return []
    approved = {source.url: source.quality for source in row.sources}
    results = []
    for stream in payload["streams"]:
        if not isinstance(stream, dict) or any(
            stream.get(k) for k in ("headers", "referer", "key", "playlist_key", "drm")
        ):
            continue
        url = stream.get("url")
        if not isinstance(url, str) or url not in approved:
            continue
        kind = url.rsplit(".", 1)[1]
        if stream.get("type") == kind and stream.get("audio", row.mode) == row.mode:
            results.append(
                Video(url=url, audio=row.audio, quality=approved[url], type="video/" + kind)
            )
    return results


class PlaybackLibrary(LocalProvider):
    def __init__(self, local: Path | None, manifest: Path):
        super().__init__(local)
        self.remote: dict[tuple[str, str], list[Mapping]] = {}
        seen = set()
        for row in TypeAdapter(list[Mapping]).validate_json(manifest.read_bytes()):
            identity = row.reference, row.key
            variants = self.remote.setdefault(identity, [])
            if (
                identity in self.entries
                or row.watch in seen
                or (
                    variants
                    and (
                        variants[0].listing != row.listing or variants[0].subtitles != row.subtitles
                    )
                )
            ):
                raise ValueError("Ambiguous episode")
            seen.add(row.watch)
            variants.append(row)

    def inventory(self, ref):
        listings = super().inventory(ref)
        responses = {}
        for (reference, _), variants in self.remote.items():
            if reference != ref or variants[0].released_at > datetime.now(UTC):
                continue
            for row in variants:
                path = row.inventory_path
                if path not in responses:
                    responses[path] = fetch(path)
                if matching(row, responses[path]):
                    listings.append(row.listing)
                    break
        return listings

    def resolve(self, ref, key):
        variants = self.remote.get((ref, key))
        if not variants or variants[0].released_at > datetime.now(UTC):
            return super().resolve(ref, key)
        sources = []
        for row in variants:
            if matching(row, fetch(row.inventory_path)):
                sources.extend(streams_for(row))
        if not sources:
            raise AppError(503, "PROVIDER_UNAVAILABLE", "Episode unavailable.", retryable=True)
        tracks = [Caption(url=t.url, language=t.language) for t in variants[0].subtitles]
        return Streams(sources=sources, subtitles=tracks)

    def languages(self, ref, key):
        variants = self.remote.get((ref, key))
        if variants and variants[0].released_at <= datetime.now(UTC):
            return {row.audio for row in variants}, {t.language for t in variants[0].subtitles}
        return super().languages(ref, key)
