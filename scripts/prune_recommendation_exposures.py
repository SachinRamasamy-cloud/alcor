"""Bounded retention maintenance. Dry-run by default; never uses runtime credentials.

Run from backend with PYTHONPATH=.; provision a separately authorized maintenance
role/job. Remote execution requires --allow-remote plus --execute explicitly.
This script does NOT schedule itself or run on application startup.
"""

import argparse
import asyncio
import os

from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

PRUNE_SQL = """
DELETE FROM personal.recommendation_exposures
WHERE (user_id,event_id) IN (
  SELECT user_id,event_id FROM personal.recommendation_exposures
  WHERE first_seen_at < now() - interval '90 days'
  ORDER BY first_seen_at,event_id LIMIT :batch FOR UPDATE SKIP LOCKED)
"""


def validate_target(url, allow_remote, batch, max_batches):
    parsed = make_url(url)
    if parsed.drivername != "postgresql+asyncpg":
        raise ValueError("Use the approved PostgreSQL asyncpg maintenance connection")
    if parsed.host not in {"127.0.0.1", "::1"} and not allow_remote:
        raise ValueError("Remote maintenance requires separately authorized --allow-remote")
    if not 1 <= batch <= 5000 or not 1 <= max_batches <= 100:
        raise ValueError("Batch limits are 1..5000 rows and 1..100 batches")


async def prune(url, *, execute=False, allow_remote=False, batch=1000, max_batches=10):
    validate_target(url, allow_remote, batch, max_batches)
    engine = create_async_engine(url, pool_size=1, max_overflow=0, hide_parameters=True)
    try:
        async with engine.connect() as connection:
            permitted = await connection.scalar(text(
                "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user"
            ))
            if not permitted:
                raise ValueError("Cross-account cleanup requires an authorized maintenance role; runtime RLS is not bypassed")
            count = await connection.scalar(text(
                "SELECT count(*) FROM personal.recommendation_exposures WHERE first_seen_at < now() - interval '90 days'"
            ))
        if not execute:
            return {"eligible": count, "deleted": 0, "dry_run": True}
        deleted = 0
        for _ in range(max_batches):
            async with engine.begin() as connection:
                result = await connection.execute(text(PRUNE_SQL), {"batch": batch})
                affected = result.rowcount
            deleted += affected
            if affected < batch:
                break
        return {"eligible": count, "deleted": deleted, "dry_run": False}
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--allow-remote", action="store_true")
    parser.add_argument("--batch", type=int, default=1000)
    parser.add_argument("--max-batches", type=int, default=10)
    args = parser.parse_args()
    url = os.environ.get("MAINTENANCE_DATABASE_URL")
    if not url:
        parser.error("MAINTENANCE_DATABASE_URL is required; no runtime fallback")
    print(asyncio.run(prune(url, **vars(args))))
