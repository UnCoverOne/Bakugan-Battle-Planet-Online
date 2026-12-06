# Direct board interaction

The live match accepts optional pointer-based hand drags. Click/tap, keyboard selection and the existing action HUD remain unchanged. No interaction is mounted in replay.

- Play card: the fitted central Hide Matrix rectangle. Energize card: the local physical Energy zone, with an 8 CSS px edge tolerance. Destinations appear only after a legal drag starts; exact hits outrank tolerance. The original slot stays in the fan and the existing physical artwork follows the pointer upright.
- Mouse/pen threshold 6 CSS px, touch threshold 9 CSS px. Pointer capture, requestAnimationFrame-coalesced visual updates and fresh hit testing on release; no HTML native drag-and-drop or new rules command.
- Release outside a legal zone returns the card in 150 ms (instant under reduced motion). Escape, lost capture, pointer cancellation, blur, hidden tab, resized viewport, disconnected source and authoritative match-version changes cancel safely. A synthetic click from a completed drag is consumed; a new press or keyboard activation is unaffected.
- Legal actions are resolved against the actual local hand and match, rechecked before submitting. Normal play delegates to the existing card-play dispatch, including payment/targets/choices; normal Energize delegates to the Energy Step action; effect Energize delegates to the existing typed hand choice. Mandatory unrelated choices, unresolved draws, coin flips, rerolls, trigger orders, terminal states and rolling presentations block drag initiation.
- The shared gameplay action submission lock prevents duplicate requests from drag/button/automatic controls. Automatic pass pauses during a drag. Existing previews are cleared and suspended while dragging. The action HUD presents rejection errors; server/engine validation remains authoritative.
- New direct actions should extend the pure intent/target registry and the shared command adapter, not add independent per-zone pointer listeners or bypass the engine.

Run `npm run test:card-drag` for focused state, geometry and integration-contract regressions. Browser testing still needs to exercise mouse, touch, stylus, overlapping hand cards, both orientations and the network rejection path.
