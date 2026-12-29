# Catalogue and playback performance

## Scope and acceptance

The baseline is 565fea9581b65691a1d969d77d8ccf5c540d51fe. L2 catalogue work covers fixed public requests and poster priorities. L3 playback work covers concurrent provider selection, fallback and progress ordering. The UI, media identities, origin checks, provider approval, account isolation, release rules and progress version checks must remain intact. The three worktrees separated catalogue transport, playback discovery and player changes. The integrator owns public page wiring, cache transport, browser checks and publication.

## Operation

- Fixed public homepage queries combine popular anime, manga, genres, highlights and applicable discovery shelves. Incomplete shelves retain their independent queries. A failed combined query can fall back to the original smaller query. Quota and approval errors propagate.
- IndexedDB stores up to eight fixed public windows. Entries read in minute five trigger a background refresh for the next read. Expired entries are ignored and pruned on access or write. Search terms, visited details, personal filters, recommendations and signed sources stay out of that cache.
- The optional shared homepage transport uses GET /api/v1/public/home-batch?expanded=true or false. Set VITE_SHARED_HOME_CACHE=true at frontend build time only for deployments approved for shared provider caching. The API requires anilist_use_approved, uses the existing Redis connection and only sends server-defined queries. The two variants expire after 120 seconds. The browser falls back to direct discovery on failure or after 1.2 seconds. Leave the switch unset to keep the default browser-first deployment.
- The native worker caches up to 32 title inventories for five minutes and shares in-flight reads. Restart the worker with the updated scripts. Trusted browser origins using all-provider discovery can receive the first validated video while others finish. The player requests /playback/resolve?complete=true once for pending alternatives. Only active requests share source work. A refresh after completion can repeat the upstream lookup. Manual selection takes precedence over automatic failover.
- Metadata for the entire episode list includes subsequent episodes. Stream resolution overlaps that query. Attachment waits for exact episode and release checks. The player can initialize before history returns. Late progress cannot move an active viewer or overwrite a later position. In data-saving mode and on 2G, preload remains metadata-only.

## Controlled verification

Three runs per revision in Chromium 138, times in milliseconds. These measure components under controlled delays. They do not predict production latency.

| Measurement | Before | After | Median before → after |
| --- | --- | --- | --- |
| First 12 posters | 625, 525, 247 | 252, 338, 291 | 525 → 291 |
| 72 posters | 4899, 5006, 5005 | 595, 660, 722 | 5005 → 660 |
| Resolver | 632, 641, 627 | 77, 94, 76 | 632 → 77 |
| Resolver through local first frame | 931, 759, 742 | 170, 189, 122 | 759 → 170 |

The card harness rendered the real MediaGrid with motion disabled, 12 popular anime followed by 12 from each of five discovery shelves. AniList responses had an 80 ms delay and synthetic metadata. Local SVG fixtures replaced CDN images. The timer stopped after image completion and the next animation frame. Cold GraphQL calls fell from three to one. Reloads used IndexedDB with zero calls and took 516, 569 and 537 ms for 72 posters.

The video harness used the real Python resolver with two mock providers taking 50 and 600 ms, 20 ms successful probes, then played a generated 320 × 180 WebM through a native video element. The first-frame measurement ended at requestVideoFrameCallback. It excludes actual provider delivery, authentication, Video.js and HLS buffering. Separate React tests used a mocked Video.js constructor and covered late history, source switching and metadata gating.

## Test and release record

Targeted checks cover the AniList adapter, cache rules, homepage batching, inventory eviction, resolver races, playback and history. Use the repository CI for the complete pinned build and browser suite. Full application, live Redis, production provider timing, visual comparison and operator acceptance remain pending.

The Git HTTPS checkout failed with certificate and authentication errors. The integration used GitHub file and Git tree operations pinned to the original commit. Offline package installation lacked registry metadata, so isolated tests used cached dependencies. The default Chromium launcher was missing its binary. The available headless Chromium executable ran the fixtures. The first image test attempted decoding before lazy loading began. Waiting for image completion and checking natural width fixed the harness.
