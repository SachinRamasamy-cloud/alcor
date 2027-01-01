from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request
from pydantic import BaseModel, Field

from app.core.auth import current_user
from app.core.errors import AppError
from app.integrations.metadata.schemas import (
    CataloguePage,
    CatalogueQuery,
    EpisodePage,
    HomeResponse,
    Media,
)
from app.modules.catalogue.identity import resolve_media
from app.modules.catalogue.service import select_page

router = APIRouter(prefix="/api/v1", tags=["catalogue"])


class SourceReference(BaseModel):
    anilist_id: int = Field(ge=1, le=2147483647)


@router.post("/me/media/resolve", response_model=Media)
async def resolve(
    request: Request, user: Annotated[UUID, Depends(current_user)], body: SourceReference
):
    settings = request.app.state.settings
    if settings.app_env in {"production", "staging"} and not settings.anilist_use_approved:
        raise AppError(503, "PROVIDER_NOT_CONFIGURED", "Provider clearance is required.")
    retry = await request.app.state.limiter.check("anilist:resolve", 24, 1)
    if retry:
        raise AppError(429, "RATE_LIMITED", "Try again later.", retryable=True, retry_after=retry)
    return await resolve_media(request.app.state.database, user, body.anilist_id)


@router.get("/home", response_model=HomeResponse)
async def home(request: Request):
    items = await request.app.state.provider.catalogue()
    anime = select_page(items, CatalogueQuery(limit=12), "anime").data
    manga = select_page(items, CatalogueQuery(limit=6), "manga").data
    return HomeResponse(
        featured=next(
            (m for m in items if m.media_type == "anime" and m.image_url and m.synopsis), None
        ),
        anime=anime,
        manga=manga,
        genres=sorted({g for m in items for g in m.genres}),
        is_fixture=request.app.state.settings.metadata_provider == "fixture",
    )


@router.get("/search", response_model=CataloguePage)
async def search(request: Request, query: Annotated[CatalogueQuery, Query()]):
    return select_page(await request.app.state.provider.catalogue(), query)


@router.get("/anime", response_model=CataloguePage)
async def anime(request: Request, query: Annotated[CatalogueQuery, Query()]):
    return select_page(await request.app.state.provider.catalogue(), query, "anime")


@router.get("/manga", response_model=CataloguePage)
async def manga(request: Request, query: Annotated[CatalogueQuery, Query()]):
    return select_page(await request.app.state.provider.catalogue(), query, "manga")


@router.get("/genres", response_model=list[str])
async def genres(request: Request):
    return sorted({g for m in await request.app.state.provider.catalogue() for g in m.genres})


@router.get("/anime/{media_id}", response_model=Media)
async def anime_details(request: Request, media_id: UUID):
    return await get_media(request, media_id, "anime")


@router.get("/manga/{media_id}", response_model=Media)
async def manga_details(request: Request, media_id: UUID):
    return await get_media(request, media_id, "manga")


async def get_media(
    request: Request, media_id: UUID, media_type: Literal["anime", "manga"] | None = None
):
    item = next(
        (
            m
            for m in await request.app.state.provider.catalogue()
            if m.id == media_id and (not media_type or m.media_type == media_type)
        ),
        None,
    )
    if not item:
        raise AppError(404, "NOT_FOUND", "This title is not available.")
    return item


@router.get("/anime/{media_id}/episodes", response_model=EpisodePage)
async def episodes(request: Request, media_id: UUID):
    await get_media(request, media_id, "anime")
    return await request.app.state.provider.episodes(media_id)


# Optional cache transport. The normal browser catalogue remains independent.
@router.get("/public/home-batch", include_in_schema=False)
async def shared_home(request: Request, background: BackgroundTasks, expanded: bool = False):
    import httpx
    from redis.exceptions import RedisError

    from app.modules.catalogue.public_home import public_home

    if not request.app.state.settings.anilist_use_approved:
        raise AppError(503, "PROVIDER_NOT_CONFIGURED", "Provider clearance is required.")
    try:
        return await public_home(request.app.state.limiter.redis, expanded, background)
    except (RedisError, httpx.HTTPError, ValueError, TimeoutError) as exc:
        raise AppError(503, "UPSTREAM_UNAVAILABLE", "Shared catalogue unavailable.") from exc
