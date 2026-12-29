"""Local Anivexa adapter. Only probe validated, pinned public HTTPS destinations."""

import json
import re
import socket
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from ipaddress import IPv6Address, ip_address
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator

from app.core.errors import AppError
from app.modules.playback.native_race import NativeRaces
from app.modules.playback.provider import (
    VIDEO_TYPE,
    Caption,
    EpisodeIdentity,
    Listing,
    LocalProvider,
    Streams,
    Video,
)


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


class Mapping(EpisodeIdentity):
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


class Inventory(dict):
    """Carry progress on each request, never as shared mutable provider state."""

    def __init__(self, rows=None, *, pending=False):
        super().__init__(rows or {})
        self.pending = pending


def fetch(path, port=4000, *, complete=False):
    inventory = bool(re.fullmatch(r"episodes/[0-9]+", path))
    try:
        with httpx.stream(
            "GET",
            f"http://127.0.0.1:{port}/" + path,
            trust_env=False,
            timeout=21 if inventory else 3.5 if port == 4001 else 12,
            headers={"X-Alcor-Complete": "1"} if inventory and complete else {},
            follow_redirects=False,
        ) as response:
            response.raise_for_status()
            content = bytearray()
            for chunk in response.iter_bytes():
                content.extend(chunk)
                if len(content) > 4_000_000:
                    raise ValueError("Resolver response too large")
            data = json.loads(content)
            if isinstance(data, dict):
                if inventory:
                    return Inventory(data, pending=response.headers.get("X-Alcor-Pending") == "1")
                return data
    except httpx.ReadTimeout:
        # The native worker may still be resolving the exact watch path.
        if port == 4001 and path.startswith("watch/"):
            return None
    except (httpx.HTTPError, ValueError, RecursionError):
        pass
    if port == 4001 and inventory:
        raise AppError(503, "PROVIDER_UNAVAILABLE", "Inventory unavailable.", retryable=True)
    return {}


def matching(row, responses):
    """Index once per provider/title per request. Duplicate keys stay ambiguous."""
    path = row.inventory_path
    if path not in responses:
        provider = fetch(path).get(row.provider)
        episodes = provider.get("episodes") if isinstance(provider, dict) else None
        index = {}
        for mode in ("sub", "dub"):
            items = episodes.get(mode) if isinstance(episodes, dict) else None
            if not isinstance(items, list):
                continue
            for ep in items:
                if not isinstance(ep, dict):
                    continue
                identity = mode, str(ep.get("number"))
                index[identity] = (
                    ep.get("id") if identity not in index and ep.get("audio") == mode else None
                )
        responses[path] = index
    return responses[path].get((row.mode, row.key)) == row.watch


class ProviderMode(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: str = Field(pattern=r"^[a-z0-9]{1,32}$")
    mode: Literal["sub", "dub"]
    audio: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]+)*$")


class Rule(ProviderMode):
    directory: str = Field(pattern=r"^https://[a-z0-9.-]+/(?:[a-zA-Z0-9_-]+/)+$")

    @field_validator("directory")
    @classmethod
    def validate_directory(cls, value):
        Destination(url=value)
        return value


class Discovery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    discover: list[Rule] = Field(min_length=1)


class Discovered(ProviderMode):
    directory: str | None = None
    listing: Listing
    watch: str

    @property
    def aid(self):
        return self.watch.split("/")[2]

    @property
    def key(self):
        return self.listing.key


def released(value):
    if not isinstance(value, str):
        return None
    try:
        # A calendar date alone cannot establish a release time within that day.
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            date = datetime.fromisoformat(value).replace(tzinfo=UTC) + timedelta(days=1)
        else:
            date = datetime.fromisoformat(value)
        return date if date.tzinfo and date <= datetime.now(UTC) else None
    except (ValueError, OverflowError):
        return None


def episode_key(number):
    """Canonicalize numeric padding without guessing at provider-specific names."""
    value = str(number)
    if re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,6})?", value):
        integer, dot, fraction = value.partition(".")
        return str(int(integer)) + dot + fraction
    if re.fullmatch(r"(SP|OVA|ONA|OAD|SPECIAL)-?[0-9]{1,6}", value, re.I | re.ASCII):
        return value.upper()
    return None


