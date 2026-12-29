"""One route registry shared by the runtime and offline OpenAPI export.

This module does not create an ASGI application at import time. The deployable
application remains app.main:app, with its authentication and rate-limit middleware.
"""

import asyncio

from fastapi import FastAPI, Request
from sqlalchemy import text

from app.core.errors import AppError
from app.modules.catalogue.routes import router as catalogue_router
from app.modules.collections.routes import router as collections_router
from app.modules.discovery.routes import router as discovery_router
from app.modules.intelligence.routes import router as intelligence_router
from app.modules.library.routes import router as library_router
from app.modules.playback.routes import router as playback_router
from app.modules.preferences.routes import router as preferences_router
from app.modules.reporting.routes import router as reporting_router
from app.modules.tracking.routes import router as tracking_router


def create_api(*, lifespan=None):
    api = FastAPI(title="ALCOR API", version="0.1.0", docs_url="/api/docs", lifespan=lifespan)
    api.include_router(catalogue_router)
    api.include_router(playback_router)
    api.include_router(library_router)
    api.include_router(tracking_router)
    api.include_router(collections_router)
    api.include_router(reporting_router)
    api.include_router(preferences_router)
    api.include_router(discovery_router)
    api.include_router(intelligence_router)

    @api.get("/api/v1/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "version": "0.1.0"}

    @api.get("/api/v1/ready", tags=["system"])
    async def ready(request: Request) -> dict[str, str]:
        async def dependencies():
            async with request.app.state.database.engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
            await request.app.state.limiter.redis.ping()

        try:
            # Cold TLS + SELECT 1 on Instabox takes about 5.5s. Leave two
            # seconds of the browser's eight-second budget for transport.
            await asyncio.wait_for(dependencies(), timeout=6)
        except Exception as exc:
            raise AppError(503, "BACKEND_WAKING", "Personal services are not ready.", retryable=True) from exc
        return {"status": "ready"}

    return api
