# Production playback | 2026-12-28

G0–G1, L4, ac28/integration at 68a6e45, origin/main d13e65c. Owner requests default playback on Instabox and Pages without playback flags. Reproduced 404 versus 12 local rows for anilist-211778. Preserve existing identity, exact episode mapping, account and progress contracts. No science, DB, API shape or dependency changes.

Decision proposed under AC-28 and PB-02. Enable the client by default. Use only the bundled native manifest and an installed Anivexa checkout in production. Keep Node loopback-only, prevent local file serving, reuse Redis limits for external calls, keep HTTPS browser delivery without server media proxy. External hosts see viewer IPs and control HLS resources. Connector availability does not establish content rights. No development mode on Instabox.

Acceptance requires production settings tests, file isolation, error and fallback tests, browser checks, build, live inventory, resolution and browser playback. Stop deployment on missing approval or unsafe configuration. Back up affected API code, restore and restart on regression. Roll back Pages via prior deployment or revert. Review and release pending.

## Deployment evidence

Owner explicitly approved production deployment with safeguards in this session. Production fixes paths to scripts/anivexa-all.json and Anivexa-API at repository root. Install the checkout there and run npm ci --omit=dev --ignore-scripts. No playback environment variable required. Client opt-out remains VITE_PLAYBACK_ENABLED=false. Redis quotas use request peer (shared if reverse proxied) and existing read/write budgets. Keep API, identity, Redis and database settings.

Windows checks passed. From backend, .venv/Scripts/python.exe -m pytest tests/test_playback.py tests/test_anivexa.py tests/test_collection_playback.py tests/test_foundation.py -q -rs (34 passed, Windows symlink and opt-in services skipped), Ruff check on config, playback and test_anivexa. node --test scripts/anivexa-discovery.test.mjs (3 passed). From frontend, npm.cmd run test -- src/features/playback (6 passed), npm.cmd run build (watch size warning), ESLint on changed files, npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list (20 passed, 2 skipped), availability.spec.ts rerun with blank flag (3 passed). git diff --check passed.

Compared deployed base hashes. Installed Node checkout 2.3.0 with locked dependencies on Instabox. Backed up four API modules in ~/pb68-before.tar.gz, copied updated modules and resolver scripts, sudo systemctl restart alcor-api. Restore archive under ~/alcor and restart to revert. Live Python urllib with Pages origin returned ready and playback health 200, guest history 401, 12 episodes and 9 episode-one sources including MP4 and HLS for 211778. Pages browser verification and independent review pending.

## PB-formats work order | 2026-12-28

G0–G1 L2, fix/playback-format-detection from e39cc73. Owner requests broader browser format support. Native Anivexa to Video.js 8.24.2 only. Normalize recognized labels and infer missing types from signed URL paths. Reject explicit embeds, DRM, invalid types and unsafe targets. Preserve restricted mode, account, progress and anonymous HTTPS delivery. No new dependencies, proxy, local file changes or scientific work. Test Node normalization and rejection, FastAPI resolution, existing browser fallback and build. Stop at unapproved API changes, security changes or repeated unexplained failures. Human review and release pending.

ADR PB-formats | Owner approved all video types in this session. Expand Video.type from a fixed list to video MIME types plus HLS and DASH. Normalize known file labels in Node, validate MIME syntax again in Python, regenerate OpenAPI and TypeScript. Prefer browser capability detection over a new transcoding service. Test DASH and native labels through both layers. Codec support and upstream delivery remain external.

### PB-formats acceptance record
L2 local candidate identified by the commit containing this record. Node resolver, Python Video and adapter, generated schemas, tests and engineering records only. No unrelated changes or dependencies. Windows checks passed (exit 0).

- Root, node --test scripts/anivexa-discovery.test.mjs (5 passed), git diff --cached --check.
- Backend, .venv/Scripts/ruff.exe format tests/test_anivexa.py and .venv/Scripts/ruff.exe check app/modules/playback tests/test_anivexa.py. With PYTHONPATH=. run .venv/Scripts/python.exe ../scripts/export_openapi.py. .venv/Scripts/python.exe -m pytest tests/test_anivexa.py tests/test_playback.py tests/test_collection_playback.py tests/test_foundation.py -q -rs (40 passed, Windows symlink and opt-in services skipped, Starlette warning).
- Frontend, npm.cmd run contracts, npx.cmd eslint tests/playback/dash.spec.ts, npm.cmd run build (chunk size warning), npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list (21 passed, 2 skipped). Chromium played and sought generated H.264 DASH with CORS. Existing broken-source fixtures deliberately trigger error 4 before fallback.

