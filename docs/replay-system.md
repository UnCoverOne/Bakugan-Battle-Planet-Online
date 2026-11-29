# Match records and replay system

## Player experience

The Match Records screen shows the latest ten records, newest first, before mode filtering. All, Training, Casual (including legacy online), and Ranked are the only tabs. Opening a record displays its details; a separate playback shortcut launches the read-only replay. The full account history ledger remains independent of the visible limit. The replay viewer uses the same compact header and bottom control bar at all viewport sizes. Both recorded participant names and the completed state score are displayed in battlefield-perspective order; the viewer account is never substituted for a participant. The collapsible event log follows playback and supports direct seeking. First/previous/play/next/last, 0.5–4× speed, scrubber and major markers remain visible on every screen. Escape closes the log first or returns to records; Space toggles playback; Left/Right step; Home/End jump when no interactive control has focus.

Legacy records still open their chronological event log. A missing local archive or incompatible build produces a specific recovery message rather than a broken board.

## Storage model

| Data | Storage | Retention |
| --- | --- | --- |
| Online replay payload | `match_replays` | While at least one retained participant points to it |
| Player record + perspective | `match_replay_participants` | Latest 10 per user |
| Lifetime idempotency ledger | `match_stat_events` | Account lifetime |
| Lifetime totals | `account_match_stats` | Account lifetime |
| Training replay payload | Browser IndexedDB | Latest 10 on that device |
| Legacy event log | Existing history record | Latest 10 during migration |

The online payload is shared: a two-player match does not store two copies. Participant authorization is checked before reconstruction, and the response contains only the caller's projected states.

## Completion flow

1. The match reducer records every accepted command in `__engine.replay`.
2. A completed series creates a compact archive and final digest.
3. D1 atomically inserts the shared replay, participant summaries, idempotent stat events, recomputed lifetime totals, retention deletes, and orphan cleanup.
4. The player-facing summary synchronizes through existing account data, capped at ten.
5. Replay loading checks ownership and the exact version profile, reconstructs and verifies the match, projects hidden information, then sends the first frame plus deltas.

Durable Object alarms use the same reducer, command receipt, event store, and archive path as HTTP actions. Timer and disconnect outcomes are therefore replayable instead of becoming unexplained snapshot mutations.

## Rollout

Migration `0005_replay_archive.sql` is additive. Existing match and history tables remain readable. New records use schema version 3 and identify `server`, `local`, or `legacy` replay storage. Deploy the D1 migration before the Worker. No destructive backfill is required; old log-only records age out naturally as the latest-ten window fills.

Operational checks:

- monitor replay reconstruction failures by replay ID and recorded version profile;
- compare stored archive bytes with the previous snapshot/log footprint;
- track replay load latency and payload size;
- verify participant retention never exceeds ten;
- verify orphan replay cleanup and stat-event growth during scheduled maintenance.

## Records and replay routes

`/profile/records` is the canonical list. `/profile/records/[id]` opens match information; `/profile/records/[id]/replay` opens playback. `?mode=training|casual|ranked` persists the selected tab. Legacy `/history/[id]` redirects to playback; `/history` redirects to records. Replay availability uses participant summaries and local archive keys/sealed journal checks without compiling replays. A stale record flag is not an availability guarantee. Missing data is distinguished from verification failure; the existing replay API remains authoritative for access. Historical logs without full state cannot establish both participant names, so missing names are labelled unknown rather than using the current viewer's name. No changes to replay authorization, storage retention or reconstruction are made.

New result records store score in the player's perspective order. Existing stored scores are displayed as recorded, not silently rewritten. The catalogue removes the unused legacy HistoryScreen and its dedicated CSS, while the history API continues to preserve full statistics data. The viewer's authorization remains participant-scoped wherever the existing replay endpoint requires it; the neutral header does not grant access to private recordings.
