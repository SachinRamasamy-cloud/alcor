# AC-28E | Local native playback

Work order and ADR, 2026-12-28, ac28/integration at 59194da, L4. Owner explicitly requests all installed providers and domains for local playback. PB-02 and AC-28D defaults remain intact. No dependency, science, production, progress or public API changes. Baseline had no Anivexa setting and a stale launcher on 4000.

Use scripts/anivexa-all.json with the installed worker on loopback 4001. Replace the proposed per-directory opt-in for this mode with the native provider registry, shared AniList and AniZip metadata and simultaneous provider queries. Return available results after the existing 12-second wait, keeping only the latest inventory in memory for the worker's 300-second freshness window. Collapse to episode fields to fit the existing size limit. Resolve only selected released episodes, checking identity, unique keys and mode. Keep local priority. Use und when audio language is unknown.

Video.js receives HTTPS MP4, WebM and HLS including signed links. Discard header hints and reject explicit keys, DRM and embeds. No backend media proxy. Browser connections expose the viewer address to providers. Redirects, DNS and HLS child resources are controlled by upstreams. Domain syntax checks cannot guarantee public destinations. No rights, universal availability, subtitle or required-header compatibility claim. Remove PLAYBACK_ANIVEXA_MANIFEST and restart to disable.

## Verification record

Windows, Node 24, backend Python 3.12. Node --check scripts/anivexa-local.mjs and node --test scripts/anivexa-discovery.test.mjs passed (3). Backend .venv/Scripts/python.exe -m pytest -q tests/test_anivexa.py tests/test_playback.py passed (27). Ruff check app/modules/playback tests/test_anivexa.py passed. TestClient plus live localhost GET inventory and POST resolve probes. Final live inventory counts and episode 1 source counts were 12/8 for 205896, 37/7 for 1535, 220/5 for 20, 25/10 for 16498 and 1180/7 for 21. Counts vary by availability. Chromium on 5173 opened 205896 episode 1, advanced to 3.94s and sought to 30s then advanced to 34.25s. Other streams not validated. Independent security review, CI and release pending.

## AC-28F | Development startup

L4 extension requested by owner. Development FastAPI lifespan manages Node only with explicit checkout and native manifest. Reuse healthy manual service, stop only owned child, omit backend secrets from environment. Remove checkout setting for manual mode. No new dependency. Startup and reuse tests passed with .venv/Scripts/python.exe -m pytest -q tests/test_resolver.py tests/test_anivexa.py tests/test_playback.py (30 with existing Starlette warning). Ruff check app/modules/playback app/main.py app/core/config.py tests/test_anivexa.py tests/test_resolver.py passed. Two local Uvicorn starts returned native health on 4001. Independent review and release pending.

## AC-28G | Playback loading state

L2. Owner reported external CTA on 205896 while discovery was pending. Show disabled Play with the existing availability message until metadata and inventory arrive. Keep eligibility checks. No new API or dependency. Frontend node_modules/.bin/playwright.cmd test -c playback.config.ts availability.spec.ts variants.spec.ts watch.spec.ts controls.spec.ts --workers=1 passed 13 including delayed inventory, empty results and 503 recovery. Existing uncommitted provider UI was present and excluded from commits. Human review and release pending.
