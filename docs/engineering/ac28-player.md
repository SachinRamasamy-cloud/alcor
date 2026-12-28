# AC-28 player | 28 December 2026

L2 work order, base 8ca3b23. Follow Foundation identity and content rules, PB-06 playable navigation, PB-04 Video.js controls and AC-28 optional server/mode fields. Work in ac28/player only. Scope is playback UI, EpisodeList, associated tests and this record. No new dependency, entitlement, API, private schema, tracking or scientific change.

Accept unique released exact keys only, reject conflicting identities, display modes once per key and navigate 1,000+ rows without resolving in browse. Test server selection, fallback within compatible audio/mode and legacy playback. Carry positions only at matching duration and stop writes on conflict across switches. Run targeted Vitest, ESLint, Playwright and inspect diff. Stop for contract conflict or repeated unexplained failure. Roll back by reverting this feature.

## Verification record

Source is the commit containing this record. Added indexed episode validation and ordering, 24-item range selection, mode labels, server-aware switching and same-language/mode fallback, account-separated resolve queries, duration guard and write conflict lock across switches. Existing API and manual progress behavior preserved. No unrequested changes.

Windows, Node 24, frontend commands. Three initial variants tests reproduced the problems. After correction, npm.cmd run test -- src/features/playback passed 6/6. npx.cmd eslint src/features/playback src/features/catalogue/episode-list.tsx tests/playback/variants.spec.ts passed. npx.cmd playwright test -c playback.config.ts variants.spec.ts --workers=1 --reporter=list passed 2/2 with synthetic local media and mocked variants. A failed video decode is intentional in the fallback fixture. npm.cmd run typecheck exited 1 with the 15 existing catalogue and recommendation test diagnostics. Reviewed diff and git diff --check.

G5 blocked pending integration checks, independent review, CI, live provider validation and release authorization. Matching duration cannot detect alternate edits of identical length. No live accounts or hosted database used.
