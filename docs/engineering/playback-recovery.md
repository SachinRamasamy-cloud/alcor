# Playback recovery • 30 December 2026

## Contract and rollout

L3 playback change. Use native Anivexa inventory as the source of playable episodes with the existing all-provider manifest. Metadata can describe episodes without granting playback. Keep release, title, mode, account and origin checks. Preserve player controls and styling. Separate worker, backend and watch-page work was integrated against ccc3b20. No database migration.

Deploy the worker, API and frontend together. The first inventory can carry X-Alcor-Pending. The client makes a single completion read and retains useful results if it fails. Watch URLs are shared only while in flight in Alcor. The pinned upstream worker has separate caching and may continue work after cancellation. A 30-second cooldown deprioritizes repeatedly failing providers without removing the only match for an audio mode. A browser may still reject the response or its segments.

The default active startup budget is 36 seconds. VITE_PLAYBACK_STARTUP_MS accepts 500–60000 milliseconds. A stalled player has eight seconds before automatic fallback. Each compatible URL is tried once per attempt. Explicit server choices stay selected. Waiting for a user gesture pauses the timer. Manual retry starts a fresh session. Revert this commit and restore the previous builds together if failure rates increase. Human acceptance and production rollout remain pending.

## Verification

The production frontend built. 272 backend tests passed with 52 integration tests deselected. 18 worker tests and 28 focused frontend tests passed. The full frontend run was red. The same 16 failures in recommendations, catalogue, browse, home widgets and pagination reproduced against the baseline. The mapping test that initially failed after the fake-clock test passed on rerun after isolating test order.

The same local Chromium test held the first video request open. The baseline still had readyState 0 after 15 seconds. The candidate switched to the FFmpeg WebM backup, decoded multiple frames and advanced playback with one resolve. Its 13.2-second wall time includes navigation, test setup, the eight-second wait and assertions. Separate DASH playback and seeking, retry, same-language fallback and delayed alternatives passed. These controls use generated test patterns.

## Live guest episode 1 checks

Local browser builds used the same deployed Alcor backend through a development proxy. This compares frontend behavior only. The candidate run preceded a final cancellation guard for development remounts. The deployed backend lacked the new shared mapping endpoint and returned 404, exercising the direct metadata fallback. A separate local run of both changed services was interrupted by blocked provider destinations. Some deployed-site media requests failed before decoding. Automatic safety review rejected untrusted third-party destinations. The restricted comparison blocked third-party video hosts and did not measure live time to first frame.

Times below show seconds from navigation to a nonempty episode response. A dash means no usable timing. Images were disabled. Paired runs used two pages with some serial retries after Chromium crashed. Browser, service cache and network variability were uncontrolled. Single observations cannot establish a production speed improvement.

| Anime (AniList ID) | Previous (s) | Candidate (s) |
|---|---:|---:|
| Naruto (20) | 22.937 | 15.416 |
| The Detective Is Already Dead S2 (152677) | 21.862 | 17.112 |
| The World’s Strongest Witch (211778) | 15.734 | 6.444 |
| Death Note (1535) | 8.245 | 9.199 |
| One Piece (21) | 18.152 | 14.078 |
| Attack on Titan (16498) | 17.49 | 19.151 |
| Frieren (154587) | 18.257 | 18.244 |
| Cowboy Bebop (1) | 16.749 | 11.884 |
| Fullmetal Alchemist Brotherhood (5114) | 19.356 | 8.996 |
| Jujutsu Kaisen (113415) | 17.339 | 21.408 |
| Paired median (10) | 17.821 | 14.747 |

The candidate returned episode lists sooner in 7 of 10 matched cases. These are the first successful inventory responses, including reruns for missing observations. The Jujutsu Kaisen baseline retry requested inventory only. No live video first frame was verified in either build. The 14 focused browser cases passed across serial runs including a retry after a desktop browser crash.
