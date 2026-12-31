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


## Paused-state administrator interventions

The workspace header provides **Edit current state** once scenario execution and timeline playback are paused. Opening the editor pauses the optional AI controller as well; the same single-flight worker serializes all interventions and normal game commands. An Administrator can stage multiple edits, inspect the staged operation summary and apply them atomically. Rejected edits leave the current snapshot, revision, history and recovery unchanged. Edits are allowed at ordinary and transient phases, including damage, reroll, Batch/trigger resolution, and pending card choices, except when the engine is already suspended by a fault (seek to an earlier healthy frame). The existing **Scenario setup** is unchanged and still deliberately starts a new opening.

The guided sections control turn/phase/priority, both players' Energy and selected Bakugan, ordered physical card zones and replacement printings, Bakugan statistics, Character choices and independent temporary adjustments, and BakuCore catalogue printings, cells and attachments. The **Advanced** section exposes bounded JSON values for a restricted list of match, player, Bakugan and rules-runtime fields, including pending choices, trigger orders, Batch objects, deferred effects, ongoing modifiers, and randomness-relevant roll data. Advanced input uses physical instance IDs and the engine's existing state schema. The editor does not accept arbitrary executable code, engine metadata, account identifiers, version changes or whole-match replacements. Changes that would invalidate basic physical identities, card conservation, attachments, selected Bakugan, priorities or runtime budgets are rejected. An authored state is not guaranteed to be reachable from ordinary gameplay; invalid decisions still receive normal reducer rejection when testing resumes.

Interventions are **testing-only** timeline nodes with a bounded sequence of normalized operations, a label, a system actor and a resulting fingerprint. They are deterministic and replayed from the original opening for recovery, branching, checkpoints, diagnostics and exported regressions. Legacy schema-1 command histories remain readable; new histories use schema 2 to identify intervention nodes explicitly. Physical card, Bakugan and Core instance identities persist across interventions; card movement keeps order and Energy orientation by card ID. Both the AI and live reducer still receive only their existing, validated production GameCommands. No live match/Training writes are performed by the intervention runtime.

Run `npm run test:testing` for normalization, branching, deterministic recovery, safety/atomicity and isolation checks, then the project's TypeScript, lint, build and browser suites before deployment.

### Visual Current State intervention workspace

The **Edit current state** command opens a responsive testing-only dialog over the paused battlefield. Its sections are **Match**, **Players**, **Cards**, **Bakugan**, **Hide Matrix**, **Effects**, and **Advanced**. The first six sections provide visual, context-aware controls; Advanced is an allow-listed JSON inspector for diagnostic fields that have no stable form control. The editor uses the shared `--bb-*` design tokens, exposes an accessible section navigator, and keeps the intervention label and Apply action in a persistent footer. On narrow devices its layout becomes a full-width sheet with horizontal navigation and a compact change review.

Card zones show actual printing artwork and physical card order. Pick a printing or open the existing catalogue picker to add or replace cards, move/reorder by destination and index, drag a card to reorder or drop it on a zone tab, duplicate or remove an instance, and clear a zone after confirmation. Attached Evolution and Baku-Gear stacks are scoped to a specific Bakugan. The player panel offers direct zone navigation and controls for floating Energy, selection, and turn flags. The Bakugan panel offers Character selection, open/fused state, roll probabilities, attachments, and independent Administrator stat adjustments. The Hide Matrix uses the shared axial cell coordinates: select a numbered Core, enable **Place selected Core**, then choose the target hex; moving into an occupied hex swaps both Core positions. Printing and holder selections are available in the inspector. Effects exposes queued Batch objects and trigger-order requests with staged removal, the pending choice source, and navigation to the validated JSON inspector.

All controls edit a local **draft intervention**, never the current engine state directly. The draft is previewed with the same deterministic testing reducer as the worker's atomic apply path, so invalid placements, unsupported card types and broken references appear as errors **before** Apply is enabled. Repeated changes to the same scalar field are consolidated; the review shows each operation and supports per-operation removal, Undo last, and Clear. One intervention allows up to 32 operations. Changes remain draft-only until the user applies them, creating a new timeline branch; Escape, Close or backdrop dismissal ask before discarding a dirty draft. The review remains usable with keyboard navigation, and the dialog restores focus when dismissed. Live and Training state remain isolated.

The battlefield context menu retains intentional **Apply now** shortcuts for single immediate operations; all **Edit…** actions enter the staged workspace with the clicked physical card, zone, Bakugan, or Core preselected. Use **Apply now** when one atomic action is sufficient, and the full editor when changes should be previewed and reviewed as a group. No intervention executes ordinary game actions or card triggers.

