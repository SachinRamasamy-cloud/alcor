"""Keep readiness measurements in the API process, off the public response."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from time import perf_counter

from sqlalchemy import text

from app.infrastructure.database import Database
from app.infrastructure.limits import RateLimiter

_LOG = logging.getLogger("uvicorn.error.readiness")
# Allow cold pool checkout to finish, leaving 5s of the browser's 15s for transport.
POSTGRES_SECONDS = 10
# Redis already bounds socket connect and read to one second each. Bound retries too.
REDIS_SECONDS = 3


async def _measure(operation: Callable[[], Awaitable[None]], budget: float) -> tuple[str, float]:
    start = perf_counter()
    try:
        async with asyncio.timeout(budget):
            await operation()
        status = "ok"
    except TimeoutError:
        status = "timeout"
    except Exception:
        # Driver exceptions may contain connection details. Log only fixed labels.
        status = "error"
    return status, (perf_counter() - start) * 1000


async def check_dependencies(database: Database, limiter: RateLimiter) -> bool:
    async def postgres():
        async with database.engine.connect() as connection:
            await connection.execute(text("SELECT 1"))

    async def redis():
        if not await limiter.redis.ping():
            raise ConnectionError("Redis did not acknowledge PING")

    started = perf_counter()
    (pg, pg_ms), (cache, redis_ms) = await asyncio.gather(
        _measure(postgres, POSTGRES_SECONDS),
        _measure(redis, REDIS_SECONDS),
    )
    ready = pg == cache == "ok"
    _LOG.log(
        logging.INFO if ready else logging.WARNING,
        "readiness postgres=%s postgres_ms=%.2f redis=%s redis_ms=%.2f total_ms=%.2f",
        pg, pg_ms, cache, redis_ms, (perf_counter() - started) * 1000,
    )
    return ready
