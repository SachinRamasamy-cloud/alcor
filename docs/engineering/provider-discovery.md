# AC-28 provider discovery

## Work order and decision

Base 28395b0, ac28/integration. L4 media boundary. Owner requests automatic availability for any anime with provider coverage. Scope local playback-enabled anime details, shared AniList query, localized controls and tests. No additional dependencies, credentials, production change, progress writes or scientific changes.

G0/G1. Existing PB-02 restricts direct sources to exact reviewed files. Live AniList metadata includes official streaming links for five other series. Use the current throttled details query for provider listings without requiring any title registration. Keep official pages distinct from raw video sources. Check exact identity, release state, HTTPS destination, duplicates, missing coverage and switching titles. Never infer episode equivalence from title text or send a user identifier. Verify with tests and local Chromium. Disable playback or revert this change to roll back. Human security review and release pending.