G2 locally verified. Integration, independent review, production validation and release pending. No claim of universal decoding or working remote hosts. See error log. No scientific impact.

### PB-formats deployment acceptance | 2026-12-28
L2 e55ae3e. Owner confirmed review and approval for main and backend. Scope and contracts as above. Windows rerun of the Node, Ruff check, pytest, build and Playwright commands above passed with the same counts and skips. git diff --check origin/main HEAD passed before fast-forward. Hosted CI status unverified.
Instabox archive SHA-256 checked, Node tests 5/5. Compared installed anivexa.py, provider.py and anivexa-discovery.mjs to staged sources with cmp. Restarted alcor-api via systemctl. Rollback from ~/alcor with tar xzf ~/pbf.zc3ZtK/before.tar.gz then sudo systemctl restart alcor-api. Public GET health, ready, playback/health and playback/media/anilist-211778/episodes returned 200 with Pages CORS. POST playback/resolve episode 1 returned 7 HLS, 1 DASH and 1 MP4. Backend deployed. Live decoding, upstream access, signed-in flows and Pages rebuild unverified. Monitor readiness per error log.

## PB-recovery work order | 2026-12-28

G0-G1 L2 from 47bd9d8 on main. Owner requests playback fixes, direct main push and Instabox update. Local Naruto 20/1 failed. Anivexa 2.3.0 marks alternate media isActive false by index. Timed samples exceeded the 12s native watch wait. Browser exhaustion only offers page reload. Source availability and browser access vary independently.

Scope is the native resolver, playback adapter, Streams, generated contracts, watch UI, tests and engineering records. No scientific, storage, auth, dependency, restricted manifest or proxy changes. Preserve exact episode identity, release checks, HTTPS, no private headers or DRM material, explicit mode changes, same account history and quotas. Stop on unsafe rollout or baseline mismatch. Verify Node, pytest, generated schemas, lint/build, Chrome fallback, seek and actual host delivery separately. Back up live modules and restore on deployment regression. Owner authorized rollout. Independent review pending.

ADR PB-recovery. Retain alternate browser media and share concurrent lookups only while pending. Report partial native watch resolution through an additive default-false pending flag. Allow one additional resolution on exhaustion for late results using the existing budget. Preserve 503 on total failure. Avoid blocking every working stream on the slowest server or persisting signed URLs. Offer explicit other audio and existing provider links when exhausted.

### PB-recovery verification

Candidate identified by this commit. No unrelated changes or added dependencies. Windows checks exited 0.

- Root, node --test scripts/anivexa-discovery.test.mjs (7 passed), git diff --check.
- Backend, .venv/Scripts/ruff.exe format --check app/modules/playback/anivexa.py tests/test_anivexa.py and .venv/Scripts/ruff.exe check app/modules/playback tests/test_anivexa.py. Set PYTHONPATH=. and run .venv/Scripts/python.exe ../scripts/export_openapi.py. Run .venv/Scripts/python.exe -m pytest tests/test_anivexa.py tests/test_resolver.py tests/test_playback.py tests/test_collection_playback.py tests/test_foundation.py -q -rs (45 passed, symlink privilege and service opt-in skipped, Starlette warning).
- Frontend, npm.cmd run contracts, npx.cmd eslint src/features/playback/watch.tsx tests/playback/recovery.spec.ts, npm.cmd run test -- src/features/playback src/shared/api/provider-links.test.ts (9 passed), npm.cmd run build (chunk warning), npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list (24 passed, 2 live skips). Broken media tests intentionally cause Video.js code 4.

Audit limits. Native mode uses all installed connectors. The alternate restricted directory manifest is inactive. ALCOR still enforces released, unique episode matches, HTTPS public domains and recognized browser media. No embeds, private headers, proxy or DRM handling. A timeout indicates incomplete discovery, not a promise of another result. A completed watch request can differ on re-resolution. Production limits remain 180 reads and 60 resolves per minute per peer. No observed 429. Signed-in live playback, upstream delivery and independent review pending. See error log. Owner requested direct rollout.

### PB-recovery follow-up work order