Regression coverage includes `tests/testing-state-editor-draft.test.ts` (field consolidation, preview immutability and invalid-draft rollback) and `tests/visual/testing-environment.spec.ts` (dialog navigation, staging, branch application and recovery). Run `npm run test:testing` followed by the focused browser tests; TypeScript, lint and build run in continuous integration.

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


## Contextual test-state editing and visual catalogue selection

Paused administrator testing matches support a testing-only right-click menu on battlefield elements. The menu exposes card duplication, removal, zone clearing, Bakugan opening/closing and access to focused state editing, card catalogue selection, gameplay actions and timeline. Right-clicking an empty field offers the general tools. Left-click and drag-and-drop gameplay interactions are unchanged, and the browser context menu remains available outside the test battlefield.

The State Editor can stage **add-card**, **remove-card**, **duplicate-card**, **clear-zone**, **replace-card** and **move-card** interventions. The Add/Replace catalogue picker reuses the Compendium's CardsGallery, filtering and collector sorting. Add mode supports multiple printings with independently adjustable quantities and preserves selections across pagination and filters. Replacement is single-selection. Context entry points preselect the relevant player, card or zone; Bakugan menus can open the Evolution/Baku-Gear picker directly. Changes are staged and applied as a bounded atomic intervention (up to 32 individual edits); they never trigger ordinary play, payment or card effects.

New physical instances receive unique deterministic IDs derived from the match and parent frame version to preserve replay fingerprints. Removed cards are cleaned from energy-orientation and revealed/deck metadata where applicable; pending Batch references reject unsafe removal. The engine reconciles deck counts, enforces zone compatibility, retained Bakugan/Core identities and snapshot limits, and records successful interventions in the existing verified testing timeline. Deck-building limits are not applied to these test-only card changes. Existing Live, Training, Replay and other player interfaces do not expose these administrator controls.

To verify: `npm run test:testing` for interventions, isolation and replay reconstruction; `npm run lint` and `npx tsc --noEmit` for UI types; `npm run test:visual -- tests/visual/testing-environment.spec.ts` with the authenticated browser test fixture for visual context interaction.

## Session-owned decision presentation and recovery

The shared decision HUD is scoped to the mounted gameplay session (live/Training or snapshot). The store publishes only semantic revisions and ignores callback-only parent renders. Callbacks always delegate to the latest committed decision handler; unmount cleanup cannot clear a newer publisher's choice. Snapshot perspective changes and nonlinear timeline seeks rotate the presentation scope, invalidating stale callbacks without changing the engine or replay journal.

Testing board commands reject ignored, locked, obsolete or rejected submissions instead of treating them as successful. The isolated worker still owns execution and validation, with its single-flight lease intact. A presentation error pauses playback and AI, exposes the message in Diagnostics and keeps the accepted worker state and timeline mounted. Retry battlefield rebuilds presentation only; seeking to a valid checkpoint also recovers the presentation without replaying a command automatically.

The visual regression for Fixation exercises an authored resolution-time Bakugan choice, both priority passes, seat switching, confirmation and restoring the pending choice by seeking back. The decision-store tests exercise notification deduplication, publisher ownership and independent session scopes.


### Priority and Batch resolution contract

The rules engine and all interaction adapters use `lib/priority-eligibility.ts`
for ordinary priority, start-of-game and Energize Batch-only windows, and Reset
resolution. Passing priority is not permission to play cards: the latter is
limited to regular priority windows. Energize decisions remain independent
until both seats finish. Outstanding Draw, choice, coin flip, reroll, trigger
order, and effect-card-play continuations block ordinary passing.

The Testing HUD uses the regular gameplay action model, while deterministic
simulation, Training AI readiness/planning/recovery, and deadline recovery use
the same window predicate. A paid self-Energize trigger retains its existing
resolution/Draw continuation; the step finishes only when both decisions and
all Batch interactions are complete. A timeout chooses the outstanding
Energize seat rather than repeatedly waiting on an already-completed seat.

The existing State diagnostics' **Batch and choices** section exposes the
classified priority window, current effect, expected next action, and detected
orphaned resolution references. Interventions that introduce those orphaned
references are rejected rather than silently deleting pending effects.

Regression coverage exercises the five SV self-Energize triggers, the native
HUD/AI/recovery passes, timeout and Draw continuation, and a browser checkpoint
at the Aquocrawler priority window. Other mechanics sharing these windows use
the same eligibility contract; this does not add new card-specific exceptions
or new priority windows to the underlying game rules.
