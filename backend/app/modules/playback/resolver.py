"""Optional local Node companion for native playback."""

import asyncio
import json
import logging
import os
import subprocess
from contextlib import asynccontextmanager
from pathlib import Path

import httpx

log = logging.getLogger(__name__)
SCRIPT = Path(__file__).resolve().parents[4] / "scripts/anivexa-local.mjs"


async def ready(client):
    try:
        response = await client.get("http://127.0.0.1:4001/health")
        return response.status_code == 200 and response.json() == {"native": True}
    except (httpx.HTTPError, ValueError):
        return False


@asynccontextmanager
async def local_resolver(settings):
    checkout = settings.playback_anivexa_checkout
    manifest = settings.playback_anivexa_manifest
    if settings.app_env not in {"development", "production"} or not checkout or not manifest:
        yield
        return
    child = None
    try:
        try:
            config = json.loads(await asyncio.to_thread(Path(manifest).read_bytes))
            if config == {"providers": "all"}:
                async with httpx.AsyncClient(trust_env=False, timeout=0.5) as client:
                    if not await ready(client):
                        keep = {"PATH", "SYSTEMROOT", "HOME", "USERPROFILE", "TEMP", "TMP"}
                        child = await asyncio.to_thread(
                            subprocess.Popen,
                            ["node", str(SCRIPT), checkout, manifest],
                            env={k: v for k, v in os.environ.items() if k.upper() in keep},
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                        )
                        async with asyncio.timeout(5):
                            while not await ready(client):
                                if child.poll() is not None:
                                    raise OSError("Node exited")
                                await asyncio.sleep(0.1)
        except (OSError, ValueError) as exc:
            log.warning("Anivexa startup failed. Check Node, checkout and manifest (%s)", exc)
        yield
    finally:
        if child is not None and child.poll() is None:
            child.terminate()
            try:
                await asyncio.to_thread(child.wait, timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                await asyncio.to_thread(child.wait)
