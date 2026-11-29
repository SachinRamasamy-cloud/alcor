# ALCOR Adaptive Intelligence — implementation delivery

Baseline: **ALCOR-code-2026-11-29-023848.zip**. This is an additive update to that exact archive, not to the older November 27 delivery. No deployment or migration was executed. Release status: **implemented; local numerical/service tests verified; database/browser/production validation pending**.

## 1. What is actually new

This is a trained personal rating model, not a replacement loop for removing watched titles. Each opted-in account has independent anime/manga models. Explicit integer 1–10 ratings and reviewed media features train a 65-dimensional regularized linear model. The same candidate pool can receive different rankings for different users. Corrections replace old contributions and rating removal subtracts them; neither counts as a second independent observation.

Existing provider recommendations, favorites/profile shelves, tracking, historical completion, discovery modes, identity resolution and account-isolated browser caches remain. The new shelf is separate and disabled by default. No six-factor heuristic was implemented.

**Data prerequisite:** watched/completed history alone is not training evidence. Real personalization requires explicit ratings AND usable, authorized feature annotations for those titles. This delivery includes fictional test data, not a populated real-anime Narrative DNA catalogue. It does not infer a protagonist's intelligence from a genre tag, scrape a provider or claim causal understanding of why a person likes a title.

## 2. Try the learned algorithm without the website

In an isolated Python environment, install the exact optional numerical dependency from `backend/requirements-adaptive.txt`. From the repository root:

```sh
OPENBLAS_NUM_THREADS=1 python scripts/adaptive_demo.py
OPENBLAS_NUM_THREADS=1 python scripts/benchmark_adaptive.py --repeats 30
```

On Windows, set `OPENBLAS_NUM_THREADS=1` using the shell's environment syntax and run the same Python scripts. Both scripts also set the default before importing NumPy.

The demo uses 24 fictional rated items per user and two unseen candidates with identical genres but different explicitly annotated narrative traits. User A ranks strategy first; user B ranks power progression first. Replacing A's ratings reverses A's ordering without changing the observation count. Assertions are executable in the script and in tests. `verification/adaptive/demo.json` is the actual output recorded here.

The benchmark measures numerical CPU work with precomputed features, not PostgreSQL, provider latency, queue delay, real-user quality or concurrent throughput. Results are in `verification/adaptive/benchmark.json`.

## 3. Mathematical contract

Registered schema: `narrative-v1`; registry: `backend/app/algorithms/adaptive/feature_registry.json`.

There are 32 explicit attributes: 12 genres, 16 narrative attributes and four structural attributes. Each value is `null` (unknown) or a reviewed number in [0,1]. The model input is `[1, 32 centered values, 32 known-data indicators]`. Unknown value slots are zero, but their indicators are also zero; known neutral/absent values remain distinct. Missing traits are not filled from an unrelated genre. Structural transforms must follow the registry; unknown final totals remain unknown.

For normalized rating `y=(rating-5.5)/4.5` and vector `z`, store `H=sum(z*z.T)`, `g=sum(z*y)`, `q=sum(y*y)` and `n`. Solve `(H+Lambda)*w=g` by Cholesky plus solves. The fixed diagonal prior is 1 for intercept, 8 for attributes and 32 for known-data indicators. These are versioned pilot hyperparameters, not validated optimal values or genre-specific taste weights.

Replacements subtract the exact previously applied label/vector and add the current pair. Feature revisions and permission revocations fence models through a corpus epoch. Numerical checks cover finite values, symmetry, positive-semidefinite feature energy, valid counts, intercept consistency and solve residuals. Storage is a bounded little-endian float64 codec with SHA-256 integrity checking, not Python pickle. The current stored blob is **17,740 bytes**. Hashing detects corruption; it does not replace access control or encryption.

Uncertainty is `sqrt(z.T * (H+Lambda)^-1 * z)` under fixed unit noise. It is an epistemic leverage proxy, not a calibrated confidence interval or match percentage. Only internal rank objects expose numerical predictions. The HTTP result explains that ranking is learned from ratings; it never displays an enjoyment probability.

At least 10 usable ratings with nonzero label variance and at least eight known attributes per usable title are required for the pilot to serve learned results. These are engineering readiness checks, not proven accuracy guarantees. A pure information-gain question selector is present and tested, but question delivery, pairwise learning, randomized bandits, collaborative filtering and temporal decay are **not** integrated in this release.

## 4. Database and queue

