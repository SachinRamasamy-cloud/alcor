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
