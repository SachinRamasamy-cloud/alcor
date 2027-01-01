# Home startup recovery

L3 contract on megaplay, baseline e2fb489. Reproduce disappearance during account
hydration with delayed replacement and history requests. Decouple independent
sections, use extra public candidates before requesting more, distinguish startup
from a failed read and bound retries to transient reads. Preserve first healthy
eligibility checks, explicit general results notice, ownership, release gates,
deduplication and three-page limit. Verify delayed and failed responses, account
switches, public request shape, card layout and build. No player changes.
Rollback by reverting the commit. Production metrics, human review and rollout pending.

Additional L3 cache contract. Keep provider approvals and the two-minute shared
and five-minute browser limits. Serve a warm hit immediately, refresh near
expiry after the response and coalesce cold misses. Keep private data out of
Redis catalogue keys. Test concurrent readers, failed refresh and cooldown.

## Behaviour and deployment

Home no longer uses the popular refill flag to mount unrelated shelves. Keep
loading indicators local and show a neutral history check on the initial probe.
One extra attempt is allowed for temporary 500/503 account reads without a
provider delay. Backend readiness still controls private traffic. An initial
healthy authenticated session checks eligibility before displaying its results.

Home now asks for 24 popular anime, shows up to 12 eligible entries and skips
a duplicate first anime page when a full page was checked. Continue Watching
requests extra details only when a link approaches the viewport. Resume links
and progress render immediately. Poster URLs remain external.

For approved shared-cache deployments, build with VITE_SHARED_HOME_CACHE=true
and preserve both AniList approval switches. Deploy the API before the web build.
The Redis v2 key is scoped by date and public variant. A hit schedules a TTL
check after serving the response. At 30 seconds or less remaining, one worker
refreshes the entry. A failed refresh leaves the existing expiry intact.
Concurrent misses wait up to 650 ms for the first worker inside the browser's
1.2-second fallback window. No crawler, permanent mirror or new database table.
A cold or expired cache can still require AniList. Existing browser caching
remains independent of Redis. Switch the frontend flag off to disable Redis reads.

## Controlled checks

A temporary Redis 6.2.14 instance with a simulated 200 ms upstream served eight
concurrent misses with one upstream call. Eight near-expiry hits returned in
11.01 ms total on this host, followed by one refresh. Excludes browser, WAN and
poster traffic. No live credentials, deployment or production timings verified.

Passed 50 focused Vitest checks, 10 backend catalogue/cache tests and two
Chromium scenarios at 375 and 1440 pixels with synthetic account data, a
temporary favourites 503 and a deliberately stalled replacement request.
The affected 23 Vitest checks were repeated after tightening the refill scope.
Focused ESLint, Ruff and the production web build passed.
