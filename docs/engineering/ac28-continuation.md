# AC-28 continuation | 28 December 2026

## Work order and readiness, c1d805f

Authority: current implementation and swarm request, approval of new work, AC-28 ADR, PB-02/06, Foundation and UX writing rules. L4 overall. No permission inferred for third-party titles, deployment, hosted writes, publication or policy changes. Preserve exact tracking, canonical identity, account boundaries, science and dependencies. Local review candidate only.

G0/G1: checked HomePage, catalogue queries, account, trailer, Video.js, playback providers, launcher, OpenAPI and fixtures. One Commons episode, two encodes. Baseline in error log. Two concurrent implementation streams maximum, separate worktrees from c1d805f. Coordinator reviews and assembles on ac28/integration.

- Home L2 owns home widgets, shelf and media cards, common labels and styles. Input is the eligible anime array. Verify released artwork, accessible controls, missing data, reduced motion and preserved continue queues.
- Provider L4 owns backend playback, launcher, schema and tests. Operator-approved manifest refresh with unchanged exact route/destination policy. Listing.modes and Video.mode/server optional. Multiple titles, partial failure, duplicates, future entries, removal and no watch requests during browse. No progress lookup over network.
- Player L2 follows provider. Owns playback UI, merge and episode list. Preserve old responses, isolate incompatible episodes, select approved variants and handle failure without watched credit. Test long lists, no resolution before selection, decoding, switching and resume.
- Coordinator owns integration tests, build fixtures, details, library, and operator indexing. Keep search/sort and account state across view changes, guard stale inventory and isolate trailers. Verify browser at narrow and desktop widths, build, lint, tests, schema and diffs.

ADR AC-28-L (L4). For automatic collection admission, use a dedicated operator-owned local directory of released, authorized files with exact AniList season ID, positive regular key and UTC release date encoded by the operator. Read a fresh in-memory manifest on request only for an explicit discovery marker. This avoids a background writer and stale generated manifests. No title guessing, arbitrary downloads, new service or implicit grant over other folders. Existing curated manifests remain independent. No network required. Test additions across titles, removal, invalid and duplicate entries, symlinks, unrelated files and future eligibility. Third-party automation needs an authorized feed. Local implementation authorized, independent security approval pending.

Stop on identity ambiguity, unapproved access, repeated unexplained failures or interface drift. Revert scoped commits in reverse order, stop indexer and disable playback to roll back. G3 CI, G4 independent review and G5 acceptance/release pending.

## Automatic local discovery

Use a dedicated, trusted directory outside the checkout. Set PLAYBACK_MANIFEST to the absolute path of a JSON file there containing exactly `{"discover":"anilist-v1"}`. Keep playback local and history disabled as in playback-host.md. The operator grants access to matching files in this directory. Never point it at an upload area or a directory writable by other users.

Use `anilist-<season ID>.<regular episode key>.<UTC date YYYYMMDD>.<audio code>.webm` or .mp4. Example filename for a synthetic fixture is `anilist-1.2.20200101.ja.webm`. Supply the exact season identity, unpadded positive integer key, earliest permitted UTC day (midnight) and lowercase 2-3 letter language. Move only complete authorized files into place. Use the original explicit array format instead for precise timestamps, extras, captions or multiple renditions. Do not mix both formats. Ambiguous entries or invalid dates fail closed. Unmatched names and links are ignored. No nested folders. No title inference or rights lookup.

Reopen details to refresh availability. Each playback request, including ranges, scans this directory. Large collections may cost more I/O and have not been benchmarked. Replace the marker with [] to withdraw the collection. Previously delivered bytes cannot be revoked.

## AC-28 UI integration evidence

Connected the filtered home candidates, details, trailers and metadata-only rows. Browser fixtures at 320 and 1280 exercise no resolution before episode selection. Library layout switches preserve mounted actions, sort, filters and versioned writes. Card management uses the existing accessible dialog with captured entry and fallback focus. Test inputs follow the typed candidate-state contract. CommonJS lint settings apply only to Node fixtures. No production eligibility flag changed.

