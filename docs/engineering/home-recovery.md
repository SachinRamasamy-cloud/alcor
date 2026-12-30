# Homepage recovery • 30 December 2026

## Contract

Risk L2. Starting at 4da654d, preserve the existing homepage components, responsive styling, copy, account boundaries and private write safeguards. Separate owners handled the API readiness check, browser recovery, and homepage fallback. The signed-in page must show public content when personal services are unavailable, keep matching cached results and show at most one filtering warning. No migration or deployment is included. Revert the change and restore the previous builds together if necessary.

## Dependency checks

The live combined readiness endpoint returned 200 after 9.14 and 8.35 seconds in two observations. With connection reuse the next two checks took 2.55 and 2.54 seconds. The deployed eight-second browser limit was shorter than both slow responses. TLS establishment alone took 3.55 seconds in the second slow request. These observations do not identify the cause of the original desktop incident.

Alcor now runs both checks concurrently and combines overlapping callers in each worker. Each result still requires two successes. In the API logs, compare postgres_ms (pool checkout, connection checks and SELECT 1), redis_ms (PING, including connection setup when needed) and total_ms. The endpoint discloses no per-service timings. Production database, Redis, and host logs were unavailable for this check.

| Local dependency | First call | Warm median | Warm p95 |
|---|---:|---:|---:|
| PostgreSQL 17.6 | 210.01 ms | 2.62 ms | 6.21 ms |
| Redis 6.2.14 | 117.97 ms | 1.00 ms | 3.88 ms |

Twenty warm measurements per service on loopback under shared host load. All 21 local readiness requests succeeded. The local Redis version differs from Compose 7.4.5. The real two-service integration test and ten focused backend tests passed. Production behavior requires separate observation after deployment.

## Browser comparison

Chromium with a synthetic signed-in account, deterministic catalogue and private responses, and a delayed initial readiness response of 9.14 seconds. Follow-up probes succeed immediately. Each case starts with a fresh browser context. Local Vite builds run the actual React application in development mode. Requests to external services are intercepted. Desktop uses 1920 × 1080 and mobile uses 390 × 844 with touch emulation. Timings are measured from navigation to DOM visibility. The personal milestone requires the favourites heading, a visible hero and no filtering warning. No physical phone, live account or real image-download speed was measured.

| Run / viewport | First public cards (s) | Featured banner (s) | Personal milestone (s) | Peak filtering warnings |
|---|---:|---:|---:|---:|
| Desktop before | 14.01 | 31.63 | 31.63 | 7 |
| Desktop after | 6.42 | 6.42 | 16.16 | 1 |
| Mobile before | 3.98 | 23.14 | 23.14 | 7 |
| Mobile after | 10.49 | 10.49 | 20.39 | 1 |

These are single observations from the final serial pass with no build or test suite running alongside. All four pages recovered automatically without horizontal overflow or page errors. Mobile first cards took longer in this pass. Host timing varied substantially. In an earlier serial browser pass that overlapped compilation and tests, desktop personal recovery took 28.24 seconds before and 30.94 after, while mobile took 56.16 before and 30.68 after. Treat absolute timing as diagnostic only. The repeatable changes were one notice instead of seven and availability of the hero without waiting for private services.

Verification also covered automatic 2/4/8-second retries, recovery after the polling deadline, account changes, coalesced private-service failures, manual retry and failed writes. The frontend production build, scoped lint, and 29 targeted frontend tests passed. Human acceptance and production rollout remain pending.
