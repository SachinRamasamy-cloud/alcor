# Browser-first catalogue

Owner-authorized change: 25 November 2026. Risk L2 public integration/L4 private identity. This supersedes the original requirement to route every metadata read through FastAPI. It does not change tracking arithmetic or authentication.

| Operation | Connection | Backend asleep |
| --- | --- | --- |
| Home, anime, manga, title search, details | Browser to AniList | Available if AniList is available |
| Personal library, progress, notes, collections, saved searches | Browser to ALCOR API | Wait for readiness; no write is queued or reported successful |
| Personal discovery exclusions | AniList results plus account-scoped API overlay | Unavailable; the interface explains that personal filtering is not applied |
| Saved synopsis/private-note search | Account-scoped API and saved metadata | Requires personal services; never leaks notes into public requests |
| Episode details | Browser to AniZip after a valid title loads | Available if AniZip responds; missing/failed data has its own state; full coverage is not assumed |

## Transport and readiness

Public requests use a separate fixed GraphQL endpoint, omit credentials and do not receive Supabase tokens. The tab deduplicates active reads and prioritizes interactive requests. Starts are normally spaced by 500 ms, slowing to 2.1 seconds on low quota or failure, with a rolling cap of 30 per minute and provider cooldowns. Fixed homepage, browse and first-page discovery windows use a bounded IndexedDB cache. See [performance verification](../engineering/catalogue-playback-performance.md) for the optional shared cache. TanStack Query caches home for five minutes, search for two and details for fifteen. These budgets cannot control other tabs or applications sharing the same IP. Source failures remain errors, not empty results.

The browser allows 15 seconds for each `/api/v1/ready` probe. Failed attempts wait 2, 4 and 8 seconds, then 12 seconds between probes. A five-minute deadline cancels outstanding work. A manual retry, restored connection or return to the tab after that deadline starts a fresh cycle. Recovery invalidates account reads and never replays rejected writes.

PostgreSQL pool checkout plus SELECT 1 and Redis PING run concurrently with respective 10-second and 3-second deadlines. Overlapping clients share one in-flight operation per API worker. Each new check requires both services to pass. Timings stay in the API log, while `/api/v1/health` checks process liveness only.

Home keeps the hero and catalogue visible during a personal-service outage. A single existing warning explains the fallback. Verified exclusions and available recommendations can be reused in memory for the same account and matching query. Without a matching result the fallback is general catalogue data. Signing out or switching accounts removes private queries. No personal history is written to public storage.

## Identity and pagination

Public links use `anilist-<id>` or legacy `mal-<id>` references. Existing opaque UUID links remain supported through the legacy API while it is online. A verified backend lookup resolves an AniList reference before personal operations. Migration 007 adds immutable namespaced aliases and backfills MAL identities. Existing personal foreign keys, versions and history remain intact. Exact MAL aliases preserve their deterministic canonical UUID; ambiguous associations raise a conflict. Client titles, descriptions and source mappings are never trusted for persistence.

Personal discovery filters run before constructing a displayed page. Each request scans at most three source pages and retains the unread source offset in its cursor. A batch with no eligible results can still offer More when source data remains. No claim of a transactionally frozen upstream catalogue is made.

## Source limits and release

AniList popularity is not a MAL popularity rank or rating-vote count. Scores retain their AniList label. Metadata descriptions render as text; source image hosts are constrained. Adult entries are excluded. App-side studio/all-or-any-genre/known-score/cover-art filtering scans bounded source windows and retains unread offsets; it does not claim a complete global result count. AniZip supplies separate episode display metadata with exact source keys; authoritative reconciliation into existing tracking sessions and TMDB enrichment remain later milestones.

The owner reports personal use, not written provider clearance. [AniList terms](https://docs.anilist.co/guide/terms-of-use) include a separate restriction on competing trackers; the noncommercial clause does not remove it. Production reads require recorded clearance (`VITE_ANILIST_USE_APPROVED` and server `ANILIST_USE_APPROVED`). Development and mocked tests do not constitute clearance or release acceptance. [Rate limits](https://docs.anilist.co/guide/rate-limiting) currently document a temporary 30 requests/minute limit.
