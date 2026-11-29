# Adaptive Intelligence implementation and verification

## Delivery boundary

Source baseline: `ALCOR-code-2026-11-29-023848.zip`. The archive was extracted and hashed before editing; it is not a live Git checkout. No commits, production writes, deployment or migration execution were fabricated. Baseline dependencies and applied migrations 001–009 are preserved.

The delivered implementation includes a genuinely learned per-account numerical model, reversible rating evidence, reviewed feature import, sparse persistence/queue migrations, worker, authenticated ranking/consent APIs, and an optional frontend shelf. It is **not production-validated**. No real narrative corpus, live recommendation-quality result, database benchmark or browser acceptance is claimed.

## Implemented modules

| Area | Files / behavior |
| --- | --- |
| Pure algorithm | `backend/app/algorithms/adaptive/`: frozen feature registry, known-data masks, sufficient statistics, exact correction/removal, Cholesky solve, epistemic leverage, learned ranking and batched diversity. |
| Correctable learning evidence | Exact old feature/label contributions; stale/duplicate evidence protections; checksum codec; 65 dimensions. |
| Authorized feature pipeline | `intelligence/ingestion.py`, `scripts/adaptive_feature_ingest.py`, migration 010; immutable reviewed revisions, permissions, revocation epoch. No external data downloads. |
| Private lifecycle | `intelligence/controls.py`, migration 011; explicit versioned opt-in/out and rebuild; only derived state erased on opt-out. |
| Online worker | `intelligence/worker.py`, `scripts/adaptive_worker.py`; coalesced transaction-triggered dirty evidence, leases, batches, revision/consent/source fences, retries, dedicated-role preflight. |
| Serving | `intelligence/service.py`, `policy.py`, `cursors.py`, `repository.py`; bounded learned corpus retrieval, existing history policy, hard filters, signed continuation, post-score state recheck. |
| API/contracts | Four operations at three new paths; seven new schemas. Existing paths and schema definitions unchanged in generated OpenAPI comparison. |
| Frontend | `adaptive-client.ts`, generated `adaptive-schema.ts`, `adaptive-view.tsx`; default-off opt-in shelf and account-scoped invalidation. Existing theme and provider feeds preserved. |
| Reproducible tools | `scripts/adaptive_demo.py`, `scripts/benchmark_adaptive.py`, standalone tests and optional numerical dependency overlay. |

## Executed test evidence

| Check | Actual outcome |
| --- | --- |
| New adaptive Python suite | **70 passed; 4 skipped**. The four skips are explicit real PostgreSQL tests. |
| Available backend regression subset | **158 passed; 45 skipped**. Includes the 70 new passing tests; do not add them twice. Seven modules blocked at import are explicitly excluded in this subset only. |
| Full backend suite | **7 collection errors**, all importing missing `redis`; no full-suite success claim. |
| Existing TypeScript core suite | **41 passed**, compiled in strict mode with the available global compiler. |
| Existing executable adapter suite | **26 passed**. |
| New adaptive transport suite | **7 passed**. |
| Python compilation | Passed for backend and scripts. |
| TypeScript/TSX syntax scan | 154 files, zero syntax diagnostics. This is not a full project typecheck. |
| OpenAPI generation | Executed; three new paths/four operations and seven new schemas; no removed/changed existing definitions. |
| Dedicated adaptive DTO generation | Executed from real Pydantic schemas; regeneration equality tested. |
| Full frontend typecheck/build | Blocked: missing `vite/client` and `vitest/globals`. |
| Frontend lint/Vitest | Blocked: executables/dependencies absent. |
| Python Ruff | Blocked: module absent. Lint cleanliness is not established. |
| PostgreSQL/RLS/migrations/worker against real services | Not executed; no PostgreSQL/asyncpg/services available. |
| Browser/E2E/accessibility/account-switch UX | Not executed. |
| Real user recommendation quality / concurrent load | Not measured. |

There are **232 distinct passing executed tests** across the available backend subset and three JavaScript suites (158 + 41 + 26 + 7). This is not a statement that the complete repository test suite passed. Controlled SQL boundary tests execute application code but do not execute PostgreSQL or prove policies/transactions on a real server.

### Numerical and behavior checks

Independent mathematical oracles include an analytically calculable two-dimensional problem and a 350-observation batch normal-equation comparison. Incremental updates, correction, withdrawal, duplicates, tombstones, changed feature versions, corrupt state, positive-definiteness failures, identical-genre opposite-taste ranking, exact correction reversal, hard eligibility and partial-metadata similarity are covered.

Serving tests execute real learned scoring with controlled repository boundaries: pagination preserves all eligible unread candidates; model changes invalidate cursors; newly completed titles are removed after scoring; explicit dislikes/length bounds win; soft genre preferences do not prohibit discovery; consent revoked during CPU work blocks publication. Worker tests exercise generation, target revision, epoch, lease-token and lease-expiry fences, batch completeness, opt-out deletions, failed retry semantics and credential-role preflight. They are not a replacement for real transaction tests.

## Demonstration recorded in this delivery

`verification/adaptive/demo.json` was produced by the shipped executable script. Both users received the same provider order and candidate genres. With 24 synthetic explicit ratings each:

