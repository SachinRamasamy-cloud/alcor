# PB-06 | Catalogue episode visibility

## Work order, 27 December 2026

L2, base 41bc4fa, playback/catalogue-episodes. Owner requests all available episodes. Apply Foundation v1 section 10 and the content plan with PB-02 and existing EpisodePage and Listing interfaces. Show metadata on watch even with partial, empty or failed inventory. Preserve playable-only navigation, exact identity and source checks. Fill missing simple numbered rows for finished titles with a known count only. Preserve ambiguous keys and extras. No tracking, player, dependency, API, science or security changes.

Scope is frontend playback, detail list, new tests and this record. Use local Git, Vitest, ESLint, Vite and Playwright. Test sparse counts, ambiguous labels, inventory outage, disabled links, navigation, playback regressions and browser rendering. Stop on contract conflict or repeated unexplained failure. Revert this commit to roll back.

Separate L4 provider expansion is blocked under sections 5, 6.5, 8.2 and 10. The configured Commons mapping covers one film. No catalogue provider rights or independent security review established. No public deployment.

## Verification record

PB-06 L2, source is the commit containing this record. Changed the frontend playback merge, watch and public pages, English copy, additive unit and browser tests and engineering records. No dependency, provider, security policy, tracking or scientific changes. Reviewed the diff. On Windows from frontend the following passed with exit 0.

- npm.cmd run test -- src/features/playback src/shared/api/anizip src/content (8)
- npm.cmd run test -- src/shared/content/content.test.ts (3)
- npx.cmd eslint src/features/playback/library.ts src/features/playback/watch.tsx src/pages/public.tsx tests/playback/catalogue.spec.ts src/features/playback/library.test.ts
- npx.cmd vite build --outDir ../.local/pb06-build-final (chunk size warning)
- $env:ALCOR_LIVE_PLAYBACK='1' then npx.cmd playwright test -c playback.config.ts --workers=1 (15 including the Commons film, synthetic playback, missing and partial inventory). Local capture in .local/pb06-final.log.

npm.cmd run typecheck exited 1 with 15 pre-existing unrelated test diagnostics. See error log. Local feature checks passed. Human review, CI, wider coverage, authorized provider integration and release remain pending. G5 blocked.
