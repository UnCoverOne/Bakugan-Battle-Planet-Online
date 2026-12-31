# Magnetic roll presentation

The approved Magnetic Impact treatment uses the existing authoritative roll outcomes, Hide Matrix coordinates, faction/ownership colours and actual held-Core art. It adds no physics, game commands, dependencies or independent animation clocks.

## Choreography at 1x

| Beat | Time |
| --- | ---: |
| Target brackets lock | 0–200 ms |
| Primary travel and contact | 200–833 ms |
| Secondary contact (Double Core or yielded secondary) | 1000 ms, when applicable |
| Result panel begins | 1050 ms (1217 ms with secondary contact) |
| Panel entrance | 300 ms |
| Readable result hold | 4000 ms |
| Trail decay from each contact | 1000 ms |
| Magnetic shockwave decay | 717 ms |
| Core transfer | 750 ms (117 lift, 500 travel, 133 snap) |
| Panel exit | 167 ms, overlapping transfer; after hold for no-Core result |

The tapered SVG ribbon follows the stored quadratic path and optional secondary leg. It retains up to 92% of the trajectory (or the full short path) and fades continuously; effective faction colours are distributed along the ribbon with a transparent tail. Each actual capture has a hexagonal pulse and a brief physical Core lift. Misses use a weaker circular pulse without a capture flash; primary collisions are deduplicated and yielded secondaries accent the contested cell without inventing a capture or path. Only current reroll participants are animated. Dual-faction colours come from the existing effective faction and ownership tokens. Audio uses the existing mixer and is scheduled at the same contact/transfer beats.

A single non-interactive scrim inside the gameplay surface darkens board art to a maximum of 16%, below the trail and transfer and outside HUD/result layers. It releases during early results; early dismissal with transfer fades the remaining emphasis during the panel exit. Reduced motion skips launch, impact and transfer, immediately exposes results for four seconds with static 8% board emphasis.

## Ownership and maintenance

- `rollMagneticMotion.ts`: timing, contact plan, pure visual curves and sampled geometry.
- `RollMagneticLayer.tsx`: SVG ribbon and pulses, battlefield-local emphasis, captured artwork pose. No timer or DOM trajectory queries.
- `bakuCorePresentationState.ts` and `BakuCorePresentation.tsx`: the shared phase clock, local dismissal, retained resolved snapshot, recovery and settlement. Recovery records use v3 keys; earlier timing records are not replayed.
- `presentationEvents.ts` / `presentationDefinitions.ts`: semantic contact beats and audio schedule; only the shared MotionRuntime owns time and blocking resources.
- `RollResultLayer.tsx`: non-modal, HUD-safe measured placement and shared-clock entrance/exit. Resize observers keep paused replay geometry valid. Dismissal is viewer-local, available after 250 ms via click/tap or Escape, never through a Skip button; it preserves any transfer. Chat and Event Log remain available.
- `BakuCoreLayer.tsx`: measured transfer to the exact final fan slot. Current attachments determine actual destination and hidden-Core leases; no extra copies remain after settlement.

No-Core results settle without transfer. Early dismissal without a Core settles immediately. Replay seeking displays settled snapshots; adjacent playback uses the same presentation and respects playback rate. Existing game rules, deadlines, match state and faction palette are unchanged. Authoritative action deadlines continue during the visual presentation.

Run `npm run test:rolling-presentation`, `npm run test:gameplay-animation` and the existing preview and browser CI suites. Visual review should cover single/dual faction, every deviation, both misses, primary and secondary collisions, rerolls, live/replay, compact and wide board layouts, refresh, dismissal and reduced motion.


## Reliability contract

Training human and AI roll commands publish independently through the shared match store. Online roll commands use the authenticated command transport and idempotent retry path. Public command completion receipts include the resolved roll identity when it changes; a scoped forward receipt or a previously observed active roll decision can establish continuity through coalesced snapshots. Unrelated gaps and replay seeks do not synthesize historical animations.

A roll retains its resolved snapshot, logical time checkpoint, and blocking lease across viewport or visibility interruptions. Legacy recovery records remain readable. Ordinary competing feedback cannot replace a protected roll. Automated draw, passing, phase advancement and Training AI wait for the active roll; Testing perspective changes are temporarily locked while a blocking presentation runs. Existing deadlines and explicit result dismissal are unchanged.
