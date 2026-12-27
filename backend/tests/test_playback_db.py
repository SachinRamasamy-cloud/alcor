"""Only run against a disposable, migrated database as alcor_runtime."""

import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.core.errors import AppError
from app.infrastructure.database import Database
from app.modules.playback.provider import LocalProvider
from app.modules.playback.routes import Position, clear, history, recent, save


@pytest.mark.integration
async def test_private_checkpoints(tmp_path):
    url = os.getenv("PLAYBACK_TEST_DATABASE_URL")
    if not url:
        pytest.skip("No disposable playback database")
    db = Database(url)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(database=db)))
    owner, other, mid = uuid4(), uuid4(), uuid4()
    path = tmp_path / "library.json"
    path.write_text(
        '[{"reference":"'
        + str(mid)
        + '","key":"5","label":"5","released_at":"2020-01-01T00:00:00Z","sources":[{"file":"test.mp4"}]}]'
    )
    (tmp_path / "test.mp4").write_bytes(b"test")
    library = LocalProvider(path)
    body = Position(
        reference=str(mid),
        episode_key="5",
        position_seconds=492,
        duration_seconds=1440,
        audio_language="ja",
        version=0,
    )
    try:
        async with db.transaction(owner) as session:
            assert await session.scalar(text("SELECT current_user")) == "alcor_runtime"
            await session.execute(
                text(
                    """INSERT INTO catalogue.media VALUES (:id,'anime',:ref,'{"title":"Test"}')"""
                ),
                {"id": mid, "ref": str(mid)},
            )
        assert await save(request, owner, mid, body, library) == {"version": 1}
        with pytest.raises(AppError, match="Reload"):
            await save(request, owner, mid, body, library)
        body.version = 1
        assert await save(request, owner, mid, body, library) == {"version": 2}
        assert await recent(request, other) == []
        async with db.transaction(other) as session:
            assert not await session.scalar(
                text("SELECT count(*) FROM personal.playback_progress WHERE media_id=:id"),
                {"id": mid},
            )
        await clear(request, other, mid)
        assert (await history(request, owner, mid))[0].position_seconds == 492
        await clear(request, owner, mid)
        assert await recent(request, owner) == []
    finally:
        await db.close()
