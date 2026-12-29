# PB-10 | Playback recovery | 2026-12-29

## G0/G1 work order

L2 on fix/playback-recovery-10 from e6a3709. Owner requests playback repair, backend update and up to ten anime checks for personal use. Foundation v1, master plan, content plan, PB-recovery and IB-29 apply. No new CDN or embed authorization available. Keep the existing L4 boundary intact. No proxy, new destinations, provider headers, credential forwarding, modified browser controls, dependency, storage, scientific or account changes.

Windows guest Chrome on Pages, episode 1 of ten titles. Five returned empty inventory, four had media 403 with missing CORS and Naruto returned 503. Later Instabox discovery for 21 and 16498 returned 1180 and 25 rows. Cause of the initial empty results unknown. Inspection shows native transport failures currently produce an empty inventory or a false missing episode. The watch page hides official links and retry on empty inventory and discards exact episode links in favor of series links on failure.

1. Scope backend playback adapter and additive tests. On loopback native inventory failure, use the existing retryable 503 PROVIDER_UNAVAILABLE response. Preserve valid empty results, local availability, timeouts, byte limits, exact identity and existing watch retries. Exercise failures, recovery and fallback via FastAPI.
2. Scope watch and provider UI, copy and tests. On failed or empty inventory provide retry and approved provider links. Prefer unique matching numbered episodes on watch failures, otherwise offer title links only. Preserve manual navigation and avoid inferring a match by array position. Verify error handling, ambiguous links, recovery, play and seek with isolated media.
3. Use Git, pytest, Ruff, Node, Vitest, Playwright, build, read-only SSH and guest HTTP checks. No signed URL logging or real account writes. Live acceptance requires decoded frames and resumed playback after seeking. External links alone cannot satisfy it. Stop for scope or contract conflict, unexplained repeated failures or missing authority. Independent review and deployment gates under D-SSBP §§5 and 10. Restore previous adapter and restart on regression, revert the Pages build separately.

## Backend acceptance record

PB-10 L2, source is this commit. Only the adapter, additive tests and records. No API shape, dependency, security or scientific change. Windows backend commands unless indicated, exit 0 except the expected red check.

- Baseline .venv/Scripts/python.exe -m pytest tests/test_anivexa.py tests/test_playback_probe.py -q --tb=short (51 passed, one Starlette warning).
- .venv/Scripts/python.exe -m pytest tests/test_anivexa.py -k "native_inventory_failure or native_outage" -q --tb=short -x (exit 1 before fix, 200 instead of 503).
- .venv/Scripts/ruff.exe format tests/test_anivexa.py and .venv/Scripts/ruff.exe check app/modules/playback tests/test_anivexa.py passed.
- .venv/Scripts/python.exe -m pytest -m "not integration" -q --tb=short -rs --disable-warnings (253 passed, Windows symlink privilege skip, 52 integration deselected, one warning). Root git diff --cached --check passed.

G2 locally verified for inventory recovery. Live baseline via node .local/pb10.cjs and node .local/pb10-retry.cjs (temporary guest harness, exit 0 indicates checks finished). See error log for ten failures. Independent review, integration and rollout pending. Live playback acceptance blocked.

## Instabox rollout of 11e16b2

Owner explicitly confirmed review and approved this backend deployment. Root node --test scripts/anivexa-discovery.test.mjs passed 7. No GitHub push or hosted CI run. Via SSH, compared normalized SHA-256 for 89 tracked runtime, dependency and resolver files against 35d87fc. Temporary Windows scripts pb10-manifest.py and pb10-{common,stage,install}.py used Git blobs and remote Python over stdin. Staged adapter compiled, listed 220 Naruto episodes and simulated offline 503. Verified private backup with sha256sum -c before.sha256, installed only backend/app/modules/playback/anivexa.py via os.replace, verified all 89 against 11e16b2 and ran sudo -n systemctl restart alcor-api. Active 10:16:05 UTC with zero automatic restarts. Restore by verifying before.sha256 in ~/pb10-11e16b2-safh6vsg, copying before.py to ~/alcor/backend/app/modules/playback/anivexa.py and restarting alcor-api.

Loopback service, worker and readiness passed. HTTPX GET with Pages origin on health, ready, playback/health returned 200 and me/playback 401 with correct CORS. Node guest Playwright on Pages /anime/anilist-{id}/watch?episode=1 using .local/pb10.cjs, pb10-final.cjs and pb10-cowboy.cjs. All completed. No account data changed. Final results after inventory retries follow.

| AniList ID | Title | Episode count | Last episode 1 outcome |
| --- | --- | ---: | --- |
| 20 | Naruto | 220 | Resolve 503 |
| 152677 | The Detective Is Already Dead Season 2 | 12 | Media 403 |
| 211778 | The World's Strongest Witch | 12 | Media 403 |
| 1535 | Death Note | 37 | Media 403 |
| 21 | One Piece | 1180 | Resolve 503 |
| 16498 | Attack on Titan | 25 | Media 403 |
| 154587 | Frieren | 28 | Media 403 |
| 1 | Cowboy Bebop | 26 | Media 403 |
| 5114 | Fullmetal Alchemist Brotherhood | 64 | Resolve 503 |
| 113415 | Jujutsu Kaisen | 24 | Resolve 503 |

Inventory error fix deployed. In-app playback acceptance failed on all ten. No seek or signed-in validation.

## Frontend acceptance record

PB-10 L2 on 11e16b2. Source is this commit. Watch, provider options, playback error copy, new tests and records only. Show filtered exact episode links on failures, preserve series alternatives, restore title and active server identification for recovery. No new dependencies, external destinations, API, data or science changes.

Windows frontend commands, exit 0 on final run.

- npx.cmd playwright test -c playback.config.ts official-recovery.spec.ts --workers=1 --reporter=list -x (red before change), then without -x (6 passed).
- npm.cmd run test -- src/features/playback src/shared/api/provider-links.test.ts src/shared/api/anilist.test.ts src/shared/content/content.test.ts (23 passed).
- npx.cmd eslint src/features/playback/provider-options.tsx src/features/playback/watch.tsx src/shared/api/client.ts tests/playback/official-recovery.spec.ts and npm.cmd run build passed with chunk warning.
- npx.cmd playwright test -c playback.config.ts official-recovery.spec.ts recovery.spec.ts watch.spec.ts --workers=1 --reporter=list (12 passed including local play and seek). Intermediate failures in error log. Root git diff --cached --check passed.

Locally verified. Independent frontend review, full CI, integration and Pages release pending. Provider pages may require subscriptions or regional eligibility.