def episode_order(pair):
    key = pair[0]
    return (0, Decimal(key)) if key[0].isdigit() else (1, key)


def release_evidence(item):
    calendar = item.get("airDate")
    instant = item.get("airDateUtc")
    if not instant:
        return released(calendar)
    # A timezone-qualified timestamp can establish a same-day release. Never
    # override a conflicting date or accept a date-only value as an instant.
    if not isinstance(instant, str) or "T" not in instant:
        return None
    precise = released(instant)
    if not precise or not calendar:
        return precise
    if calendar == precise.date().isoformat():
        return precise
    other = released(calendar)
    return max(other, precise) if other else None


def discover(ref, rules, selected=None, *, complete=False):
    if rules == [] or not re.fullmatch(r"anilist-[1-9][0-9]{0,9}", ref):
        return {}
    aid = ref[8:]
    results = Inventory()
    responses = {}
    if rules == "all":
        path = f"episodes/{aid}"
        responses = fetch(path, 4001, complete=True) if complete else fetch(path, 4001)
        results.pending = getattr(responses, "pending", False)
        rules = [
            ProviderMode(provider=name, mode=mode, audio="und")
            for name in responses
            if re.fullmatch(r"[a-z0-9]{1,32}", name)
            for mode in ("sub", "dub")
        ]
    for rule in rules:
        name = rule.provider
        if name not in responses:
            responses[name] = fetch(f"episodes/{name}/{aid}?map=false").get(name)
        provider = responses[name]
        groups = provider.get("episodes") if isinstance(provider, dict) else None
        items = groups.get(rule.mode) if isinstance(groups, dict) else None
        if not isinstance(items, list):
            continue
        unique = {}
        native = not isinstance(rule, Rule)
        for item in items:
            if not isinstance(item, dict):
                continue
            key = episode_key(item.get("number")) if native else str(item.get("number"))
            if not key or (selected is not None and key != selected):
                continue
            if not native and not re.fullmatch(r"[1-9][0-9]{0,8}", key):
                continue
            if key not in unique:
                unique[key] = item
            elif not native or unique[key] != item:
                unique[key] = None
        for key, item in unique.items():
            if not item or item.get("audio") != rule.mode:
                continue
            prefix = f"watch/{name}/{aid}/{rule.mode}/{name}-"
            watch = item.get("id")
            if not isinstance(watch, str):
                continue
            if name == "animesalt" and native:
                if not re.fullmatch(prefix + r"[a-zA-Z0-9-]+", watch):
                    continue
            elif watch not in (prefix + key, prefix + str(item["number"])):
                continue
            date = release_evidence(item) if native else released(item.get("airDate"))
            if date:
                kind = "regular" if key.isdigit() and key != "0" else "extra"
                listing = Listing(key=key, label=key, released_at=date, kind=kind)
                row = Discovered(**rule.model_dump(), listing=listing, watch=watch)
                results.setdefault(key, []).append(row)
    return results


def browser_type(url, kind):
    if not re.fullmatch(r"https://[a-z0-9.-]+\.[a-z]+/[^\s\\]*", url):
        return None
    if urlsplit(url).hostname.endswith((".local", ".localhost")):
        return None
    if kind in ("hls", "m3u8"):
        return "application/vnd.apple.mpegurl"
    if kind in ("mp4", "webm"):
        return f"video/{kind}"
    return kind if isinstance(kind, str) and re.fullmatch(VIDEO_TYPE, kind) else None


