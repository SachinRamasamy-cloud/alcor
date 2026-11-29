"""Bounded reviewed import. No network fetches or automatic provider scraping.

Run from backend with a separately configured maintenance URL and explicit
approval. Never use the normal runtime role or a production URL in tests.
"""
import argparse
import asyncio
import os
from pathlib import Path

from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.modules.intelligence.ingestion import FeatureImport, ingest, revoke_permission


async def main(args):
    settings = get_settings()
    url = os.environ.get('ADAPTIVE_MAINTENANCE_DATABASE_URL')
    if not settings.adaptive_feature_ingest_enabled or not args.confirm_authorized or not url:
        raise SystemExit('Explicit authorization, ingestion gate and maintenance credentials are required.')
    document = None
    if args.input:
        path = Path(args.input)
        if path.stat().st_size > 1_000_000:
            raise SystemExit('Input is larger than the bounded import contract.')
        document = FeatureImport.model_validate_json(path.read_text(encoding='utf-8'))
    engine = create_async_engine(url, pool_size=1, max_overflow=0, hide_parameters=True)
    try:
        async with engine.begin() as connection:
            result = await ingest(connection, document, allow_fixtures=settings.app_env in {'test','development'}) if document else await revoke_permission(connection, args.revoke)
        print(f'adaptive_features changed={result}')
    finally:
        await engine.dispose()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--input')
    group.add_argument('--revoke')
    parser.add_argument('--confirm-authorized', action='store_true')
    asyncio.run(main(parser.parse_args()))
