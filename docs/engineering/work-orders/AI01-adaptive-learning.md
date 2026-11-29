# AI01 — reversible online personal taste learning

Baseline: `ALCOR-code-2026-11-29-023848.zip`, 365 archive entries. Export has no Git metadata; original files hashed before editing. No existing changes overwritten and no fabricated commits.

Authority: the owner explicitly requests implementation of Adaptive Intelligence against this new archive. This authorizes this local implementation of the proposed rating-only ridge learner, not deployment, provider collection, or a claim of scientific validation. The previous six-factor heuristic remains unused.

Risk: L3 numerical method; L4 personal ownership, consent, durable evidence and migration boundaries.

Frozen scope:
- Pure Python/NumPy 65-dimensional regularized least-squares learner with reversible sufficient statistics, exact rating replacement/removal, known-data masks, uncertainty and deterministic personalized ranking.
- Shared, explicitly authorized features; V1 ingestion requires a pre-existing verified canonical media ID. No source scraping, client-provided training vectors or invented narrative traits. This narrows the plan's optional provider-only feature identity path.
- Sparse owner-scoped model/evidence/queue storage, opt-in controls, committed rating-change enqueue, bounded worker, serving API, and optional existing-theme frontend shelf.
- Existing provider feeds remain independent. Default flags off. No training labels from consumption, clicks, absence, favorites or dismissals. No per-user catalogue/score matrix.
- Versioned feature corpus epoch invalidates all models conservatively; bounded reconciliation/rebuild replaces per-feature fan-out in the initial pilot. It trades recomputation for immediate fail-closed revocation.
- No randomized bandit, pairwise objective, NLP trait guessing, GPU, pgvector, remote migrations or deployment.

Independent acceptance:
1. Analytical two-dimensional ridge/correction/removal oracle.
2. 350 generated observations vs independent batch normal-equation solution; shuffled/duplicate events and feature revisions.
3. Two users with identical genre candidates and opposite narrative ratings produce opposite rankings, then correction changes the result.
4. NaN, schema mismatch, corrupt codec, illegal counts and stale changes fail without publishing partial state.
5. New API never accepts user IDs or vectors as authority; history policy reused. SQL/worker integration tests use real PostgreSQL when available, otherwise explicitly skipped.
6. Existing 41 core + 26 adapter tests remain unchanged and pass. Full build/DB integration are separate gates.

Baseline observations: full pytest collection fails in seven modules because redis is absent. asyncpg/structlog/ruff/PostgreSQL binaries also absent; package installation failed due DNS/network. NumPy 2.3.5 is available. Dependency lockfiles must not be weakened to mask this. Numerical/runtime dependencies and any unverified checks recorded in final report.

Human acceptance, provider permissions, live quality evaluation, deployment: pending.
