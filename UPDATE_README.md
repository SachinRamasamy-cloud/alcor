# Applying this ALCOR recommendation update

This is updated source based on **ALCOR-source-20261127-141724.zip**, not a deployment.
Read `docs/engineering/recommendation-delivery-20261127.md` for exact passed and blocked checks.
**142 focused tests passed; full frontend build and real PostgreSQL validation are pending.**
Persistent cross-device recommendation snapshots are NOT included: Stage 5 prerequisites remain
unresolved. Browser cache and sparse PostgreSQL personal truth are the active two-layer design.

## Apply without overwriting newer work

Use the full source ZIP for a separate working copy. The changes-only ZIP contains only changed
and added files under `ALCOR/`; merge those into the corresponding project root. It is not a
standalone application. Compare `UPDATE_MANIFEST.json` base hashes before replacing existing
files. No original source file was deleted. Keep your ignored environment files/secrets outside
this package. No node_modules, virtualenv, generated build output or font binaries are bundled.

For an actual Git checkout, inspect `git status --short`, `git diff --stat`, `git diff`; preserve
local changes. From its root, the supplied unified patch can be checked with
`git apply --check /path/to/ALCOR_Recommendation_Update_20261127.patch` before `git apply`. The patch was
checked against the original archive, not against your possibly newer live branch.

## Runtime / schema

Preserve the documented Node 24 and Python 3.12 setup. No new dependency or infrastructure is
required by these changes. `frontend/package-lock.json` and `backend/uv.lock` are unchanged.
Start local PostgreSQL/Redis and restricted roles using `docs/engineering/development.md`.
Use local credentials only for the following verification; do not target the remote database.
Inspect the actual migration head first. This archive's original head was 008.

The recommendation core and `/me/candidate-state` need existing schema 008, not migration 009.
The optional `009_recommendation_exposures` migration only creates an impression table/indexes/
RLS policy. Do not edit historical migrations. Apply/rehearse 009 locally under the approved
migration role before enabling impressions; no remote migration was executed here.

## Install and verify (from repository root unless stated)

```sh
# backend/
python -m uv sync --locked
python -m uv run ruff check .
python -m uv run pytest -q
PYTHONPATH=. python -m uv run python ../scripts/export_openapi.py

# frontend/
npm ci
npm run contracts
npm run test:core
npm run test:adapters
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e
```

Run the opt-in real PostgreSQL tests after local migrations, using the restricted application
role, not an administrative or BYPASSRLS role. Set `ALCOR_RUN_INTEGRATION=1` and
`ALCOR_TEST_DATABASE_URL` to your explicitly verified loopback PostgreSQL+asyncpg connection.
Then run `python -m uv run pytest -q -m integration`. These checks reject non-loopback targets,
use rollback-only fixtures, and do not create roles or run migrations. They cover actual
candidate SQL, owner RLS, impression deduplication and EXPLAIN execution. A small fixture query
plan is not a production-sized benchmark. Test real histories of 320/3,000/30,000 entries and
concurrent shelves/accounts before setting performance SLOs or changing the pool size.

The uploaded baseline contained no Playwright or historical test files. Restore the live
repository's existing tests alongside these additions and run the actual end-to-end workflows;
this archive cannot replace the missing historical suite.

## Feature flags / rollout

* Frontend `VITE_CANDIDATE_STATE_ENABLED=true` enables the typed read path (also its default).
  Deploy the backend addition first. An explicit `false` uses the existing legacy endpoints
  split by media type; transport failures do not trigger a hidden fallback.
* Backend `RECOMMENDATION_EXPOSURE_DAY_POLICY=disabled` is the safe default. It performs no
  impression writes. Set `utc` only after accepting UTC daily dedup semantics, applying and
  validating migration 009, and configuring authorized 90-day retention maintenance.
* Preserve `VITE_ANILIST_USE_APPROVED`, `ANILIST_USE_APPROVED` and other provider gates. This
  source delivery does not clear provider rights, cache permission or production access.

Retention script: from `backend/`, with a separately authorized `MAINTENANCE_DATABASE_URL`,
run `PYTHONPATH=. python -m uv run python ../scripts/prune_recommendation_exposures.py` for a
read-only count. Only an explicit `--execute` deletes expired impressions; remote execution
also needs separately authorized `--allow-remote`. It never touches personal history. Do not
configure privileged maintenance credentials on the normal app or in source control.

## Rollback

Deploy the compatible backend before the frontend. For read-path rollback set the frontend
flag false and rebuild; legacy routes remain available. Disable impression collection first.
Do not destructive-downgrade 009 or delete history; its downgrade intentionally refuses. A
reviewed forward migration or a separately rehearsed restore handles database rollback.

## Standalone core

`frontend/src/core/recommendations/index.ts` exports the independent algorithms. Feed supplied
candidate windows and authoritative personal-state decisions into `assemblePage`/`scanWindow`.
There are no React, HTTP, DB, auth, storage or provider calls inside this core. Existing frontend
adapters still own network fetching, cache publication and account lifecycle.

Core tests run without the website. The supplemental adapter runner exercises actual TS
transport functions with controlled fetch boundaries; neither is a substitute for a full
pinned frontend build or a real browser/auth/DB integration suite.
