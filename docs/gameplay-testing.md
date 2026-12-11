# Gameplay Testing Environment — Stage 1

The Control Center's Testing destination opens /admin/testing. The route checks the Administrator role server-side and the client verifies the same account before mounting the workspace. The former /game-screen-lab entry redirects; its active-match polling implementation is retired. The Card Editor's authenticated draft handoff remains separate until Stage 5.

## Isolated session foundation

Stage 1 constructs a standard match opening with two synthetic players and canonical starter decks in a dedicated Web Worker. Player/deck construction and every setup command use explicit seeded randomness and a logical timestamp. The production initializer and reducer perform lobby readiness, starting-player resolution and all legal BakuCore placements. Execution stops at Draw, before a human decision. No live match, lobby, Training coordinator, match store, result finalizer or account-data write is invoked by the testing runtime. The worker handles one bounded request, returns a cloned snapshot and is terminated on success, failure, timeout or navigation; interactive worker command ownership is added in Stage 3.

A per-account, per-tab sessionStorage record stores only a validated versioned recipe and the existing replay state fingerprint, not arbitrary serialized engine state. Recovery reconstructs through the worker and rejects version/fingerprint mismatches without discarding the previous record. Reset reconstructs the same seed. New test replaces recovery only after successful creation. A storage failure leaves a usable memory-only preview. Explicit discard removes only this account's test key. No writes to live/Training storage, global catalogue, server match history or ranking systems.

The shared read-only ReplayBattlefield mounts GameScreen and existing presentation layers with a Test progression label and an explicit container layout. The workspace reserves compact header/footer bands, supports switching perspectives and uses the existing theme tokens. No new gameplay renderer or match coordinator is introduced. Stage 3 will extend shared presentation with real command handlers, playback, and state ownership; Stage 2 introduces setup panels and the scenario library. Draft execution, replay import, advanced diagnostics and automated assertions remain subsequent stages. Stage 1 does not claim to test draft rules or play a match interactively.

## Verification

Run npm run test:testing. The suite checks deterministic generation, reducer setup, independent clones, account-scoped recovery, malformed/stale records, worker success/failure/abort/timeout and the retirement boundary. Browser contracts exercise authenticated entry, desktop and mobile geometry, reset, perspective, recovery, old-route redirection and authorization. Existing Live, Training and Replay checks remain in CI.

The seven-column Control Center navigation has explicit cascade precedence over the shared five-column Compendium grid; browser tests verify the actual rendered row at all viewport sizes. The first CI pass verified the unit suite, server denial at all four viewports, and existing focused gameplay/authoring suites; the authenticated browser contract exposed this grid specificity issue before launching the workspace.
