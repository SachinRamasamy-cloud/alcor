# Playback v1.2 | PB-01
Work order and architecture decision, 27 December 2026. L4 due to personal history and media access. Owner authorized implementation and local tests on main. This optional local extension is outside Foundation v1. Public hosting, live migrations, content rights, independent review and release remain pending.

Use FastAPI's shared router, Video.js 8 and a replaceable local provider for operator-authorized, non-sensitive files on loopback. No external resolver, provider credentials, arbitrary URL fetching or client-supplied paths. Leave disabled by default. Keep the existing theme and manual tracking rules. No recommendation changes.

Acceptance requires real browser playback, seeking, exact key mapping, missing metadata fallback, rejection of future or ambiguous episodes, account isolation, optimistic resume writes and no change to tracking. Inspect generated contracts, run regression checks and document exceptions. Roll back by disabling playback and retaining the additive table. Never point test migrations at live storage.

## Run locally

Use the existing backend and frontend setup from development.md. Install the updated frontend lock with `npm ci`. Use one FastAPI worker on 127.0.0.1 port 8000 and Vite on 127.0.0.1 port 5173 with its existing same-origin /api proxy. Keep VITE_API_BASE_URL empty. Never expose the local library over a tunnel, LAN or public server. All local guests can read configured media. Use only material cleared for that access.

1. Create a private folder outside the checkout and public web roots. Place approved files there with a UTF-8 library.json like the example below. Use the exact reference after /anime/ in the details URL and the original episode key and label. Add source_episode_id when available. Verify season, cut, audio, episode, release and rights manually. Include only interchangeable variants with matching timelines.
2. Set PLAYBACK_MANIFEST in backend/.env to the absolute library.json path. Set VITE_PLAYBACK_ENABLED=true in frontend/.env.local. Restart both processes after changing configuration. The manifest is read once. Confirm GET /api/v1/playback/health returns 200. Remove the settings and restart to disable.
3. Open the matching title. Play appears for available entries. A finished title count alone produces metadata cards only. Sources resolve on demand. Use the source menu for variants and player controls for captions, speed and fullscreen. A failed video advances to another configured source. Reload after a backend restart to refresh temporary identifiers.
4. Guest playback works without progress storage. Signed-in resume requires the existing verified Supabase authentication, Redis, runtime database role, catalogue identity and reviewed migration 012_playback. Have the database owner review the additive migration and backup plan before live execution. Personal requests use the existing /api/v1/me authentication and quota. Pause, episode changes and 15-second checkpoints save positions. Page exit is best effort. Stale writes fail with 409. Watched state remains manual. DELETE /api/v1/me/playback/{media_id} clears that account's positions for the title.

Example shape only, with no files or episode rights supplied.

```json
[
  {
    "reference": "anilist-52991",
    "key": "1",
    "label": "1",
    "kind": "regular",
    "released_at": "2023-09-29T18:00:00Z",
    "sources": [
      {"file":"episode01.mp4","audio":"ja","quality":"1080p"},
      {"file":"episode01-en.webm","audio":"en","quality":"720p"}
    ],
    "subtitles": [{"file":"episode01-en.vtt","language":"en"}]
  }
]
```

Local filenames only. MP4, WebM, WebVTT and a restricted clear HLS VOD subset are supported. HLS accepts a media playlist with TS segments or one master level referencing such playlists in the same directory. Unsupported tags, remote destinations, traversal, symlinks and duplicate identities invalidate the manifest. A corrupt video can still fail at playback. No scraping, provider credentials, hosted distribution or automatic discovery of copyrighted episodes.

## PB-01 verification record

Base c1f00fc. Windows, Python 3.12, local development only. Commands run from backend with its venv unless indicated.

- Installed the existing NumPy pin using uv pip install --python .venv/Scripts/python.exe -r requirements-adaptive.txt. Ran python -m alembic heads and python -m alembic upgrade head against a disposable PostgreSQL 17 instance with alcor_runtime. Set PLAYBACK_TEST_DATABASE_URL only for a disposable runtime database. The test inserts a random catalogue fixture. Never set this variable to a live database.
- python -m pytest -q gave 189 passes and 51 skips. Checked the changed Python files using Ruff. RLS, stale writes and cross-account deletion were exercised against PostgreSQL. No live database or Supabase modification.
- Ran python ../scripts/export_openapi.py with backend on PYTHONPATH and npm run contracts from frontend. The generated TS file also catches up with existing contract drift.
- From frontend, npm run test -- src/features/playback passed two mapping tests. npm run test -- --reporter=json --outputFile=report.json gave 169 passes and the same 43 failing names as the archived baseline (167 passes). Changed-file ESLint passed. npm run build stops on 15 existing test fixture diagnostics. Vite build with playback enabled to a temporary output directory passed separately.
- From frontend run npx playwright test -c playback.config.ts --workers=1 with FFmpeg, Chromium and ports 8000 and 5187 available. Three passes. Uses a generated WebM pattern, a deliberately broken first source and WebVTT. Guest browser tests exercised real local routes at 390 and 1280 pixels. The resume browser test uses a simulated account and private HTTP responses. HLS routing was tested with synthetic segments, not decoded in a browser.
- Pending independent review, live identity and database testing, actual licensed catalogue coverage, physical mobile and cross-browser validation, private history deletion lifecycle review and release approval. No 500-title audit performed.
