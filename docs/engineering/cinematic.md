# ALCOR cinematic catalogue and dynamic playback, 28 December 2026

Work order AC-28, base 56d2a7e. Owner authorizes implementation, parallel work and source push directly to main. No deployment, hosted data writes or entitlement changes. Original catalogue identity, exact tracking, privacy, discovery and recommendation contracts remain in force.

## Scope and acceptance

1. L2 UI. Keep Inter, white surfaces and ink. Replace intro with featured artwork, adaptive glass header, five card formats, keyboard search, library views and artwork-led details. Test desktop, narrow screen, scroll hysteresis, keyboard and reduced motion, absent metadata and missing provider.
2. L2 metadata. Optional display data on browser AniList Media only. Additional reads must respect the shared queue, adult filtering and image host rules. Keep episode playback and trailers independent. Validate trailer IDs, route changes, pause and cancellation.
3. L4 playback. Accept only operator-admitted providers, released exact keys and validated destinations. Verify dynamic inventory, partial failure, duplicate/conflict handling, no source requests during browse, playback fallback and private progress isolation. Keep hosted writes off until migrations are verified. No scientific model changes.
4. Run repository build, contracts, lint, unit and browser suites and record limitations. Roll back by reverting scoped commits in reverse order and disabling playback. Human review, production clearance, live content rights, provider availability and hosted validation are distinct from source delivery.

## Parallel ownership and ADR AC-28

Isolated copies of the same main revision. Coordinator owns integration, layout, search, details, trailer, browser metadata, library, regression evidence. Home owns hero, shelves, cards and artwork palette. Player owns playback UI, merge logic and EpisodeList. Provider owns backend, resolver launcher and generated contracts. Preserve inventory and resolve routes, add optional modes to listings and server/mode to sources. Use the existing on-demand resolve bundle to avoid extra round trips and preserve old clients. No new private schema. Integrate via coordinator on main only, per owner direction.
