# ALCOR recommendation implementation — delivery evidence

**Date:** 27 November 2026. **Baseline:** `ALCOR-source-20261127-141724.zip`.
**Scope:** the attached Recommendation Engine End-to-End Implementation Plan V1,
not the entire broader Foundation tracking/franchise/release-notification plan.
**Status:** application changes implemented; focused automated checks passed;
full environment verification and production acceptance are NOT complete.

## Delivered behaviour

| Area | Implemented change | Verification boundary |
|---|---|---|
| Sparse history | No negative/unwatched rows; missing personal history remains nullable/unrecorded | Service and API tests |
| Candidate database reads | One shared SQL SELECT for typed identity, library, preferences and feedback; no resolution writes; existing transaction account context preserved | Fake-DB service tests; real PG tests supplied but skipped |
| Legacy compatibility | Existing exclusion/feedback read endpoints delegate to the same resolver; all existing OpenAPI paths/schemas preserved | Generated contract comparison and route tests |
| Standalone core | Pure TypeScript identity, strict filters, eligibility-overlay application, deterministic merge, bounded pagination, context fingerprint and visibility timing | 41 executable core tests |
| Source retrieval | Existing browser-first transport, approval gates, quotas and no-private-token provider calls preserved | Existing source preserved; no live provider calls |
| API orchestration | At most 100 references per batch; exact typed response validation; failed reads never become empty history | 26 executable adapter tests |
| Cache | Public provider data stays in browser RAM; private keys include owner/context; candidate queries include preference revision; cursor cache capped at 32 per owner; invalidation after confirmed writes | Core/adapter tests; 4 real TanStack tests added but not run here |
| Account switches | API responses checked against current account after network and JSON parsing; queue clearing; no automatic private write replay | Executable adapter tests; real authenticated browser flow pending |
| Read quota | Exact allowlist of three safe POST reads uses read-batch budget, not mutation budget | Unit tests |
| Payload bounds | 64 KiB cap for batch read/exposure bodies, including chunked requests; unrelated routes unchanged | ASGI tests |
| Exposure data | Optional client-visible impressions, 50% for 1000ms; UTC day dedupe; version 009 schema with forced owner RLS; 90-day pruning script | Policy/route/timing tests; real migration and RLS unverified |
| Persistent recommendation snapshots | NOT implemented or enabled: provider storage permission/trusted server-source path not supplied | Explicit plan gate, not an unnoticed omission |
| Shared Redis recommendation cache | Not added; existing limiter role preserved | Matches the default architecture |

## Stage status

Stage 0: archive baseline, exact plan, local constraints and work order recorded. No Git metadata
was supplied, so no commits or live repository status are claimed.
Stage 1: candidate-state backend, shared policy, compatible routes and quota changes implemented.
Stage 2: standalone TypeScript core extracted and executable unit tests passed.
Stage 3: browser adapter/cache/account-safety integration implemented; full React/TanStack and
browser verification remain pending despite executable transport/core checks.
Stage 4: exposure code and migration supplied, **disabled by default**. F02 approves thresholds
and retention but does not resolve calendar-day semantics. Accept UTC explicitly before enabling.
Stage 5: **blocked**, no persistent recommendation snapshot table, endpoint or Redis candidate store.
Stage 6: full pinned-toolchain tests, database migration/RLS/EXPLAIN, load measurements, staged
provider/auth/browser flows, human review and release remain pending.

## Tests actually executed

| Command | Observed result |
|---|---|
| `cd backend; PYTHONPATH=. python -m pytest -q` | **75 passed, 3 skipped** |
| `node scripts/test_recommendation_core.mjs` | **41 passed**; pure core compiled first |
| `node scripts/test_recommendation_adapters.cjs` | **26 passed**; real adapter sources, mocked transport boundary |
| `python -m compileall -q app tests migrations ../scripts` from backend | Passed |
| `PYTHONPATH=. python ../scripts/export_openapi.py` from backend | Passed |
| Compare generated OpenAPI to original archive | 3 new paths; 0 removed paths; 0 changed existing paths/schemas |
| Supplemental global TypeScript transpile/syntax scan | 93 TS/TSX source files, 0 syntax diagnostics; NOT a full typecheck |

