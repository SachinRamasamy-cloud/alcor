# AC-28D | Opt-in Anivexa discovery

Work order, 5962daf on ac28/integration, L4. Owner requests local dynamic discovery and testing following AC-28 and PB-02. G0: four empty inventories, stale Commons process, no active remote configuration. G1: implement a local review candidate only in the playback adapter, Node launcher, tests and records. No production change, provider admission, dependencies, account changes or public API change.

ADR: use an explicit discovery object in the existing operator file. Allow only configured provider, mode, language and HTTPS directory. Require a canonical AniList season ID, positive regular episode, matching watch path and elapsed air date. Preserve local priority, exact legacy lists and no lookup during progress writes. Reject arbitrary routes, protected streams, ambiguous episodes and unknown destinations. No source fetch while browsing. Test additions, revocation, failures, release gating, URL and identity checks with controlled responses and playback regressions. Validate real upstream coverage separately. Disable by unsetting PLAYBACK_ANIVEXA_MANIFEST and restarting. Independent security review, live admission and release pending.

## Local setup after provider admission

Use the same operator-owned JSON file outside the checkout for PLAYBACK_ANIVEXA_MANIFEST and the second launcher argument. Example schema only, with a fictional server and reserved domain:

```json
{"discover":[{"provider":"video","mode":"sub","audio":"ja","directory":"https://media.example/shows/"}]}
```

Each provider/mode may appear once. Only admit a trusted provider with a dedicated public HTTPS directory that serves authorized direct MP4/WebM without redirects, credentials, headers or signed queries. Existing exact arrays remain supported separately. Stop any obsolete launcher before starting the reviewed one with node scripts/anivexa-local.mjs <checkout> <rules-file>. Restart local FastAPI with the setting above, history disabled and playback UI enabled. Production remains disabled.

Inventory uses filtered Anivexa results. A date without a time becomes eligible at the next UTC midnight. Missing dates and noncanonical keys are skipped. Inventory indicates a candidate. A selected episode can still fail to resolve or decode. Resolved audio eligibility is in memory for the current library snapshot. It does not make progress writes perform provider calls. Upstream caching affects new releases.

## Acceptance record

Windows local review candidate AC-28D. No dependencies, public API, science, production or existing frontend edits. Checks exited 0:

- backend: .venv/Scripts/python.exe -m pytest -q tests/test_anivexa.py tests/test_playback.py (26 passed, existing Starlette deprecation warning). .venv/Scripts/ruff.exe check app/modules/playback tests/test_anivexa.py passed.
- root: node --check scripts/anivexa-local.mjs and node --test scripts/anivexa-discovery.test.mjs (2 passed). git diff --cached --check.
- frontend: node_modules/.bin/playwright.cmd test -c playback.config.ts variants.spec.ts watch.spec.ts controls.spec.ts --workers=1 (10 passed with local media, including intentional broken-source fallback). Existing working tree UI changes were present.
- One-off Python TestClient and Node launcher with isolated HTTP listener and temporary controlled worker. Two episodes each for IDs 1535, 20, 21, 16498, eight source resolutions, origin/host rejection and rule removal passed. No video bytes in this probe.
- Live curl.exe GET /api/v1/playback/media/anilist-{id}/episodes at port 8000 returned 200 and [] for each ID before and after. No live provider selected. Installed AnimeGG and AnimeHeaven connectors emit referer metadata, AniZone emits HLS. These formats fail current direct-file checks. No claim about actual upstream availability. Live validation, security review, CI, acceptance and release blocked or pending.
