import re
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, FiniteFloat
from sqlalchemy import text

from app.core.auth import current_user
from app.core.errors import AppError
from app.infrastructure.rate_policy import private_rate_policy
from app.modules.playback.anikoto import listed
from app.modules.playback.megaplay import Embedded, MegaPlay
from app.modules.playback.provider import Listing, LocalProvider, Streams


def provider(request: Request):
    cfg = request.app.state.settings
    if not (
        cfg.playback_provider == "megaplay"
        or cfg.playback_manifest
        or cfg.playback_anivexa_manifest
    ) or cfg.app_env not in {
        "development",
        "test",
        "production",
    }:
        raise AppError(404, "PLAYBACK_DISABLED", "Playback is disabled.")
    if cfg.app_env == "development" and (
        request.url.hostname not in {"localhost", "127.0.0.1", "::1"}
        or request.client is None
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.headers.get("sec-fetch-site") == "cross-site"
    ):
        raise AppError(403, "FORBIDDEN", "Local playback only.")
    if request.app.state.playback is None:
        raise AppError(503, "PROVIDER_UNAVAILABLE", "Check the media library.")
    return request.app.state.playback.current()


router = APIRouter(prefix="/api/v1", tags=["playback"], dependencies=[Depends(provider)])
Library = Annotated[LocalProvider | MegaPlay, Depends(provider)]


def history_user(request: Request, user: Annotated[UUID, Depends(current_user)]) -> UUID:
    if not request.app.state.settings.playback_history_enabled:
        raise AppError(503, "HISTORY_UNAVAILABLE", "Playback history is unavailable.")
    return user


User = Annotated[UUID, Depends(history_user)]


class Selection(BaseModel):
    reference: str = Field(min_length=1, max_length=80)
    episode_key: str = Field(min_length=1, max_length=128)


class Position(Selection):
    position_seconds: FiniteFloat = Field(ge=0)
    duration_seconds: FiniteFloat = Field(gt=0)
    audio_language: str = Field(max_length=32)
    subtitle_language: str | None = Field(default=None, max_length=32)
    version: int = Field(ge=0)


class Saved(Position):
    media_id: UUID
    title: str


@router.get("/playback/health")
def health():
    return {"status": "ok"}


async def limit_discovery(request: Request):
    if request.app.state.settings.app_env != "production":
        return
    scope, budget = private_rate_policy(request.method, request.url.path)
    peer = request.client.host if request.client else "unknown"
    if await request.app.state.limiter.check(f"playback:{peer}:{scope}", budget):
        raise AppError(429, "RATE_LIMITED", "Try again later.", retryable=True)


@router.get("/playback/availability", dependencies=[Depends(limit_discovery)])
def availability(library: Library, response: Response) -> list[int]:
    response.headers["Cache-Control"] = "public, max-age=300"
    return listed() if isinstance(library, MegaPlay) else []


@router.get("/playback/media/{reference}/episodes", dependencies=[Depends(limit_discovery)])
def inventory(
    reference: str, library: Library, request: Request, response: Response
) -> list[Listing]:
    if getattr(library, "rules", None) != "all":
        return library.inventory(reference)
    rows, pending = library.inventory_status(
        reference, complete=request.query_params.get("complete") == "true"
    )
    response.headers["Cache-Control"] = "no-store"
    if pending:
        response.headers["X-Alcor-Pending"] = "1"
    return rows


@router.get(
    "/playback/mapping/{aid}", dependencies=[Depends(limit_discovery)], include_in_schema=False
)
async def mapping(aid: str, library: Library):
    """Share validated mapping data with the browser catalogue."""
    if isinstance(library, MegaPlay):
        return await run_in_threadpool(library.mapping, aid)
    if getattr(library, "rules", None) != "all" or not re.fullmatch(r"[1-9][0-9]{0,9}", aid):
        raise AppError(404, "NOT_FOUND", "Mapping unavailable.")
    try:
        async with httpx.AsyncClient(trust_env=False, timeout=7) as client:
            result = await client.get(f"http://127.0.0.1:4001/mapping/{aid}")
            if result.status_code == 404:
                return Response(status_code=204)
            result.raise_for_status()
            if len(result.content) > 4_000_000:
                raise ValueError("Mapping too large")
            return Response(
                result.content, media_type="application/json", headers={"Cache-Control": "no-store"}
            )
    except (httpx.HTTPError, ValueError) as exc:
        raise AppError(503, "PROVIDER_UNAVAILABLE", "Mapping unavailable.") from exc


