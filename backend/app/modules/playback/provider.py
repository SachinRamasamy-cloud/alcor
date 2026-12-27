"""Operator-curated local media. No network fetch or client-supplied file paths."""

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter

from app.core.errors import AppError


class Track(BaseModel):
    model_config = ConfigDict(extra="forbid")
    file: str = Field(pattern=r"^[A-Za-z0-9_-][A-Za-z0-9._-]*\.vtt$")
    language: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]+)*$")


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid")
    file: str = Field(pattern=r"^[A-Za-z0-9_-][A-Za-z0-9._-]*\.(mp4|webm|m3u8)$")
    audio: str = Field(default="ja", pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]+)*$")
    quality: str = Field(default="Auto", max_length=24)


class Listing(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=128)
    label: str = Field(min_length=1, max_length=128)
    kind: Literal["regular", "extra"] = "regular"
    released_at: AwareDatetime
    source_episode_id: str | None = None


class Entry(Listing):
    reference: str = Field(
        pattern=r"^((anilist|mal)-[1-9][0-9]*|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})$"
    )
    sources: list[Source] = Field(min_length=1)
    subtitles: list[Track] = Field(default_factory=list)


class Video(BaseModel):
    url: str
    audio: str
    quality: str
    type: Literal["video/mp4", "video/webm", "application/vnd.apple.mpegurl"]


class Caption(BaseModel):
    url: str
    language: str


class Streams(BaseModel):
    sources: list[Video]
    subtitles: list[Caption]


def rewrite_playlist(path, register, depth):
    """Only clear VOD playlists with local TS segments or a single master level."""
    if depth > 1 or path.stat().st_size > 2_000_000:
        raise ValueError("Unsupported playlist")
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    if not lines or lines[0] != "#EXTM3U":
        raise ValueError("Invalid playlist")
    master = any(line.startswith("#EXT-X-STREAM-INF:") for line in lines)
    if master and depth or not master and "#EXT-X-ENDLIST" not in lines:
        raise ValueError("Expected VOD")
    output = []
    for line in lines:
        if not line:
            continue
        if line.startswith("#"):
            if (
                not re.fullmatch(
                    r"#(?:EXTM3U|EXT-X-(?:ENDLIST|INDEPENDENT-SEGMENTS|PLAYLIST-TYPE:VOD|(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE):[0-9]+|STREAM-INF:[A-Za-z0-9=,._\x22 -]+)|EXTINF:[0-9.]+,)",
                    line,
                )
                or "URI=" in line.upper()
            ):
                raise ValueError("Unsupported HLS tag")
            output.append(line)
        elif re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9._-]*\." + ("m3u8" if master else "ts"), line):
            output.append(register(line, depth + 1))
        else:
            raise ValueError("Invalid HLS destination")
    return "\n".join(output) + "\n"


class LocalProvider:
    def __init__(self, path: Path | None):
        self.assets = {}
        self.playlists = {}
        self.entries = {}
        if path is None:
            return
        root = path.resolve(strict=True).parent
        for item in TypeAdapter(list[Entry]).validate_json(path.read_bytes()):
            identity = item.reference, item.key
            if identity in self.entries:
                raise ValueError("Duplicate episode")

            def register(name, depth=0, release=item.released_at):
                target = root / name
                if target.resolve().parent != root or target.is_symlink():
                    raise ValueError("Invalid media path")
                token = uuid4().hex
                self.assets[token] = (target, release)
                if target.suffix == ".m3u8" and target.is_file():
                    self.playlists[token] = rewrite_playlist(target, register, depth)
                return "/api/v1/playback/files/" + token

            # Skip absent variants but reject traversal even on invalid entries.
            for asset in [*item.sources, *item.subtitles]:
                candidate = root / asset.file
                if candidate.is_symlink() or candidate.resolve().parent != root:
                    raise ValueError("Invalid asset")
            sources = [
                Video(
                    url=register(s.file),
                    audio=s.audio,
                    quality=s.quality,
                    type={
                        ".mp4": "video/mp4",
                        ".webm": "video/webm",
                        ".m3u8": "application/vnd.apple.mpegurl",
                    }[Path(s.file).suffix],
                )
                for s in item.sources
                if (root / s.file).is_file()
            ]
            tracks = [
                Caption(url=register(t.file), language=t.language)
                for t in item.subtitles
                if (root / t.file).is_file()
            ]
            self.entries[identity] = (
                Listing.model_validate(item.model_dump(include=set(Listing.model_fields))),
                Streams(sources=sources, subtitles=tracks),
            )

    def inventory(self, ref):
        return [
            listing
            for (reference, _), (listing, streams) in self.entries.items()
            if streams.sources and ref == reference and listing.released_at <= datetime.now(UTC)
        ]

    def asset(self, token):
        if token in self.assets:
            path, date = self.assets[token]
            if (
                date <= datetime.now(UTC)
                and path.is_file()
                and not path.is_symlink()
                and path.resolve().parent == path.parent
            ):
                return path
        raise AppError(404, "SOURCE_NOT_FOUND", "Source unavailable.")

    def resolve(self, ref, key):
        pair = self.entries.get((ref, key))
        if not pair or not pair[1].sources or pair[0].released_at > datetime.now(UTC):
            raise AppError(404, "SOURCE_NOT_FOUND", "Episode unavailable.")
        return pair[1]

    def languages(self, ref, key):
        streams = LocalProvider.resolve(self, ref, key)
        return {s.audio for s in streams.sources}, {s.language for s in streams.subtitles}


def load_provider(settings):
    if settings.app_env in {"development", "test"}:
        try:
            local = Path(settings.playback_manifest) if settings.playback_manifest else None
            if settings.playback_anivexa_manifest:
                from app.modules.playback.anivexa import PlaybackLibrary

                return PlaybackLibrary(local, Path(settings.playback_anivexa_manifest))
            if local:
                return LocalProvider(local)
        except (ValueError, OSError, RuntimeError):
            return None
    return None