Owner refinement supersedes the five formats. L2, shared MediaCard and BrowseShelf use Popular anime portrait dimensions everywhere, counts and genre tags on hover/focus only. Play intent on released anime goes through details inventory and progress checks. No resolution on hover, no action for manga or future anime, and no invented availability. Verify hover, keyboard and narrow viewport with Playwright.
- Shared poster verification: npm.cmd test -- --maxWorkers=4 --reporter=dot passed 223/223, lint and build passed. Playback Playwright passed 19, live Commons omitted in that run. At 1794px the Popular anime and browse rail dimensions agreed within one pixel. Pointer exit hid counts, focus revealed Play and selection resolved key 7 only. The explicit Play intent checks current inventory on details and opens the existing player when available.
- Removed the signed-in startup banner and its catalogue entry at owner request. Offline retry and readiness checks remain. npm.cmd test -- src/shared/api/backend-notice.test.tsx passed 1.

### Multi-title playback proof

From frontend, set $env:ALCOR_TEST_COLLECTION='1' and run npx.cmd playwright test -c playback.config.ts --workers=1. Unset that variable for the regular suite. The separate fixture starts the existing test stack with a temporary operator marker and three generated WebM files. Metadata is synthetic. Chromium decoded series 1 episode 2 and series 2 episode 1. No resolve before selection, no link for the missing episode. Passed 1. No live inventory, accounts or rights changed.

## AC-28 merge readiness | 28 December 2026

Base c1d805f, source a0b68db on ac28/integration. L4 overall, L2 UI. See git diff --stat c1d805f a0b68db for 57 paths including tests, engineering records and generated API types. No new dependencies, schema migrations, entitlement changes, recommendation algorithm changes or hosted writes. The two concurrent implementation slots separated home and provider, then player and integration. Cross-stream rework included home props, test fixtures and owner-requested uniform cards. No measured serial comparison.

Reproduction on Windows, Node 24.18 and backend Python virtual environment. Results below exited 0 unless noted.

- backend: python -m pytest -q (206 passed, 53 skipped including Windows symlink and unavailable integrations), ruff check app/modules/playback tests/test_collection_playback.py and ruff format --check app/modules/playback tests/test_collection_playback.py passed. Compared create_api().openapi() to contracts/openapi.json, equal. frontend npm.cmd run contracts left generated types unchanged.
- frontend: npm.cmd test -- --maxWorkers=3 --reporter=dot passed 224 tests before final alignment fixes. npm.cmd run test:core passed 41, npm.cmd run test:adapters passed 26. Final npm.cmd run lint and npm.cmd run build passed. npm.cmd test -- src/entities/media src/features/catalogue/visibility.test.tsx src/widgets/home-hero.test.tsx src/shared/api/backend-notice.test.tsx src/features/playback --maxWorkers=3 passed 20.
- General Chromium exit 1. See error-log.md for 56 passes, 28 failures and 12 successful reruns. Sixteen failures remain open. Targeted passes are not a passing full-browser gate.
- Live GET through 5173 and 8000 returned HTTP 200 for playback health, empty inventory for anilist-1535, and one listed episode for anilist-6654. Active operator configuration holds one Commons record. History flags are off. Automatic remote discovery without an operator feed, real series coverage, hosted resume, equivalent editions, physical device validation and performance budgets remain unverified.
- git diff --check c1d805f HEAD passed. No scientific changes. Human review, independent security approval, CI, validation, merge and release pending. Decision BLOCKED for release. No push or deployment.
- With ALCOR_LIVE_PLAYBACK=1, npx.cmd playwright test -c playback.config.ts --workers=1 passed all 19 controlled cases but failed live Commons once on availability (exit 1). The isolated commons.spec.ts passed both before and on a final retry with --global-timeout=55000. ALCOR_TEST_COLLECTION=1 passed 1 again. Treat live service reliability as unresolved.
