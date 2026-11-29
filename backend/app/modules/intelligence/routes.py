from typing import Annotated
from fastapi import APIRouter, Depends, Request, Response

from app.core.auth import current_user
from .schemas import AdaptiveControlWrite, AdaptivePage, AdaptiveRankRequest, AdaptiveRebuild, AdaptiveStatus, MediaType
from uuid import UUID

router = APIRouter(prefix='/api/v1/me/adaptive', tags=['adaptive-intelligence'])
User = Annotated[UUID, Depends(current_user)]


@router.post('/rank', response_model=AdaptivePage)
async def rank(request: Request, response: Response, user: User, body: AdaptiveRankRequest):
    from .service import adaptive_rank
    response.headers['Cache-Control'] = 'private, no-store'
    return await adaptive_rank(request.app.state.database, user, body, request.app.state.settings)


@router.get('/{media_type}', response_model=AdaptiveStatus)
async def status(request: Request, response: Response, user: User, media_type: MediaType):
    from .controls import read_status
    response.headers['Cache-Control'] = 'private, no-store'
    return await read_status(request.app.state.database, user, media_type, request.app.state.settings)


@router.put('/{media_type}', response_model=AdaptiveStatus)
async def control(request: Request, response: Response, user: User, media_type: MediaType, body: AdaptiveControlWrite):
    from .controls import change_control
    response.headers['Cache-Control'] = 'private, no-store'
    return await change_control(request.app.state.database, user, media_type, body, request.app.state.settings)


@router.post('/{media_type}/rebuild', response_model=AdaptiveStatus)
async def rebuild(request: Request, response: Response, user: User, media_type: MediaType, body: AdaptiveRebuild):
    from .controls import change_control
    response.headers['Cache-Control'] = 'private, no-store'
    return await change_control(request.app.state.database, user, media_type, body, request.app.state.settings, rebuild=True)