L2 d5fc209. Live Pages lacked the local official provider options because the anime details query was development-only for those fields. Five AnimeHeaven MP4 attempts delayed KAA by repeated connection timeouts. For approved anime metadata requests include the same filtered public links in both builds. Prefer untried providers for same-mode fallback before revisiting mirrors. Preserve all alternatives, manual selection, provider approval, history and existing API. Verify production-mode query, fallback order, tests, build and published bundle. No backend changes needed.

### PB-recovery deployment and follow-up verification

d5fc209 pushed directly to main as requested via git push origin HEAD:main. On Instabox checked SHA-256 of Git archive, four baseline runtime files and candidate. Staged node --check scripts/anivexa-local.mjs, node --test scripts/anivexa-discovery.test.mjs (7 passed), Python compileall passed. Installed only anivexa.py, provider.py and the two runtime resolver scripts. Verified checksums and restarted via sudo systemctl restart alcor-api. From ~/alcor roll back with tar xzf ~/recovery.dX410m/before.tar.gz and restart. Internal native health, public readiness and playback health 200, Pages origin allowed. Confirmed watch-recovery in the published Pages bundle. Live Naruto playback still failed (error log).

Follow-up source is this commit. Windows frontend, npx.cmd eslint src/shared/api/anilist.ts src/shared/api/anilist.test.ts src/features/playback/watch.tsx tests/playback/recovery.spec.ts, npm.cmd run test -- src/features/playback src/shared/api/provider-links.test.ts src/shared/api/anilist.test.ts (20 passed), npm.cmd run build (chunk warning), npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list (25 passed, 2 skipped), git diff --check. All exited 0. No new dependencies, backend, security or scientific changes. Owner authorized direct publication. Independent review and real stream validation pending.

## IB-29 work order | 2026-12-29

G0/G1. L4 production egress and provider configuration, L2 readiness. Source 13770f6 on fix/instabox-playback-readiness. Owner requests backend deployment, confirms production tracker clearance and approves public HTTPS checks. Foundation v1, master plan, browser-first catalogue and PB-recovery apply. Main adds unpinned provider GETs and fails four resolver regressions. Instabox matches the earlier resolver. Anonymous Chrome on 152677/1 decoded no frames. Fresh DB check took 5.518s vs the 3s deadline.

Scope and ADR IB-29. Preserve anonymous browser delivery and existing API, quota, identity, history, progress and schema. Use main's header-only GET checks for native browser resolution. Require a configured origin, public DNS answers, pinned HTTPS connection with hostname verification and no redirects, credentials, media relay or provider header forwarding. Require compatible CORS for every remote format used by the anonymous player. Keep local, curated and non-browser discovery offline from media hosts. Retry slow providers once when other candidates fail checks. No new dependency, migration, frontend or scientific change. Set ANILIST_USE_APPROVED only on Instabox. Allow measured cold readiness within the eight-second browser budget, still require both dependencies.

Verify negative destination/response cases, late results, old regression suite, Node, lint, staged hashes, live health, cold readiness, 401 and approved lookup path without writing user data, Chrome frames and seek separately. Back up affected files and configuration privately, restart alcor-api, restore on regression. Stop on drift, unsafe destination or unexplained failures. Record actual delivery limitations, review and rollout separately.
IB-29 readiness candidate, L2. Backend .venv/Scripts/ruff.exe check app/routing.py tests/test_cold_readiness.py and .venv/Scripts/python.exe -m pytest tests/test_cold_readiness.py tests/test_foundation.py -q -rs --tb=short exited 0 (4 passed, 1 integration opt-in skipped). No API or dependency changes. Deployment and independent review pending.

### IB-29 candidate acceptance evidence
L4. Owner explicitly approved hardened public HTTPS checks, test and deployment plus production AniList tracker use. Candidate is the commit containing this record plus b3d6312. Changes confined to native discovery and resolve routes, readiness, regression tests and engineering records. No unrelated changes, dependencies, data writes or scientific modifications.

Windows backend, exit 0. .venv/Scripts/ruff.exe check app/modules/playback app/routing.py tests/test_playback_probe.py tests/test_cold_readiness.py and .venv/Scripts/python.exe -m pytest -m "not integration" -q --tb=short --disable-warnings (247 passed, 1 skipped, 52 deselected). git diff --cached --check passed. Repository-wide lint baseline persists per error log.

