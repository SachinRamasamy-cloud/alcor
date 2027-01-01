"""Operator-curated local media. No network fetch or client-supplied file paths."""

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock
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


class EpisodeIdentity(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=128)
    label: str = Field(min_length=1, max_length=128)
    kind: Literal["regular", "extra"] = "regular"
    released_at: AwareDatetime
    source_episode_id: str | None = None


class Listing(EpisodeIdentity):
    modes: list[Literal["sub", "dub"]] | None = None


class Entry(EpisodeIdentity):
    reference: str = Field(
        pattern=r"^((anilist|mal)-[1-9][0-9]*|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})$"
    )
    sources: list[Source] = Field(min_length=1)
    subtitles: list[Track] = Field(default_factory=list)


VIDEO_TYPE = r"^(application/(vnd\.apple\.mpegurl|dash\+xml)|video/[a-z0-9][a-z0-9!#$&^_.+-]{0,126})$"


class Video(BaseModel):
    server: str | None = None
    mode: Literal["sub", "dub"] | None = None
    url: str
    audio: str
    quality: str
    type: str = Field(pattern=VIDEO_TYPE)


class Caption(BaseModel):
    url: str
    language: str


class Streams(BaseModel):
    sources: list[Video]
    subtitles: list[Caption]
    pending: bool = False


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
    def __init__(self, path: Path | None, content=None, previous=None):
        self.tokens = {}
        self.assets = {}
        self.playlists = {}
        self.entries = {}
        if path is None:
            return
        root = path.resolve(strict=True).parent
        for item in TypeAdapter(list[Entry]).validate_json(
            content if content is not None else path.read_bytes()
        ):
            identity = item.reference, item.key
            if identity in self.entries:
                raise ValueError("Duplicate episode")

            def register(
                name, depth=0, release=item.released_at, episode=(identity, item.source_episode_id)
            ):
                target = root / name
                if target.resolve().parent != root or target.is_symlink():
                    raise ValueError("Invalid media path")
                asset = (episode, target, release)
                token = previous.tokens.get(asset) if previous else None
                token = token or uuid4().hex
                self.tokens[asset] = token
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


def local_inventory(path: Path) -> bytes:
    """Index only a dedicated, explicitly admitted, flat collection."""
    content = path.read_bytes()
    if not content.lstrip().startswith(b"{"):
        return content
    # Keep every pair so a duplicate key cannot accidentally opt a directory in.
    if path.is_symlink() or json.loads(content, object_pairs_hook=list) != [
        ("discover", "anilist-v1")
    ]:
        raise ValueError("Invalid discovery configuration")
    rows = []
    for file in path.parent.iterdir():
        match = re.fullmatch(
            r"(anilist-[1-9][0-9]{0,9})\.([1-9][0-9]{0,8})\.([0-9]{8})\.([a-z]{2,3})\.(mp4|webm)",
            file.name,
        )
        if not match or file.is_symlink() or not file.is_file() or file.stat().st_nlink != 1:
            continue
        ref, key, date, language, _ = match.groups()
        release = datetime.strptime(date, "%Y%m%d").replace(tzinfo=UTC)
        rows.append(
            dict(
                reference=ref,
                key=key,
                label=key,
                released_at=release.isoformat(),
                sources=[{"file": file.name, "audio": language}],
            )
        )
    rows.sort(key=lambda item: (item["reference"], int(item["key"])))
    return json.dumps(rows).encode()


class ManifestLibrary:
    """One immutable provider snapshot per request, including range requests."""

    def __init__(self, settings):
        self.local = Path(settings.playback_manifest) if settings.playback_manifest else None
        remote = settings.playback_anivexa_manifest
        self.remote = Path(remote) if remote else None
        self.lock = Lock()
        self.snapshot = None
        self.contents = None

    def current(self):
        with self.lock:
            try:
                local = local_inventory(self.local) if self.local else None
                remote = self.remote.read_bytes() if self.remote else None
                if self.contents != (local, remote):
                    if remote is not None:
                        from app.modules.playback.anivexa import PlaybackLibrary

                        updated = PlaybackLibrary(self.local, remote, local, self.snapshot)
                    else:
                        updated = LocalProvider(self.local, local, self.snapshot)
                    self.snapshot = updated
                    self.contents = local, remote
                return self.snapshot
            except (ValueError, OSError, RuntimeError):
                self.snapshot = self.contents = None
                raise AppError(503, "PROVIDER_UNAVAILABLE", "Check the media library.") from None

    def languages(self, ref, key):
        return self.current().languages(ref, key)


def load_provider(settings):
    if settings.playback_provider == "megaplay" and settings.app_env != "staging":
        from app.modules.playback.megaplay import MegaPlay

        return MegaPlay()
    if settings.app_env in {"development", "test", "production"} and (
        settings.playback_manifest or settings.playback_anivexa_manifest
    ):
        return ManifestLibrary(settings)
    return None
