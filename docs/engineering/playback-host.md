# PB-02 | Local Anivexa integration

Work order and decision, 27 December 2026, base 8759cbc. L4 for the new media trust boundary and authenticated progress. The owner requested local Anivexa download, integration and visible playback. No publication, protected content bypass, live migration or tracking changes. Independent security review and release remain pending.

Use the existing FastAPI contracts, development/test loopback guard, exact episode keys, optional file library and Video.js. Keep playback opt-in. Run the pinned Anivexa worker outside the checkout using a loopback-only launcher. Allow only operator-configured title, episode, mode and provider mappings. A Commons extension uses Anivexa identity lookup and public-domain media for the first live test. No catalogue-wide access. Private history remains account-scoped. Never forward accounts, headers or arbitrary paths to a resolver. Approved direct HTTPS file paths only. Keep existing local HLS restrictions.

Acceptance requires exact inventory and watch identity, rejection of future and ambiguous mappings, blocked unapproved destinations, outage isolation, no external lookup on progress writes, existing playback regressions, real browser decoding and seeking. No production or staging access. Roll back by disabling the local settings, restarting the app and stopping the launcher.

## Reproduce the opt-in Commons integration test

The sample is test data only. For normal local playback use [local file discovery](ac28-continuation.md) with PLAYBACK_ANIVEXA_MANIFEST unset. For the opt-in test only, from the repository root in PowerShell, use a separate terminal for the resolver. Node 24.18 was used. The third-party source stays outside this repository.

```powershell
$repo = "$env:LOCALAPPDATA/ALCOR/Anivexa-API"
git clone https://github.com/walterwhite-69/Anivexa-API.git $repo
git -C $repo checkout --detach 49c8fa3213a0752a4c64122a83ddb4b9794fa33b
npm.cmd --prefix $repo ci --ignore-scripts
node scripts/anivexa-local.mjs $repo backend/tests/fixtures/commons.json
```

For an existing checkout run just the last command after setting $repo. Use the absolute path to backend/tests/fixtures/commons.json for PLAYBACK_ANIVEXA_MANIFEST in backend/.env. Use VITE_PLAYBACK_ENABLED=true in frontend/.env.local with the existing same-origin API proxy. Set PLAYBACK_HISTORY_ENABLED=false and VITE_PLAYBACK_HISTORY_ENABLED=false until the intended database is verified. Restart FastAPI on 127.0.0.1 port 8000 and Vite on 5173. Open [The Dull Sword](http://127.0.0.1:5173/anime/anilist-6654/watch?episode=1). No change to local file manifest syntax. Stop the resolver with Ctrl+C.

The [public-domain film](https://commons.wikimedia.org/wiki/File:Kouichi_Jun%27ichi_-_Namakura_Gatana_(1917)_-_4-minute_restored_version.webm) is AniList 6654, AniZip key 1, AniDB episode 102737. It is a single silent Japanese short. The Commons extension uses Anivexa getMedia, confirms release, probes the two Wikimedia renditions and sends the browser to Wikimedia directly. Wikimedia receives the viewer's network request. Mode sub selects the original version, zxx indicates silent audio. No subtitles are supplied for this film.

Keep any additional manifest outside the checkout. Each approved provider/mode row specifies exact file URLs, language, quality and matching episode identity. Optional subtitles are an array of HTTPS WebVTT URLs and language codes shared by all variants. Native requests go to the Anivexa worker for the filtered episode and watch routes. Only exact positive integer episode keys, matching metadata and registered direct MP4/WebM paths are supported remotely. No unfiltered discovery, signed query strings, header rewriting, remote playlists, proxy or decryption. Existing local HLS is unchanged. The health route reports loaded configuration. Test inventory and resolution separately to check provider availability.

## Acceptance evidence

Windows, Python 3.12. The initial backend playback baseline passed 10 and skipped the disposable database test. The intermediate full backend run with a disposable PostgreSQL 17 instance migrated to head passed 199, skipped 51, including a passing account isolation test. That instance was removed. Final checks from backend used the existing virtual environment.

- `python -m pytest -q tests/test_anivexa.py tests/test_playback.py` passed 22, including disabled private history and remote track validation. `ruff check app/modules/playback tests/test_anivexa.py` passed. Compared app.openapi() with contracts/openapi.json, equal.
- `node --check scripts/anivexa-local.mjs` passed. Unfiltered and browser-origin resolver probes returned 404. Live FastAPI inventory and resolve passed. npm ci reported no dependency vulnerabilities.
- From frontend, `npm run test -- src/features/playback` passed 2. Changed-file ESLint and `npx vite build --outDir ../.local/playback-verify-final` passed. `npm run typecheck` retains 15 unrelated diagnostics.
- With the local stack running, `$env:ALCOR_LIVE_PLAYBACK='1'` then `npx playwright test -c playback.config.ts --workers=1` passed all 4. Chromium decoded 258.8 seconds of available duration, played past one second, sought past 81 seconds and continued across 480p to 240p. The other three cases exercise generated fixtures on 8017/5187, including simulated account resume. The live test is opt-in.

Only this Commons film was verified. Native provider playback, a series episode, 500-title coverage, live authenticated resume, physical mobile, broader browser coverage, independent review and release remain unverified. The owner selected Supabase for playback history. Its dashboard showed 007_source_identity. Neither the existing development database nor Supabase was migrated for PB-02.

## AC-28 | Remove the bundled playback catalogue

Work order, 28 December 2026. L2 configuration and fixture relocation, no expansion of the L4 provider boundary. Owner requests removal of the Commons preset. Preserve all assertions, the optional operator adapter, API, history and identity rules. Move the sample into tests, retire the sample launcher process and use existing local discovery in a new empty private media directory. Verify the playback suites, lint, diff, local health, empty inventories and absence of stale resolution. Baseline 25 passed. Roll back by reverting this focused commit and restoring the prior local configuration and launcher. No new provider approval, migration or release.

Acceptance evidence. From backend, .venv/Scripts/python.exe -m pytest -q tests/test_anivexa.py tests/test_playback.py passed 25 before and after with one Starlette deprecation warning. .venv/Scripts/ruff.exe check tests/test_anivexa.py passed. Local-only backend/.env now uses a fresh empty discovery directory under %LOCALAPPDATA%/ALCOR/Media. The sample resolver was stopped. GET /api/v1/playback/health and GET /api/v1/playback/media/{reference}/episodes returned 200 with empty inventories for anilist-6654 and anilist-1535. POST /api/v1/playback/resolve for anilist-6654 episode 1 returned 404 SOURCE_NOT_FOUND as expected. No browser, remote provider or release validation. Human review pending.
