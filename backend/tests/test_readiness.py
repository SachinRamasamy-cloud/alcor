"""Readiness must probe both dependencies concurrently, without leaking details."""

import asyncio
import logging
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
async def probes(monkeypatch):
    app = create_app(Settings(_env_file=None, app_env="test"))
    database = MagicMock()
    query = database.engine.connect.return_value.__aenter__.return_value.execute
    ping = AsyncMock(return_value=True)
    monkeypatch.setattr(app.state, "database", database)
    monkeypatch.setattr(app.state.limiter.redis, "ping", ping)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client, query, ping


async def test_parallel_readiness_timings_are_internal(probes, caplog):
    client, query, ping = probes
    both = asyncio.Barrier(2)

    async def select(statement):
        assert str(statement) == "SELECT 1"
        await both.wait()

    query.side_effect = select

    async def healthy():
        await both.wait()
        return True

    ping.side_effect = healthy
    with caplog.at_level(logging.INFO):
        response = await asyncio.wait_for(client.get("/api/v1/ready"), 5)
    assert response.json() == {"status": "ready"}
    assert response.headers["Cache-Control"] == "no-store"
    assert "postgres_ms=" in caplog.text
    assert "redis_ms=" in caplog.text
    assert "total_ms=" in caplog.text


async def test_concurrent_probes_share_only_inflight_work(probes):
    client, query, ping = probes
    start = asyncio.Event()
    release = asyncio.Event()

    async def hold(_):
        start.set()
        await release.wait()

    query.side_effect = hold
    requests = [asyncio.create_task(client.get("/api/v1/ready")) for _ in range(5)]
    await asyncio.wait_for(start.wait(), 10)
    await asyncio.sleep(0)
    release.set()
    assert all(r.status_code == 200 for r in await asyncio.gather(*requests))
    query.assert_awaited_once()
    ping.assert_awaited_once()
    ping.return_value = False
    response = await client.get("/api/v1/ready")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "BACKEND_WAKING"
    assert ping.await_count == 2


@pytest.mark.parametrize("target", ["postgres", "redis"])
async def test_failure_stays_closed_and_diagnostics_hide_exception(probes, caplog, target):
    client, query, ping = probes
    probe = query if target == "postgres" else ping
    probe.side_effect = ConnectionError("secret-connection-details")
    response = await client.get("/api/v1/ready")
    assert response.status_code == 503
    assert response.json()["error"]["retryable"]
    assert f"{target}=error" in caplog.text
    assert "secret-connection-details" not in caplog.text + response.text
    probe.side_effect = None
    assert (await client.get("/api/v1/ready")).status_code == 200


@pytest.mark.parametrize("target", ["postgres", "redis"])
async def test_probe_deadline_cancels_stuck_check(probes, monkeypatch, target, caplog):
    client, query, ping = probes
    cancelled = asyncio.Event()

    async def stalled(*args):
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(f"app.infrastructure.readiness.{target.upper()}_SECONDS", 0.05)
    (query if target == "postgres" else ping).side_effect = stalled
    result = await asyncio.wait_for(client.get("/api/v1/ready"), 5)
    assert result.status_code == 503
    assert cancelled.is_set()
    assert f"{target}=timeout" in caplog.text