def streams_for(row):
    native = isinstance(row, Discovered) and row.directory is None
    payload = fetch(row.watch, 4001) if native else fetch(row.watch)
    if native and payload is None:
        return None
    if (
        str(payload.get("anilistId")) != row.aid
        or (episode_key(payload.get("episode")) if native else str(payload.get("episode"))) != row.key
        or payload.get("audio") != row.mode
        or not isinstance(payload.get("streams"), list)
    ):
        return []
    approved = (
        {source.url: source.quality for source in row.sources} if isinstance(row, Mapping) else {}
    )
    results = []
    for stream in payload["streams"]:
        if not isinstance(stream, dict) or any(
            stream.get(k) for k in ("headers", "referer", "key", "playlist_key", "drm")
        ):
            continue
        url = stream.get("url")
        if not isinstance(url, str):
            continue
        if native:
            mime = browser_type(url, stream.get("type"))
            if mime and stream.get("audio", row.mode) == row.mode:
                results.append(
                    Video(
                        server=row.provider,
                        mode=row.mode,
                        url=url,
                        audio=row.audio,
                        quality="Auto",
                        type=mime,
                    )
                )
            continue
        if isinstance(row, Discovered):
            if not url.startswith(row.directory) or not re.fullmatch(
                r"(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(mp4|webm)",
                url[len(row.directory) :],
            ):
                continue
            approved[url] = "Auto"
        if url not in approved:
            continue
        kind = url.rsplit(".", 1)[1]
        if stream.get("type") == kind and stream.get("audio", row.mode) == row.mode:
            results.append(
                Video(
                    server=row.provider,
                    mode=row.mode,
                    url=url,
                    audio=row.audio,
                    quality=approved[url],
                    type="video/" + kind,
                )
            )
    return results


# Bound concurrent media connections across requests, not just within one episode.
_PROBES = ThreadPoolExecutor(max_workers=8)


def is_browser_playable(source: Video, origin: str) -> bool:
    """Screen response headers only. Decoding and segment access still need a browser."""
    try:
        if not browser_type(source.url, source.type):
            return False
        target = httpx.URL(source.url)
        host = target.host
        answers = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        addresses = [ip_address(answer[4][0]) for answer in answers]
        for ip in addresses:
            if not ip.is_global or ip.is_multicast or ip.is_reserved:
                return False
            if isinstance(ip, IPv6Address) and (ip.ipv4_mapped or ip.sixtofour or ip.teredo):
                return False
        if not addresses:
            return False
        # Connect by numeric address so DNS cannot change between check and TLS.
        # A fresh transport avoids cross-host connection reuse and URL logging.
        request = httpx.Request(
            "GET",
            target.copy_with(host=str(addresses[0])),
            headers={"Host": host, "Origin": origin},
            extensions={"sni_hostname": host, "timeout": httpx.Timeout(3.0).as_dict()},
        )
        with httpx.HTTPTransport(trust_env=False) as transport:
            response = transport.handle_request(request)
            try:
                mime = response.headers.get("content-type", "").partition(";")[0].strip().lower()
                return (
                    response.status_code in (200, 206)
                    and mime not in ("text/html", "application/json")
                    and response.headers.get("access-control-allow-origin") in ("*", origin)
                )
            finally:
                response.close()
    except (OSError, ValueError, httpx.HTTPError, httpx.InvalidURL):
        return False


def native_sources(groups, origin):
    unique = {}
    for group in groups:
        for source in group or ():
            key = (source.url, source.type, source.mode, source.audio)
            unique.setdefault(key, source)
    sources = list(unique.values())
    if not origin:
        return sources
    checks = _PROBES.map(lambda source: is_browser_playable(source, origin), sources)
    return [source for source, ok in zip(sources, checks, strict=True) if ok]


def _unprobed(source, origin):
    """Non-browser API callers keep the previous unprobed delivery contract."""
    return origin is None


