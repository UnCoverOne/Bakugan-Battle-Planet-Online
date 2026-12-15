# Gameplay Testing Environment

The Control Center's Testing destination opens /admin/testing. The route checks the Administrator role server-side and the client verifies the same account before mounting the workspace. The Card Editor and Replay Theatre also open authenticated testing sessions.

## Isolated session foundation

The standard test constructs a standard match opening with two synthetic players and canonical starter decks in a dedicated Web Worker. Player/deck construction and every setup command use explicit seeded randomness and a logical timestamp. The production initializer and reducer perform lobby readiness, starting-player resolution and all legal BakuCore placements. Execution stops at Draw, before a human decision. No live match, lobby, Training coordinator, match store, result finalizer or account-data write is invoked by the testing runtime. The worker now retains an isolated interactive session until it is replaced, closed, or suffers a fatal transport error.

A per-account, per-tab sessionStorage record stores a validated versioned recipe, opening fingerprint, bounded command journal and assertions. The worker reconstructs engine state from those inputs. Recovery reconstructs through the worker and rejects version/fingerprint mismatches without discarding the previous record. Reset reconstructs the same seed. New test replaces recovery only after successful creation. A storage failure leaves a usable memory-only preview. Explicit discard removes only this account's test key. No writes to live/Training storage, global catalogue, server match history or ranking systems.

The shared ReplayBattlefield mounts GameScreen and the normal persistent match HUD, including both player identity regions, the phase/step tracker, logical countdown, context prompt, native action buttons and hand selection. Testing keeps its compact workspace header/footer, perspective switching, advanced commands, checkpoints and diagnostics. The same presentation-event provider receives player-scoped projected events from the isolated worker, enabling origin-aware card movement without connecting the production match store or coordinator. Replay Theatre remains a separate read-only snapshot mode. The test clock advances deterministically on accepted commands and remains stationary while paused; use **Resolve deadline** for the engine's timeout transition. No real-time timeout or production persistence is activated by the preview.

## Verification

Run npm run test:testing. The suite checks deterministic generation, reducer setup, independent clones, account-scoped recovery, malformed/stale records, worker success/failure/abort/timeout and the retirement boundary. Browser contracts exercise authenticated entry, desktop and mobile geometry, reset, perspective, recovery, old-route redirection and authorization. Existing Live, Training and Replay checks remain in CI.


## Scenario construction

Testing supports versioned declarative authored checkpoints in addition to the unchanged standard opening. Setup groups: Match, Players, Card zones, Bakugan, Hide Matrix, Effects & Batch, Randomness. The user can set turn, format, priority, starting player, zones/order, card replacements, energy orientation, characters, attachments, open state, BakuCore positions/ownership, temporary modifiers, seed and per-Bakugan roll probabilities. A deliberate checkpoint need not be reachable through legal deck construction, but it preserves 40 physical Main Deck cards per seat, three distinct Bakugan, six core slots, unique connected placement cells, valid card/attachment types and phase prerequisites. A batch is constructed by actual authoritative Action play commands, with costs and priority; cards requiring announcement/payment choices are rejected, not fabricated. Supported stable entry phases are Draw, Energize, Selection, Pre-roll, Roll targeting, Power and End Play. Use interactive execution or an exact replay checkpoint to reach transient damage, reroll, choice, trigger-order, retract and terminal states.

The setup form retains an unapplied draft until the worker accepts it. Errors keep the prior successful snapshot and recovery record. Only accepted recipes can be saved. The separate, account-scoped persistent browser library permits up to 40 saved setups, with search, duplicate, delete, export and bounded version-checked JSON import. It is not cloud-synced. Import checks shape and version; the worker checks catalogue and semantic consistency when opening. No administrator card overrides, live game state, account sync or match history are written.

Authored Power checkpoints explicitly opt into the shared Brawl scoreboard's configured-state presentation; no historical roll outcome is invented. Saved scenario identity and revision travel with active session recovery. Reopening the same launch URL restores the applied recipe; a distinct library launch opens a fresh copy. Updating a saved scenario checks the previously observed revision and offers Save a copy if another tab modified it.

The Hide Matrix inspector includes a compact spatial cell selector in addition to accessible coordinate fields; moving onto an occupied cell swaps positions. Invalid configurations retain the previously applied preview. Unapplied changes can be reverted and warn before leaving or reloading.

## Interactive execution

The single-flight test worker remains alive for the lifetime of an active session. It owns the authoritative reducer, independent logical clock, bounded command journal, revision and snapshot cache. Commands are normal production GameCommand values reconstructed through a restricted whitelist. Both synthetic players default to manual control. The shared battlefield, hand/deck interactions, rules choice validators, placement model and presentation layers remain in use; the testing-specific action panel exposes explicit controls without mounting the live GameplayClient or coordinator. Real-time timeouts are disabled; the optional Resolve deadline action explicitly runs the engine's existing timeout semantics. Recorded playback advances only through a unique existing child and pauses at forks; new commands from earlier nodes create retained branches. Every accepted step is fingerprinted. Named checkpoints refer to node IDs; the opening is node zero. All branches are verified on worker recovery. Saved scenario library records remain opening recipes, not gameplay histories. Engine faults suspend further commands and can be investigated by seeking back. Explicitly applying new setup replaces the journal after confirmation.

