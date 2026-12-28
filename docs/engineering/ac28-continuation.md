# AC-28 continuation | 28 December 2026

## Work order and readiness, c1d805f

Authority: current implementation and swarm request, approval of new work, AC-28 ADR, PB-02/06, Foundation and UX writing rules. L4 overall. No permission inferred for third-party titles, deployment, hosted writes, publication or policy changes. Preserve exact tracking, canonical identity, account boundaries, science and dependencies. Local review candidate only.

G0/G1: checked HomePage, catalogue queries, account, trailer, Video.js, playback providers, launcher, OpenAPI and fixtures. One Commons episode, two encodes. Baseline in error log. Two concurrent implementation streams maximum, separate worktrees from c1d805f. Coordinator reviews and assembles on ac28/integration.

- Home L2 owns home widgets, shelf and media cards, common labels and styles. Input is the eligible anime array. Verify released artwork, accessible controls, missing data, reduced motion and preserved continue queues.
- Provider L4 owns backend playback, launcher, schema and tests. Operator-approved manifest refresh with unchanged exact route/destination policy. Listing.modes and Video.mode/server optional. Multiple titles, partial failure, duplicates, future entries, removal and no watch requests during browse. No progress lookup over network.
- Player L2 follows provider. Owns playback UI, merge and episode list. Preserve old responses, isolate incompatible episodes, select approved variants and handle failure without watched credit. Test long lists, no resolution before selection, decoding, switching and resume.
- Coordinator owns integration tests, build fixtures, details, library, and operator indexing. Keep search/sort and account state across view changes, guard stale inventory and isolate trailers. Verify browser at narrow and desktop widths, build, lint, tests, schema and diffs.

ADR AC-28-L (L4). For automatic collection admission, use a dedicated operator-owned local directory of released, authorized files with exact AniList season ID, positive regular key and UTC release date encoded by the operator. Generate the existing local manifest atomically, optionally watch for changes. No title guessing, arbitrary downloads, new service or implicit grant over other folders. Existing curated manifests remain independent. No network required. Test additions across titles, removal, invalid and duplicate entries, symlinks, unrelated files and future eligibility. Third-party automation needs an authorized feed. Local implementation authorized, independent security approval pending.

Stop on identity ambiguity, unapproved access, repeated unexplained failures or interface drift. Revert scoped commits in reverse order, stop indexer and disable playback to roll back. G3 CI, G4 independent review and G5 acceptance/release pending.
