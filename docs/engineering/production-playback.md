# Production playback | 2026-12-28

G0–G1, L4, ac28/integration at 68a6e45, origin/main d13e65c. Owner requests default playback on Instabox and Pages without playback flags. Reproduced 404 versus 12 local rows for anilist-211778. Preserve existing identity, exact episode mapping, account and progress contracts. No science, DB, API shape or dependency changes.

Decision proposed under AC-28 and PB-02. Enable the client by default. Use only the bundled native manifest and an installed Anivexa checkout in production. Keep Node loopback-only, prevent local file serving, reuse Redis limits for external calls, keep HTTPS browser delivery without server media proxy. External hosts see viewer IPs and control HLS resources. Connector availability does not establish content rights. No development mode on Instabox.

Acceptance requires production settings tests, file isolation, error and fallback tests, browser checks, build, live inventory, resolution and browser playback. Stop deployment on missing approval or unsafe configuration. Back up affected API code, restore and restart on regression. Roll back Pages via prior deployment or revert. Review and release pending.

## Deployment evidence

Owner explicitly approved production deployment with safeguards in this session. Production fixes paths to scripts/anivexa-all.json and Anivexa-API at repository root. Install the checkout there and run npm ci --omit=dev --ignore-scripts. No playback environment variable required. Client opt-out remains VITE_PLAYBACK_ENABLED=false. Redis quotas use request peer (shared if reverse proxied) and existing read/write budgets. Keep API, identity, Redis and database settings.

Windows checks passed. From backend, .venv/Scripts/python.exe -m pytest tests/test_playback.py tests/test_anivexa.py tests/test_collection_playback.py tests/test_foundation.py -q -rs (34 passed, Windows symlink and opt-in services skipped), Ruff check on config, playback and test_anivexa. node --test scripts/anivexa-discovery.test.mjs (3 passed). From frontend, npm.cmd run test -- src/features/playback (6 passed), npm.cmd run build (watch size warning), ESLint on changed files, npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list (20 passed, 2 skipped), availability.spec.ts rerun with blank flag (3 passed). git diff --check passed.

Compared deployed base hashes. Installed Node checkout 2.3.0 with locked dependencies on Instabox. Backed up four API modules in ~/pb68-before.tar.gz, copied updated modules and resolver scripts, sudo systemctl restart alcor-api. Restore archive under ~/alcor and restart to revert. Live Python urllib with Pages origin returned ready and playback health 200, guest history 401, 12 episodes and 9 episode-one sources including MP4 and HLS for 211778. Pages browser verification and independent review pending.