Limits: 160 accepted commands across all branches, 32 named checkpoints, 256 KiB serialized command journal and an eight-frame recent cache plus genesis. Recovery validates every branch; playback never manufactures decisions or rerolls. These local limits are testing-specific and do not change production rules.


## Card Editor and replay checkpoints

**Test Card** opens an unpublished printing using the draft's card properties and authored rules. The draft namespace is scoped to the isolated worker and test battlefield. Production catalogue caches and review status remain independent. **Draft presets** accepts up to four version-compatible review bundles and uses the selected printing to choose the starting rules window. Actions, Heroes, Evos and Baku-Gear start with a Power window. Evos receive a compatible Character. Flips and Flip Heroes start at the top of the defending deck during Damage. Heroes can also start in play. Characters start at Selection, or Power for a fused face. Draft presets use the same session recovery and command timeline.

In Replay Theatre, open the Event Log and select **Test from this position**. Testing starts from the selected position immediately before its next recorded command. Server imports require an administrator who can access that replay and a matching recorded command. Local imports require the archive to belong to the current administrator on the device. Playback-only versions, gaps and missing private zones are unavailable for testing. The worker starts from a clone of the verified checkpoint and preserves its player and card identities. Recovery stores the replay reference and local command journal and resolves the original checkpoint again. It requires the replay to remain available.

## Interactive AI controllers

Open **AI controllers** (bot icon) in the workspace header. Assign Manual or Cubbo Bot independently to Player 1 (A) and Player 2 (B). Selecting the first bot engages automatic execution; assigning both seats enables a visible AI-vs-AI match. Pause AI cancels any unsubmitted plan and returns manual access; Resume AI continues, and Step AI executes at most one command while paused. Either perspective can be inspected independently of its controller. A command already submitted to the reducer may finish when paused.

The worker selects decisions using the Training planner and the existing deterministic simulation transition policy. It never submits a player command on behalf of a manual seat. AI commands enter the same revision-checked, validated journal and logical clock as manual commands, so they produce normal presentation events, respect breakpoints and survive replay and recovery. No live match, Training coordinator, real-time timeout or account-data write is introduced.

Automatic execution waits for presentation blocking and stops at faults, rejected or missing decisions, completed series and journal limits. If no controlled seat can act, it waits until the timeline revision changes instead of polling. Seeking, timeline playback, opening setup or diagnostics and resetting pause the AI. Restored or replaced sessions default to manual controllers: assignments are deliberately ephemeral, not part of saved recipes or deterministic recovery. The journal retains accepted AI commands as ordinary player commands.

## Advanced diagnostics

**AI** inspects a selected player's next decision using the Training planner and the test's logical clock. It shows the chosen command, tactical path, candidate scores, unavailable and reserved alternatives, and planner work. The separate simulation worker starts from the test opening and runs both seats with deterministic per-run seeds. Each batch supports up to 12 runs and 600 commands per run. It reports wins, logical duration, wall time, illegal attempts, stalls, decision failures, engine faults and command limits. Stop terminates the simulation worker, and the interactive timeline stays at its current step.

**Presentation** records the battlefield's actual semantic events, motion lifecycle, audio cue outcomes, cancellation and cleanup. Engine events appear for the selected timeline step. Use the existing playback speed control and the presentation controls for preview width, reduced motion and pause. The recording keeps the latest 160 observations for the active session.

**Assertions** attach typed expectations to the opening or any recorded branch step. Check all evaluates them against verified worker snapshots. The fixture export includes the versioned recipe, seed, drafts, assertions and command journal. Review drafts and optionally included private replay checkpoints before sharing a fixture. A replay reference can also use its authorized checkpoint from a separate file.

Run an exported fixture with `npm run test:regression -- gameplay-regression.json`. If it needs a separate replay checkpoint, pass the checkpoint JSON as the second file. Place an exported test scaffold in `tests/` and run it with `node --import tsx --test tests/gameplay-regression.test.ts`.

## Retirement and verification

The former screen lab bookmarks redirect to the Testing tab and the gameplay workspace respectively. A Card Editor or Replay Theatre handoff stays available in the originating tab until the worker opens it and session recovery is saved. Subsequent visits to the same URL resume the recovered test. The testing worker loads the Training decision planner only for AI inspection, interactive AI execution or simulation.

Run `npm run test:testing` for the worker and isolation checks and `npm run bundle:budget` after a production build. With the local Control Center fixture installed, run `npm run test:visual -- tests/visual/testing-environment.spec.ts` to exercise the workspace from mobile through ultrawide.