Instabox staged Git tree archive SHA-256 d2c67bf93235e1a22643e9d80465e034c877dce6e1ec5223005a21bfe0238e27 checked. node --test scripts/anivexa-discovery.test.mjs 7/7. ASGI smoke using staged modules, existing CA, DB, Redis and worker, approved flag true. Readiness 200 in 5.53s cold and 1.91s warm. Guest media resolution 401. Pages origin playback resolution 152677/1 returned one SUB candidate in 19.61s. MDN CC0 MP4 and Mux test HLS passed header checks. Public server checks can differ from browser access due to region, IP, expiration, DNS, codecs and child segments. Independent code review, real playback validation and rollout evidence outstanding.

### IB-29 production configuration and validation | 2026-12-29
Owner confirmed production tracker clearance and approved enabling AniList. Confirmed baseline Git blob IDs after LF normalization, SHA-256 of staged modules, compileall and a private mode-600 archive with tar dzf. Only ANILIST_USE_APPROVED=true was added to the existing Instabox backend .env. Ran sudo systemctl restart alcor-api. To restore the original configuration from ~/alcor/backend, run tar xzf ~/ib29.YoZGkGMA/before.tar.gz .env and restart the service.

Verified application settings on the host, Supabase public signing keys (200) and fetch_media(152677) title. Public HTTPX with Pages Origin returned /api/v1/health, /ready and /playback/health 200 and unauthenticated POST /me/media/resolve 401. Loopback 4001/health native true. No live signed-in end-to-end claim.

Chrome guest diagnostic (frontend, node with playwright chromium channel chrome). Loaded Pages /anime/anilist-152677/watch?episode=1. In isolated test sessions intercepted only the playback resolve POST locally and supplied the staged resolver response via SSH or an explicit public control. The staged AniHQ candidate failed browser CORS. MDN CC0 flower.mp4 played and sought to 3s (177 frames observed), Mux test-streams x36xhzz HLS played and sought to 80s (194 frames). No fixtures served to users. The official episode alternative is https://www.crunchyroll.com/watch/GE00389819ENUS/to-see-you-once-more. Account and regional availability unverified.

### IB-29 engineering review | 2026-12-29

The owner confirmed “I reviewed and accept the diff” for the pending IB-29 candidate on `fix/instabox-playback-readiness`. The code and tests span `13770f6..4acd354` (readiness L2, playback checks L4). The branch tip at review, `908c580`, adds only engineering evidence.

Windows verification at `908c580` passed. From the repository root, `git diff --check 13770f6..908c580` and `node --test scripts/anivexa-discovery.test.mjs` (7 passed). From `backend`, `.venv/Scripts/ruff.exe check app/modules/playback app/routing.py tests/test_playback_probe.py tests/test_cold_readiness.py` and `.venv/Scripts/python.exe -m pytest -m "not integration" -q -rs --tb=short --disable-warnings` (247 passed, 1 skipped for Windows symlink privileges, 52 deselected, 1 warning).

Engineering review accepted. The prior browser test for AniList 152677 episode 1 still shows zero decoded frames. Signed-in validation and rollout of the reviewed code remain unverified. This review record changes no release decision.

### IB-29 production rollout | 2026-12-29

The owner authorized push and backend deployment after review. Pushed `378bfa6` to main by fast-forward from `13770f6`. Repeated the Windows commands above against `378bfa6` with the same results, including 247 backend and 7 Node passes. [GitHub Actions](https://github.com/SachinRamasamy-cloud/alcor/actions/runs/52492810095) could not start any job due to a billing lock. Manual deployment proceeded with local and server checks. Hosted CI remains unverified.

Instabox matched `13770f6^` across 89 runtime, dependency and resolver files after LF normalization. Staged and compiled the three changed Python modules, verified a private rollback archive with `tar dzf`, replaced each file atomically and ran `sudo -n systemctl restart alcor-api` at 09:38:42 UTC. All 89 files matched the target afterward. Service active with zero automatic restarts. No configuration, frontend code, migration or dependency changes. To roll back these modules from `~/alcor`, verify the private `~/ib29-378bfa6-*/rollback.tar.gz` against its sibling manifest, extract the verified archive with `tar xzf` and restart alcor-api.

Loopback readiness returned 200 in 1.92s and 1.64s. Anivexa reported native mode. Public HTTPX with Pages Origin returned 200 on health, readiness and playback health, and 401 on anonymous media resolution. AniList 152677 returned 12 episodes in 12.94s and one episode 1 source in 7.00s with no-store. Guest Chrome on Pages received one source from the live API. Playback failed with a CORS error and zero frames. Seeking and signed-in use remain unverified.
