# PB-04 — Watch page and controls

27 December 2026 · L2 · base 839e933 · D-SSBP §§5, 9, 12 and 17

The owner requested an unobstructed player, title below it, episode thumbnails and accessible seeking and speed controls. Use the reference for the video and title order. Preserve the ALCOR shell, typography, shared controls and existing Video.js 8.24.2 dependency. Scope covers the watch route, English copy, playback browser tests and this record. Keep all API, inventory, account, history, source permissions, tracking and recommendation behavior unchanged. No database or release work.

Verify against the existing two-episode fixture. At mobile and desktop sizes the full player must fit below the header, controls must stay within its bounds, and the title must precede the episode cards. Test real forward and back seeks, 2× speed and episode navigation. Preserve fallback, captions, resume, private-write isolation and exact episode keys. Review the diff, run focused tests and compare the TypeScript baseline. Human acceptance and release remain pending.

## Verification

The watch route now fits a 16:9 frame under the sticky header, keeps the full video visible with its original proportions and links the title back to details. Verified playable episodes appear below, 12 per page. The current card is outlined. Images use episode artwork, then series art, with a numbered fallback. Video.js supplies 10-second skips, seven speeds from 0.5× to 2×, player hotkeys, volume, captions, fullscreen and supported picture-in-picture. Speed carries across source switches. The surrounding page scrolls normally.

Windows, Chromium, 27 December 2026. From the repository root, the existing approved Commons resolver ran with `node scripts/anivexa-local.mjs "$env:LOCALAPPDATA/ALCOR/Anivexa-API" scripts/playback-commons.json` at the PB-02 pin. From frontend the following checks ran.

- `npm.cmd ls video.js --depth=0` confirmed 8.24.2. No dependency or contract changes.
- `npx.cmd playwright test -c playback.config.ts controls.spec.ts --workers=1 --reporter=list` reproduced four baseline layout failures. After correction, `$env:ALCOR_LIVE_PLAYBACK='1'` and `npx.cmd playwright test -c playback.config.ts --workers=1 --reporter=list` passed 10/10. Coverage includes 320×640, 390×844, 844×390, 1280×720, 1905×870, touch emulation, exact inventory, fallback, captions, mock resume and live Commons playback.
- Additional Playwright inspection of the Commons film at 1280 and 390 pixels confirmed the card and title order. Changing 480p to 240p while paused at 80 seconds and 2× preserved all three values. Local screenshots are in ignored .local/PB04-1280.png and .local/PB04-390.png.
- `npm.cmd run test -- src/features/playback` passed 2/2. `npx.cmd eslint src/features/playback/watch.tsx tests/playback/controls.spec.ts` and `npx.cmd vite build --outDir ../.local/pb04-build` passed. The watch chunk warning remains. `npm.cmd run typecheck` failed before and after with identical output, 15 existing catalogue and recommendation test diagnostics.

Implemented and verified for these cases. Full CI, physical devices, other browsers, live account history, independent review and release remain pending. No Video.js 10 migration or feature parity claim.