Do not edit applied migrations 001–009. Review and stage the new migrations:

* `010_adaptive_features`: reviewed shared feature revisions/heads, explicit permissions, a global feature epoch, read-only runtime grants.
* `011_adaptive_learning`: owner-scoped controls/models/exact applied evidence/coalesced pending changes/jobs, forced RLS, transactional rating-change trigger, dedicated worker/dispatcher roles and restricted queue-claim functions.

The runtime does not receive feature-ingestion privileges. The worker is not a member of `alcor_runtime` and can read only selected rating/identity columns, not private notes or all library columns. The separate dispatcher can invoke two no-argument security-definer functions, which return job ownership/lease references rather than ratings or models. Their fixed search path is `pg_catalog`; PUBLIC/runtime execution is revoked.

**Migration-role prerequisite:** queue functions must be owned by a reviewed maintenance role able to reconcile the forced-RLS queue across accounts (the repository's isolated local migration superuser satisfies this). Neither the application nor worker gets that privilege. A deployment with another migration-role model must establish and test this ownership explicitly; do not disable RLS or grant the application BYPASSRLS.

A committed rating, removal or soft-removal change for an opted-in account increments its desired revision and coalesces one pending record per title in the same transaction. Nonrating edits do not generate labels. Dirty evidence is retained even while global serving/worker flags are paused, avoiding stale models after restart. An opted-out account does not enqueue learning work.

The worker claims jobs with `FOR UPDATE SKIP LOCKED` and a 60-second lease, reads at most 256 titles, computes outside the transaction, then checks consent generation, desired revision, model/source epoch and lease before atomically publishing. Concurrent edits discard obsolete work. Failed attempts have bounded backoff; five failed attempts require explicit rebuild/retry. CPU work never executes within the rating HTTP request. There is no exactly-once infrastructure claim: processing is at least once, with idempotent evidence replacement and fenced publication.

Initial training and corpus changes use bounded keyset backfill; ordinary rating updates fetch only changed titles and their old contributions. Global epoch invalidation is conservative: any approved feature head change or permission revocation can rebuild all opted-in models. This is correct for an initial modest corpus but not an optimized million-title update architecture. Batch imports to avoid unnecessary rebuilds. No per-user unwatched table, full catalogue score matrix, saved recommendation snapshot or Redis model cache is added.

## 5. Local/staged installation

First review `ADAPTIVE_UPDATE_MANIFEST.json` against the actual checkout and merge conflicts rather than overwriting newer work. Keep the existing repository's Node/Python and locked dependency setup.

Backend, from `backend/`:

```sh
python -m uv sync --locked
python -m uv pip install --python .venv/bin/python -r requirements-adaptive.txt
```

Use `.venv/bin/python` (Windows `.venv\\Scripts\\python.exe`) for the commands below after this explicit overlay install. NumPy was not fabricated into `uv.lock`: network dependency resolution was unavailable here. The old backend and frontend lockfiles are byte-identical to the baseline. A normal clean `uv sync` may remove an extra dependency; reinstall the overlay or approve/relock a proper optional dependency group before production CI. Do not silently substitute unrelated package versions.

On the isolated local database, after backup/recovery review and normal local bootstrap, use the existing explicit `MIGRATION_DATABASE_URL` and run:

```sh
.venv/bin/python -m alembic upgrade head
```

This command has **not** been executed in this delivery. Confirm revision `011_adaptive_learning`, forced RLS, indexes, ownership and function permissions. Never point the test commands or this delivery's fixture scripts at production.

Provision a dedicated password-managed login through your database administration process. Grant it only `alcor_adaptive_worker` and `alcor_adaptive_dispatch`; do not grant `alcor_runtime`, SUPERUSER, BYPASSRLS, CREATEDB, CREATEROLE or REPLICATION. Worker startup checks those memberships/privileges and refuses unsafe credentials. Keep passwords in your deployment secret manager/environment, not SQL files, source or browser bundles.

Settings (all disabled by default):

| Setting | Meaning |
| --- | --- |
| `ADAPTIVE_LEARNING_ENABLED=true` | Enable controls and learning worker. Does not enroll accounts. |
| `ADAPTIVE_RANK_MODE=off` | Train opt-in models without serving the learned shelf. |
| `ADAPTIVE_RANK_MODE=shadow` | Also does not serve; currently an operator label for training-only evaluation, **not** automatic shadow-experiment logging. |
| `ADAPTIVE_RANK_MODE=pilot` | Allow the learned serving endpoint when a model is ready. |
| `ADAPTIVE_CURSOR_SECRET` | At least 32 characters, generated and stored privately; required for non-off rank mode. No example secret is provided. |
| `ADAPTIVE_WORKER_DATABASE_URL` | Separate restricted worker login, server only. |
| `ADAPTIVE_FEATURE_INGEST_ENABLED=true` | Temporary explicit administrative import gate. |
| `ADAPTIVE_MAINTENANCE_DATABASE_URL` | Separate administrative import connection; never frontend. |
| `VITE_ADAPTIVE_ENABLED=true` | Show optional consent/learned shelf in the browser. No secret. |

Set `OPENBLAS_NUM_THREADS=1` and `OMP_NUM_THREADS=1` per CPU worker, then from `backend/` with `PYTHONPATH=.`:

```sh
.venv/bin/python ../scripts/adaptive_worker.py --once
.venv/bin/python ../scripts/adaptive_worker.py
```

Run the continuous worker under the deployment's normal process supervisor. No cron/service was deployed here. Shut it down normally with SIGTERM. The worker prints aggregate outcomes, never rating values, tokens, notes or raw database exceptions.

## 6. Supplying real features

Only import your own reviewed annotations or a separately licensed source whose terms cover storage and this learning use. Application browsing permission is not automatically model-training permission. The command accepts no arbitrary browser vectors and performs no provider downloads.

An import contains `permission_id`, `approval_reference`, `source_kind` (`original_editorial` or `licensed`), timezone-qualified `approved_at`, and 1–256 annotations. Each annotation has an existing canonical `media_id`, registered numeric/null `attributes`, author, reviewer, evidence reference, timezone-qualified observation time, and an explicitly reviewed `safe_for_general_audience` boolean. Do not infer an official age rating from that internal safety review. Files over 1 MB are rejected. No real provider ID or approval is bundled as fictional authorization.

Inspect the schema without credentials:

```sh
PYTHONPATH=. .venv/bin/python -c "from app.modules.intelligence.ingestion import FeatureImport; import json; print(json.dumps(FeatureImport.model_json_schema(), indent=2))"
```

After reviewing a real authorized annotation file:

```sh
PYTHONPATH=. .venv/bin/python ../scripts/adaptive_feature_ingest.py --input /path/to/reviewed-annotations.json --confirm-authorized
```

A missing canonical row is rejected; the import does not invent identity mappings. Production/staging reject fixture catalogue records. Unknown traits stay null. Exact repeated annotations are a no-op; changed annotations get immutable new revisions. Revocation:

```sh
PYTHONPATH=. .venv/bin/python ../scripts/adaptive_feature_ingest.py --revoke YOUR_PERMISSION_ID --confirm-authorized
```

Revocation fences learned serving immediately through the epoch and triggers rebuild by reconciliation; it is not proof that copies/backups were legally erased. Feature deletion/retention and provenance rights need the deployment's data-governance review.

## 7. Account workflow and serving

A user explicitly enables rating-based personalization in the new shelf. This creates a backfill job, not a success claim that taste is already learned. Pending/insufficient/failed/ready states expose usable rating coverage and ratings waiting for feature annotations. Existing provider shelves continue independently. Opting out deletes derived learning data/jobs but preserves original history and ratings.

New private API routes:

| Method/path | Function |
| --- | --- |
| `GET /api/v1/me/adaptive/{anime|manga}` | Read account-owned readiness/consent/coverage. |
| `PUT /api/v1/me/adaptive/{anime|manga}` | Versioned explicit consent or opt-out. |
| `POST /api/v1/me/adaptive/{anime|manga}/rebuild` | Versioned explicit recovery/rebuild. |
| `POST /api/v1/me/adaptive/rank` | Authenticated read-only learned recommendations. |

Serving examines a keyset window of at most 2,000 authorized shared feature records plus at most 100 supplied provider references resolved through the existing canonical service. It uses learned scores for up to 150 shortlist places, eligible provided references for up to 100, and up to 50 deterministic coverage-variety candidates. There is no popularity or hand-assigned genre taste score. This is bounded personalized retrieval from an approved corpus window, **not** global nearest-neighbor search or guaranteed global top-K. Titles outside the shortlist/window are not claimed as evaluated recommendations.

Existing historical completion, dismissal and explicit hard constraints apply before ranking and again before returning selected results. Soft preferred genres/themes/studios do not become mandatory genre requirements for the learned feed. Unknown counts fail strict length constraints. Reviewed-safe candidates only. A signed 15-minute cursor binds account, consent generation, model revision, source epoch, preference revision and filters. It retains bounded unread candidates. Changes force an explicit refresh rather than mixing model versions.

Diversity selection uses learned relevance plus a small, versioned MMR penalty for repeated observed characteristics, with deterministic ties. It does not guess franchise structure or modify history. Empty/partial results remain honest; watched titles are never restored to fill a row. A model/API/database failure does not fall back to fabricated personal scores. Existing general/provider feeds can still be used with their existing labels.

Read requests create no library, catalogue, exposure or prediction-cache rows. The frontend keeps results in account-scoped browser RAM. Rating/status/dismissal mutations invalidate the adaptive view; focus/reconnection revalidates. This is not realtime cross-device push. Current frontend integration is a separate Home/Browse shelf, not a redesign of every existing Recommendations/Similar route. The API supports supplied candidate references; the new shelf currently uses the approved corpus source. No new adaptive-specific dismissal context or impression-training objective is introduced.

## 8. Verification and release gates

See `ADAPTIVE_VERIFICATION.md` and the actual logs under `verification/adaptive/`.

Useful commands from the root/backend as indicated:

```sh
# Root: pure math + controlled-boundary service tests; real DB tests skip without explicit opt-in.
OPENBLAS_NUM_THREADS=1 python -m pytest -q backend/tests/adaptive -c backend/pyproject.toml
node scripts/test_recommendation_core.mjs
node scripts/test_recommendation_adapters.cjs
node --require ./scripts/test_recommendation_adapters.cjs --test frontend/tests/adaptive-client.test.cjs
# Backend: generated contracts; official frontend full schema generation still required in configured checkout.
PYTHONPATH=. .venv/bin/python ../scripts/export_openapi.py
PYTHONPATH=. .venv/bin/python ../scripts/generate_adaptive_contract.py
```

Real integration tests require `ALCOR_RUN_ADAPTIVE_INTEGRATION=1` and `ALCOR_ADAPTIVE_TEST_DATABASE_URL`, using `postgresql+asyncpg`, literal loopback, and a database name starting `alcor_adaptive_test`. Create/migrate that separate database through 011 first. The test fixture uses an explicitly authorized local maintenance connection, switches into restricted roles for all tested operations, and rolls back fixture data. It does not run DDL or default to the application/production URL. Four tests cover learned train/serve/correction/removal, RLS/role limitations, transactional outbox rollback and source/consent revocation. They were **not run** here.

Before pilot: execute all migrations and role tests on real PostgreSQL, complete pinned dependency install and official frontend contract generation, run full lint/typecheck/build/Vitest/Playwright, verify browser consent/account switching/errors/accessibility, test worker crashes/retries/concurrent edits, monitor queue age/failed jobs/coverage/source changes and p50/p95/p99 under load, and rehearse backup/restore. Validate real chronological rating prediction/ranking quality against the original provider and simple-rating baselines. Unrated titles are not negative labels. None of the synthetic tests establishes human recommendation quality.

Rollback: disable the frontend flag, set rank mode off and stop workers. Existing provider feeds remain. Derived tables can stay installed; opted-in rating changes remain marked dirty for a safe later restart. User opt-out requires learning controls to remain available long enough to process it. Do not manually delete only some contributions. These migrations intentionally refuse blind downgrade; destructive removal requires a reviewed forward migration or restore. No historical rating/completion should be rolled back to disable learning.

## 9. Explicit deviations and remaining scope

The implementation uses canonical-only reviewed features rather than a provider-only identity store; a conservative global epoch rather than feature fan-out; an optional NumPy requirements overlay rather than a fabricated lock update; a bounded exact-score corpus scan rather than pgvector/ANN; and a generated dedicated adaptive TypeScript DTO file while preserving the original `schema.d.ts`. These keep the pilot small and honest, but require the stated staging checks. Shared Redis caching, automatic NLP feature extraction, long-term snapshots, time decay, bandit logging/learning, collaborative models, online A/B experiments and active-question UX are not included. Existing broader Foundation release blockers remain separate.

Primary mathematical/operational references: NumPy Cholesky and linear solve documentation; PostgreSQL 17 row security and SELECT row locking; the existing source-provider terms. This code is original implementation, not copied from Kanshi/River/Gorse/LightFM.