**Total executed passing tests: 142.** Three real PostgreSQL tests skipped because local
infrastructure was unavailable. Four additional `cache.test.ts` Vitest checks are present but
not executed. The archive contained no earlier test suite, so this is not a claim that all
historical ALCOR regression tests passed.

The 26 adapter tests load the actual TypeScript files, replace only Vite environment access,
and use controlled HTTP/source inputs. They do not emulate React or claim a browser build.
Service/route tests use a fake database boundary and dependency overrides where documented;
they do not establish real JWT, ownership RLS, SQL planner or transactional behaviour.

Independent examples verified: completed/repeated A and active B excluded, unrecorded sequel C
and allowed planned D retained, recommendation-dismissed E excluded; typed anime/manga numeric
ID collision stays separate; continued source windows recheck changed eligibility; 205 refs
produce batches 100/100/5; three fully excluded windows stop with honest continuation.

## Environment and blocked checks

Observed runtime: Python 3.13.5, Node 22.16.0, global TypeScript 5.8.3. Repository documents
Python 3.12 / Node 24 and pins TypeScript 5.9.3. Python tests used available container packages,
NOT a successful locked `uv` environment. No dependency version or lockfile was changed.

`uv sync --locked` failed on registry DNS access. `npm ci` did not complete within the bounded
attempt and reported engine mismatches. `npm run contracts`, lint and test fail because their
pinned executables are absent. `npm run typecheck` and build fail on missing vite/client and
vitest/globals types. `python -m ruff check .` cannot run because Ruff is not installed. Full
frontend compilation, ESLint, Vitest and Playwright are therefore **not verified**.

PostgreSQL, Redis, Docker, asyncpg and redis package/runtime prerequisites are absent here.
The 009 migration was not applied, and real query plans, RLS, retries under concurrent sessions,
load/latency/pool behaviour, retention maintenance and browser visibility were not tested.
No claim of a faster database or an achieved millisecond target is made.

`contracts/openapi.json` was generated from the real shared route registry without creating
network clients. Existing `schema.d.ts` is unchanged because official openapi-typescript could
not run. The new candidate client has an explicit additive read model and runtime validation;
regenerate official types with `npm run contracts` in the pinned environment before release.
Do not serve `app.routing:create_api` directly: the deployment entry remains `app.main:app`,
which retains auth, limiter, error handling and readiness middleware.

## Data and deployment boundary

No data migration, provider request, remote operation, production write or credentials change
was performed. All historical migrations 001–008 and tracking/session services remain intact.
Candidate-state reads operate with schema 008; impression collection requires reviewed 009.
There are no recommendation-snapshot writes and no millions-of-not-watched records.

Impression retention needs an explicitly configured authorized job running
`scripts/prune_recommendation_exposures.py`; it is dry-run by default and never schedules itself.
Per-owner collection prunes up to 500 expired rows, which does not replace maintenance for
inactive accounts. Keep collection disabled until UTC policy, migration/RLS validation and
retention operations are accepted. Impressions are client observations, not trusted provider
recommendation evidence or evidence of watching/reading.

## Failure log / corrections

* Baseline `.git` and existing tests were absent; immutable extracted files and SHA-256 manifests
  used instead of inventing a clean checkout, commit or historical regression result.
* Locked dependency installation blocked; dependencies/lockfiles left intact. Missing binaries,
  version mismatch and exact failed commands are included in the evidence directory.
* During adapter review, malformed candidate-state validation and empty candidate windows were
  tightened. The exclusion-reason vocabulary was aligned exactly to backend enums before tests.
* Private responses are checked again after JSON parsing; executable tests cover late account
  changes for both success and error responses. Shared candidate requests use their own query
  cancellation signal to avoid one shelf cancelling another consumer's shared request.
* Preference revision added to candidate cache keys; feedback cache publication cannot overwrite
  a higher feedback version; OpenAPI old paths/schemas remained unchanged after route extraction.
* Incidental missing-path/tool availability probes and an unsuccessful package-fetch attempt did
  not modify the baseline or introduce substitute dependencies.

## Evidence and references

See `docs/engineering/evidence/recommendations-20261127/` for raw executed logs and compatibility
results; `docs/engineering/recommendation-engine-20261127.md` for the frozen work order;
`UPDATE_README.md` for safe application and local test commands.

Reference designs: [TanStack invalidation](https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation),
[PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html),
[PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html).
These references are not evidence that this delivery passed live integration checks.
