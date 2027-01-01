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

## AniKoto task contract, baseline b7556d4

L4 external playback and recommendation change. Owner requests the megaplay branch only.
Index the public [AniKoto API](https://anikotoapi.site) by exact external identity,
verify the series, episode number and canonical MegaPlay route, preserve release checks,
consent and progress, then offer AniList and verified MAL routes in order.
Use listing evidence in anime recommendations without excluding unknowns, changing
model scores or claiming playback. Verify negative cases, recovery, UI and contracts,
then measure muted episode 1 starts on the previous 100 IDs. No account data to
AniKoto. Rollback by reverting this change. Human review and release pending.

### Operation on the megaplay branch

Keep PLAYBACK_PROVIDER=megaplay. This branch supersedes the AniList-first order above.
AniKoto supplies episode IDs and per-mode links. AniZip remains mandatory for release
evidence and alternate identifiers. The resolver intersects the exact numbered rows
with eligible releases and retains fallback-only episodes. No dates are inferred from
provider update timestamps. A missing or invalid mapping still prevents playback.

The 2027-01-01 public catalogue snapshot covers 113 recent-anime pages. The TSV
contains 10,863 unambiguous AniList IDs, their AniKoto series IDs and a flag for
airing or finished entries with positive episode counts. Prefer a dual-ID record
over a record missing MAL and drop unresolved duplicates. At playback time verify
the series and external IDs and each exact MegaPlay embed path again. Rebuild the
snapshot periodically from backend with `python -m app.modules.playback.anikoto`
and restart the service after reviewing the diff. Refresh is manual. Run it outside
serving traffic on the same IP. Only IDs and flags are stored.

The series cache lasts five minutes per process, with 30 seconds for misses.
Allow one new request per 2.1 seconds per process and cool down for two minutes
on 403/429. Use one worker per egress IP or coordinate rate limits across workers.
During contention the alternate routes remain available. In the browser the
selected language uses AniKoto s-2, AniList, then validated MAL when available.
A provider error on a primary-enabled route advances to the next route. Use
Try alternate link for silent stalls or legacy entries. All routes share MegaPlay.

The public availability endpoint returns 8,828 IDs in this snapshot. No private
recommendation lists go upstream. Prefer listed anime within each shelf or page,
preserving order inside each group, original scoring, manga order and unknown
candidates. Guest Similar can use a warm cache without initiating a new request.
A listed episode count is a recommendation hint, never a playback guarantee.

### Verification on 2027-01-01

90 backend, 53 frontend and 11 browser checks passed, including consent, route
order, recovery, language changes, ranking and release rejection. The production
web build, focused lint and contract generation completed.

Tested episode 1 SUB on the same 100 AniList IDs in a muted Chromium iframe
harness. Replayed the provider responses through the application resolver and
checked the tested routes against the result. Excluded conflicting TV/film
mappings. Of 3,382 release-eligible rows, 3,320 had AniKoto links. 97 titles
had a matching episode 1 link. The first confirmed starts were 92 via AniKoto,
5 via AniList and 3 via MAL. Each required advancing time and decoded frames.
The harness tried alternate links on timeout, which can require manual action
in the application. A separate live guest check using Vite and FastAPI started
Jujutsu Kaisen on s-2 with 43 decoded frames at 1.70 seconds. The 100-title
run did not validate full episodes, audio or subtitle identity, exact footage,
signed-in sessions or production. Human review and deployment remain pending.
