# Recommendation engine implementation work order / ADR REC-01

Baseline: `ALCOR-source-20261127-141724.zip` (212 files; no .git directory).
Authority: owner request to implement the attached end-to-end V1 plan, 27 November 2026.
Risk: L2 algorithm/API behaviour and L4 account-owned data/RLS. No production operations.
The supplied archive has no test files; preserve source and lockfiles. Baseline SHA-256
manifest and exact changed-file manifest accompany the delivery. No fabricated commits.

## Frozen implementation contracts

* One indexed batch candidate lookup and one authoritative exclusion policy. Existing
  exclusions/feedback routes remain compatible; typed new API avoids anime/manga ID collisions.
* Candidate-state request: mode, recommendation boolean, optional recommendation_context,
  1..100 namespaced AniList references with optional MAL alias. Auth owns account ID.
  Response: items with typed source_key, canonical resolution, nullable personal history,
  feedback version, eligibility/reasons and preferences_version. Reads never insert.
* Private read-batch quotas are an explicit allowlist (180/minute, shared across three
  read-only POST routes); all existing mutation/read quotas remain separate. No POST bypass.
* Standalone TypeScript core has no React, browser globals, transport or database imports.
  24 items/page, at most three source windows, max 72 candidates/window, bounded cursor
  seen-set (4096 aliases), algorithm-version/context binding. Exhausted cursor budget
  requires reset, never silently discards dedup history.
* Public source cache remains browser RAM. Private queries are owner-scoped and refetch
  on focus/reconnect. No public metadata purge after a personal mutation.
* Exposure implementation uses UTC calendar-day buckets as an EXPLICIT, opt-in policy,
  not an assumed interpretation of the approved word day. `RECOMMENDATION_EXPOSURE_DAY_POLICY`
  defaults to disabled; set `utc` only after accepting this boundary. 50% continuously
  visible for 1000ms, account/context/title/day dedupe, 90-day retention. No ranking use.
* Snapshots (Stage 5) remain BLOCKED: no provider persistence clearance or trusted server
  recommendation adapter was supplied. No snapshot table/write route or invented storage.

## Independent oracles and verification

A completed+rewatching, B active, C unrecorded sequel, D planned/include_planned=true,
E recommendation-dismissed -> New to Me recommendation [C,D]; Show All catalogue [A..E].
Two canonical matches -> identity conflict; zero matches -> unknown, not false unwatched.
24th accepted candidate partway through a window -> exact unread cursor; three excluded
windows with upstream has_more -> partial/More, no watched fallback. Account switch and
mutation callbacks may not repopulate foreign private caches. Real PostgreSQL RLS and
EXPLAIN tests are mandatory release gates, separate from unit/contract tests.

Implementation/test evidence and unresolved gates are appended to the delivery report.
Human acceptance, live provider validation, staged auth and production release are pending.
