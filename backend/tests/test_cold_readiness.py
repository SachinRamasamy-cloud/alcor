import asyncio
from unittest.mock import AsyncMock, MagicMock

import httpx

from app.core.config import Settings
from app.main import create_app


async def test_cold_readiness_within_client_budget_still_checks_redis(monkeypatch):
    app = create_app(Settings(_env_file=None, app_env="test"))
    database = MagicMock()
    monkeypatch.setattr(app.state, "database", database)
    connection = database.engine.connect.return_value.__aenter__.return_value

    async def cold_query(statement):
        assert str(statement) == "SELECT 1"
        await asyncio.sleep(5.52)

    connection.execute.side_effect = cold_query
    redis = MagicMock()

    redis.ping = AsyncMock(return_value=True)
    monkeypatch.setattr(app.state.limiter, "redis", redis)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as c:
        assert (await c.get("/api/v1/ready")).status_code == 200
        redis.ping.assert_awaited_once()
        connection.execute.side_effect = TimeoutError()
        result = await c.get("/api/v1/ready")
        assert result.status_code == 503
        assert result.json()["error"]["code"] == "BACKEND_WAKING"
        connection.execute.side_effect = None
        redis.ping.side_effect = ConnectionError()
        assert (await c.get("/api/v1/ready")).status_code == 503
