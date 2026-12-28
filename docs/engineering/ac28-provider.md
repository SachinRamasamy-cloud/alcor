# AC-28 provider | 2026-12-28

L4 work order, base c1d805f, ac28/provider. AC-28 ADR and PB-02 govern. Extend
only the development/test Anivexa mapping loader, launcher and existing response
types. Use the existing operator-approved JSON array as an inventory feed. An
operator or authorized exporter atomically replaces the whole file on the same
filesystem. No new network destination, identity inference, entitlement,
dependency, migration, tracking change, or release. Local JSON also refreshes on each request. Add assets before publishing rows.
Unchanged local episodes retain tokens across valid refreshes. Malformed or
missing manifests disable playback until corrected. A provider network outage
does not affect local files. Already delivered remote URLs or in-flight requests
cannot be recalled. Configuration paths still require a restart. Keep both processes pointed at the same private file.

Acceptance requires newly added titles and keys visible on the next inventory
request without restart, matching sub/dub variants grouped by exact episode,
optional modes on listings and server/mode on each remote video, no watch calls
during browse, partial availability, and no stale access after invalidation.
Recheck identity, release and exact destinations on resolve. No upstream lookup
on progress. Test via synthetic resolver responses, launcher fixtures, existing
playback regressions, lint and generated contract comparison. Stop for policy or
interface expansion. Roll back by disabling playback, stopping the launcher and
reverting this change. Independent review and release pending.

## Verification record

Windows, Python 3.12, Node 24. Baseline 22 passed. New reload regressions
reproduced both stale inventories before the fix. From backend with PYTHONPATH
pointing at backend, python -m pytest -q tests/test_playback.py tests/test_anivexa.py
tests/test_playback_db.py -rs passed 25 with one disposable database skip.
Ruff check and format --check passed on playback and changed tests.
Regenerated with python ../scripts/export_openapi.py and openapi-typescript,
compared create_api().openapi() to JSON (equal). node --check passed on launcher.
A temporary loopback fixture worker returned 404/200/404/503/404 for absent,
admitted, future, invalid and removed mappings. No new live provider rights or
coverage established. Source candidate only, independent approval pending.