@router.post("/playback/resolve", dependencies=[Depends(limit_discovery)])
def resolve(
    body: Selection, request: Request, library: Library, response: Response
) -> Streams | Embedded:
    response.headers["Cache-Control"] = "no-store"
    origin = request.headers.get("origin")
    if (
        origin in request.app.state.settings.allowed_origins
        and getattr(library, "rules", None) == "all"
    ):
        return library.resolve(
            body.reference,
            body.episode_key,
            origin=origin,
            complete=request.query_params.get("complete") == "true",
        )
    return library.resolve(body.reference, body.episode_key)


@router.get("/playback/files/{token}")
def media(token: str, library: Library):
    path = library.asset(token)
    if path.suffix == ".m3u8":
        if token not in library.playlists:
            raise AppError(404, "SOURCE_NOT_FOUND", "Reload the library.")
        return Response(
            library.playlists[token],
            media_type="application/vnd.apple.mpegurl",
            headers={
                "Cache-Control": "private, no-store",
                "Cross-Origin-Resource-Policy": "same-origin",
            },
        )
    return FileResponse(
        path,
        media_type={
            ".ts": "video/mp2t",
            ".vtt": "text/vtt",
            ".mp4": "video/mp4",
            ".webm": "video/webm",
        }[path.suffix],
        headers={
            "Cache-Control": "private, no-store",
            "Cross-Origin-Resource-Policy": "same-origin",
        },
    )


async def positions(request, user, media_id):
    async with request.app.state.database.transaction(user) as db:
        rows = await db.execute(
            text(
                """SELECT p.*,m.payload->>'title' AS title
          FROM personal.playback_progress p JOIN catalogue.media m ON m.id=p.media_id
          WHERE user_id=:user AND (CAST(:id AS uuid) IS NULL OR media_id=:id)
          ORDER BY updated_at DESC"""
                + (" LIMIT 100" if media_id is None else "")
            ),
            {"user": user, "id": media_id},
        )
        return [Saved.model_validate(row) for row in rows.mappings()]


@router.get("/me/playback")
async def recent(request: Request, user: User) -> list[Saved]:
    return await positions(request, user, None)


@router.get("/me/playback/{media_id}")
async def history(request: Request, user: User, media_id: UUID) -> list[Saved]:
    return await positions(request, user, media_id)


@router.put("/me/playback/{media_id}")
async def save(
    request: Request, user: User, media_id: UUID, body: Position, library: Library
) -> dict[str, int]:
    audio, subtitles = await run_in_threadpool(library.languages, body.reference, body.episode_key)
    if (
        body.position_seconds > body.duration_seconds
        or body.audio_language not in audio
        or body.subtitle_language
        and body.subtitle_language not in subtitles
    ):
        raise AppError(422, "INVALID_REQUEST", "Invalid playback position or language.")
    args = dict(**body.model_dump(), owner=user, id=media_id)
    async with request.app.state.database.transaction(user) as db:
        if not await db.scalar(
            text("""SELECT 1 FROM catalogue.media m WHERE id=:id AND media_type='anime'
          AND (CAST(m.id AS text)=:reference OR EXISTS (SELECT 1 FROM catalogue.source_ids s
          WHERE s.media_id=m.id AND s.media_type='anime' AND s.namespace||'-'||s.external_id=:reference))"""),
            args,
        ):
            raise AppError(409, "IDENTITY_CONFLICT", "Check the media reference.")
        if body.version == 0:
            stmt = """INSERT INTO personal.playback_progress
              (user_id,media_id,reference,episode_key,position_seconds,duration_seconds,audio_language,subtitle_language)
              VALUES (:owner,:id,:reference,:episode_key,:position_seconds,:duration_seconds,:audio_language,:subtitle_language)
              ON CONFLICT DO NOTHING RETURNING version"""
        else:
            stmt = """UPDATE personal.playback_progress SET position_seconds=:position_seconds,
              duration_seconds=:duration_seconds,audio_language=:audio_language,subtitle_language=:subtitle_language,
              updated_at=now(),version=version+1 WHERE user_id=:owner AND media_id=:id AND
              episode_key=:episode_key AND reference=:reference AND version=:version RETURNING version"""
        version = await db.scalar(text(stmt), args)
        if not version:
            raise AppError(409, "CONFLICT", "Reload the latest position.")
        return {"version": version}


@router.delete("/me/playback/{media_id}", status_code=204)
async def clear(request: Request, user: User, media_id: UUID):
    async with request.app.state.database.transaction(user) as db:
        await db.execute(
            text("DELETE FROM personal.playback_progress WHERE user_id=:owner AND media_id=:id"),
            {"owner": user, "id": media_id},
        )
