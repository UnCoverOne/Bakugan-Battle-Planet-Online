# Application-wide persistent lobby integration

The persistent lobby service is the active architecture. Authentication selects one identity; there is no guest adoption or membership reconciliation. The application-wide provider verifies membership, renews it every 12 seconds, and aborts stale requests on identity changes. Navigation and disconnecting a game do not leave a lobby. An active series must terminate before an empty lobby can close.

Online controller claims and Training checkpoints are authorized against the active membership. Non-final games return to the lobby; terminal series results are recovered independently of continued membership.

See [system-state architecture](system-state-architecture.md), [terminal series results](terminal-series-results.md), [lobby communication](lobby-chat.md), and [lobby presentation](lobby-presentation.md). Historical cutover documents describe the earlier migration phases, not an active feature flag.

Training checkpoints are revision-checked. The last confirmed server checkpoint remains the recovery point. Historical local replay journals are not reconstructed across devices.

Full build, browser, multi-device and Cloudflare validation are required before release.
