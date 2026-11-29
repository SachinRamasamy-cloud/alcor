"""Run from backend: uv run python ../scripts/adaptive_worker.py [--once]."""
import argparse
import asyncio
import os
import signal

# Set BLAS limits before importing the numerical module. Deployment should set
# these explicitly for its worker/container resource limits.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
os.environ.setdefault('OMP_NUM_THREADS', '1')

from app.core.config import get_settings
from app.infrastructure.database import Database
from app.modules.intelligence.worker import run_once, validate_worker_role


async def main(once=False):
    settings = get_settings()
    if not settings.adaptive_learning_enabled or settings.adaptive_worker_database_url is None:
        raise SystemExit('Enable adaptive learning and configure separate worker credentials.')
    database = Database(settings.adaptive_worker_database_url.get_secret_value())
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(signum, stop.set)
        except NotImplementedError:
            pass  # Windows console interruption still exits via finally.
    try:
        await validate_worker_role(database)
        while not stop.is_set():
            outcome = await run_once(database)
            print(f'adaptive_worker outcome={outcome}', flush=True)
            if once:
                return
            try:
                await asyncio.wait_for(stop.wait(), timeout=1. if outcome == 'idle' else .05)
            except TimeoutError:
                pass
    finally:
        await database.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--once', action='store_true')
    asyncio.run(main(parser.parse_args().once))