| Case | First ranked title |
| --- | --- |
| User A favors strategy narratives | `fictional-strategy` |
| User B favors power progression | `fictional-power-progression` |
| Replace A's ratings with the opposite pattern | `fictional-power-progression` |

The correction retains 24 observations rather than 48. These are deliberately fictional inputs, not real anime or a quality benchmark. The conclusion is that the implementation learns and correctly replaces evidence, not that it predicts real enjoyment accurately.

## Current implementation benchmark

Actual measurements from the delivered numerical code; Python 3.13.5, NumPy 2.3.5, `OPENBLAS_NUM_THREADS=1`, synthetic precomputed 65-dimensional features, 30 timed repetitions after warm-up. These are a small local microbenchmark, not a production SLO test.

| CPU operation | p50 ms | p95 ms |
| --- | ---: | ---: |
| Build from 350 ratings and solve | 31.853 | 35.585 |
| Replace one rating and solve | 0.366 | 0.412 |
| Decode model and solve | 0.398 | 0.494 |
| Score 1,000 feature vectors | 0.020 | 0.024 |
| Calculate uncertainty for 300 vectors | 0.277 | 0.321 |
| Select/diversify 24 of 300 | 6.704 | 7.414 |

The earlier scalar similarity version measured 87.15 ms median for the final operation. The shipped batched version was checked against the independent scalar similarity on random observed/missing-feature cases. Raw before/after measurements are both retained. A stored statistics blob is 17,740 bytes; database/index/provenance/history overhead is additional. No network/database/cold-source latency, GPU claim, concurrent-user capacity or recommendation-quality improvement is inferred from these timings.

## Commands and environment

Executed from repository root unless noted:

```sh
OPENBLAS_NUM_THREADS=1 python -m pytest -q backend/tests/adaptive -c backend/pyproject.toml
python -m pytest -q -c backend/pyproject.toml backend/tests
OPENBLAS_NUM_THREADS=1 python -m pytest -q -c backend/pyproject.toml backend/tests \
  --ignore=backend/tests/test_auth.py --ignore=backend/tests/test_catalogue.py \
  --ignore=backend/tests/test_discovery.py --ignore=backend/tests/test_favorites.py \
  --ignore=backend/tests/test_foundation.py --ignore=backend/tests/test_library_integration.py \
  --ignore=backend/tests/test_resolver_limits.py
node scripts/test_recommendation_core.mjs
node scripts/test_recommendation_adapters.cjs
node --require ./scripts/test_recommendation_adapters.cjs --test frontend/tests/adaptive-client.test.cjs
OPENBLAS_NUM_THREADS=1 python scripts/adaptive_demo.py --output verification/adaptive/demo.json
OPENBLAS_NUM_THREADS=1 python scripts/benchmark_adaptive.py --repeats 30 --output verification/adaptive/benchmark.json
python -m compileall -q backend scripts
python -m ruff check backend/app/algorithms/adaptive backend/app/modules/intelligence backend/tests/adaptive
# In backend/:
PYTHONPATH=. python ../scripts/export_openapi.py
PYTHONPATH=. python ../scripts/generate_adaptive_contract.py
# In frontend/ (blocked checks):
npm run typecheck
npm run build
npm run lint
npm run test -- --run
```

Available runtime differs from the repository's required Node 24/Python 3.12 setup: tests here use Node 22.16.0, global TypeScript 5.8.3 and Python 3.13.5. Pinned frontend dependencies are not installed. `redis`, `asyncpg`, `structlog`, `ruff`, local PostgreSQL/Redis services and Docker are absent. The attempted install failed due DNS/network restrictions. No package pins were replaced to conceal those limitations. Both dependency lockfiles are unchanged. NumPy has a separately documented exact optional installation overlay; production locking/dependency audit remains outstanding.

## Explicitly not delivered / accepted

No automatic narrative extraction, downloaded commercial/provider corpus, real-user accuracy claim, learned temporal decay, collaborative filtering, bandit learning/propensity pipeline, active-question UX, Redis model cache, global pgvector/ANN retrieval, saved cross-device recommendation lists, global full-catalogue top-K or full production operations validation. The information-gain helper is a tested core function, not an activated questionnaire. `shadow` is training-only, not automatic A/B/shadow evaluation instrumentation. The new shelf does not replace every existing recommendation route.

Pilot setup, rights and data are required. At least ten usable, varied ratings and usable feature annotations are necessary to leave the insufficient state; this number is not a validated quality threshold. Production must remain disabled until migrations/ownership/recovery, full pinned frontend checks, browser behavior, real corpus rights and chronological quality comparisons have been accepted.

## References used for the implementation boundaries

- NumPy Cholesky: https://numpy.org/doc/stable/reference/generated/numpy.linalg.cholesky.html
- NumPy solve: https://numpy.org/doc/stable/reference/generated/numpy.linalg.solve.html
- PostgreSQL 17 row security: https://www.postgresql.org/docs/17/ddl-rowsecurity.html
- PostgreSQL 17 SELECT locking: https://www.postgresql.org/docs/17/sql-select.html
- Existing source-provider terms: https://docs.anilist.co/guide/terms-of-use

The code is original; no Kanshi/River/Gorse/LightFM implementation was copied. Those projects are conceptual alternatives, not bundled dependencies. Source permission must be established independently of having a URL or an application approval flag.