class PlaybackLibrary(LocalProvider):
    def __init__(self, local: Path | None, manifest: bytes, content, previous):
        super().__init__(local, content, previous)
        self.remote: dict[tuple[str, str], list[Mapping]] = {}
        seen = set()
        self.rules = []
        self.resolved_audio = {}
        self.races = NativeRaces()
        self.audio_lock = Lock()
        if manifest.lstrip().startswith(b"{"):
            if json.loads(manifest) == {"providers": "all"}:
                self.rules = "all"
                return
            self.rules = Discovery.model_validate_json(manifest).discover
            if len({(r.provider, r.mode) for r in self.rules}) != len(self.rules):
                raise ValueError("Duplicate discovery rule")
            return
        for row in TypeAdapter(list[Mapping]).validate_json(manifest):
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
        return self.inventory_status(ref)[0]

    def inventory_status(self, ref, complete=False):
        listings = super().inventory(ref)
        responses = {}
        for (reference, _), variants in self.remote.items():
            if reference != ref or variants[0].released_at > datetime.now(UTC):
                continue
            modes = []
            for row in variants:
                if matching(row, responses) and row.mode not in modes:
                    modes.append(row.mode)
            if modes:
                listings.append(variants[0].listing.model_copy(update={"modes": modes}))
        try:
            if complete and self.rules == "all":
                discovered = discover(ref, self.rules, complete=True)
            else:
                discovered = discover(ref, self.rules)
        except AppError as exc:
            if listings and exc.code == "PROVIDER_UNAVAILABLE":
                return listings, False
            raise
        for key, rows in sorted(discovered.items(), key=episode_order):
            if (ref, key) not in self.entries:
                modes = list(dict.fromkeys(row.mode for row in rows))
                listings.append(rows[0].listing.model_copy(update={"modes": modes}))
        return listings, getattr(discovered, "pending", False)

    def _resolve_native(self, ref, key, origin, complete):
        # A complete request is an explicit follow-up. Never widen the episode
        # or origin, and never retry a failed watch path in the inventory fallback.
        remaining = 9.0
        tried = set()
        for final in (False, True):
            candidates = (
                discover(ref, self.rules, key, complete=True)
                if final else discover(ref, self.rules, key)
            )
            incomplete = getattr(candidates, "pending", False)
            if incomplete and complete and not final:
                continue
            rows = [row for row in candidates.get(key, []) if row.watch not in tried]
            if rows:
                tried.update(row.watch for row in rows)
                started = monotonic()
                sources, pending = self.races.resolve(
                    rows, origin, complete or not origin, streams_for,
                    is_browser_playable if origin else _unprobed,
                    _PROBES, started + remaining,
                )
                remaining -= monotonic() - started
                if sources:
                    if not origin:
                        order = {(row.provider, row.mode): i for i, row in enumerate(rows)}
                        sources.sort(key=lambda s: order.get((s.server, s.mode), len(rows)))
                    return sources, pending or incomplete
            if not incomplete or remaining <= 0:
                break
        if tried or incomplete:
            raise AppError(503, "PROVIDER_UNAVAILABLE", "Episode unavailable.", retryable=True)
        return None, False

    def resolve(self, ref, key, origin: str | None = None, *, complete: bool = False):
        valid = episode_key(key) == key if self.rules == "all" else re.fullmatch(r"[1-9][0-9]{0,8}", key)
        if self.rules and (ref, key) not in self.entries and valid:
            pending = False
            if self.rules == "all":
                sources, pending = self._resolve_native(ref, key, origin, complete)
            else:
                self.resolved_audio.pop((ref, key), None)
                rows = discover(ref, self.rules, key).get(key)
                sources = [source for row in rows for source in streams_for(row)] if rows else None
            if sources is not None:
                if not sources:
                    raise AppError(
                        503, "PROVIDER_UNAVAILABLE", "Episode unavailable.", retryable=True
                    )
                # An early response and a late refresh can finish in either order.
                # Keep validated audio IDs for this manifest snapshot, never source URLs.
                with self.audio_lock:
                    audio = frozenset(s.audio for s in sources)
                    if self.rules == "all":
                        audio |= self.resolved_audio.get((ref, key), frozenset())
                    self.resolved_audio[ref, key] = audio
                return Streams(sources=sources, subtitles=[], pending=pending)
        variants = self.remote.get((ref, key))
        if not variants or variants[0].released_at > datetime.now(UTC):
            return super().resolve(ref, key)
        sources = []
        responses = {}
        for row in variants:
            if matching(row, responses):
                sources.extend(streams_for(row))
        if not sources:
            raise AppError(503, "PROVIDER_UNAVAILABLE", "Episode unavailable.", retryable=True)
        tracks = [Caption(url=t.url, language=t.language) for t in variants[0].subtitles]
        return Streams(sources=sources, subtitles=tracks)

    def languages(self, ref, key):
        audio = self.resolved_audio.get((ref, key))
        if audio:
            return audio, set()
        variants = self.remote.get((ref, key))
        if variants and variants[0].released_at <= datetime.now(UTC):
            return {row.audio for row in variants}, {t.language for t in variants[0].subtitles}
        return super().languages(ref, key)
