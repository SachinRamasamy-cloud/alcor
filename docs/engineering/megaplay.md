# MP-01 · MegaPlay replacement · 2027-01-01

## Work order and decision

L4 external frame and private progress boundary. Baseline ccdd540. The owner requested replacing Anivexa with [MegaPlay's documented player](https://megaplay.buzz/api). Use the published AniList episode route and a validated MAL alternate, never pass arbitrary frame URLs through the API. Keep existing direct players for explicit local media and rollback only. No added dependencies, storage migration, media extraction or ad suppression.

Acceptance before release requires released episode identity, no production Node worker by default, cache reuse, unavailable and mismatched mapping rejection, mode and retry navigation, cross-origin message isolation, versioned account progress, and controlled browser playback. Check live playback separately. Production review, deployment and independent acceptance pending. Revert the commit or set PLAYBACK_PROVIDER=anivexa and restart with the previous checkout to roll back.

## Operation

Deploy the web build before the API so both response shapes are understood during rollout. Production selects MegaPlay unless explicitly configured otherwise. In a local FastAPI environment set `PLAYBACK_PROVIDER=megaplay` and restart. Keep the existing catalogue approvals and playback/history switches. Allow https://megaplay.buzz in the host's frame-src policy if one is set. No Node resolver or checkout is needed in MegaPlay mode. Stop separately supervised legacy workers only after acceptance. PostgreSQL and Redis remain required for the full production service.

Inventory and enrichment share a bounded five-minute per-process AniZip cache. Only matching AniList IDs with positive regular episode numbers and past release evidence are eligible. Specials and absent or ambiguous dates fail closed. Release eligibility cannot guarantee provider availability. Resolution returns the fixed embed discriminator and optional MAL identifier. The browser constructs the URL, never relays third-party media, and never sends account credentials to the player.

The provider rejects a sandbox. Load only after per-episode viewer consent. External scripts, cookies, redirects, ads and popup behavior remain provider-controlled. Use the alternate link when primary mapping fails. Both links are MegaPlay, so this cannot cover a provider outage. Reported SUB and DUB modes are selection requests. Language tracks and subtitles may vary. Progress messages must come from the current frame and exact origin. The saved timestamp is displayed for manual seeking because the provider does not document a parent seek command.

## Checks and status

On Linux with Python 3.12, Node 24 and Chromium, run the following from the indicated subprojects.

- Backend `python -m pytest tests/test_{megaplay,anivexa,playback,playback_race,playback_probe,resolver,collection_playback}.py -q` passed 83 checks. The existing native-production regression now explicitly selects rollback mode. A separate `python -m pytest tests/test_playback_db.py -q` passed with a migrated disposable PostgreSQL 16 database and restricted runtime role.
- Frontend `npm run build`, focused ESLint and `npm test -- src/features/playback src/shared/api/playback-client.test.ts` passed 24 focused checks. Browser command `npx playwright test -c playback.config.ts megaplay.spec.ts watch.spec.ts official-recovery.spec.ts` passed ten checks, using a local Chromium executable override. The new browser fixture uses a silent test pattern and mocked cross-origin responses.
- Separate live, muted guest checks on the local Vite and FastAPI stack used the environment network proxy. Jujutsu Kaisen 113415 episode 1 SUB advanced to 2.94 s with 72 total video frames. One Piece 21 episode 1 DUB advanced to 0.85 s with 25 frames, then navigation reached episode 2. Both returned readyState 4. This verifies short playback starts, not audio identity, sustained viewing, or catalogue coverage.
- No real signed-in browser session, cloud rollout, ad-free guarantee or independent review. Do not infer production acceptance from these checks.
