# Online match latency and synchronization

## Transport and authority

The existing MatchRoom Durable Object coordinates both seats. The server sends an explicit `capabilities` frame when the socket opens; until that frame arrives, the client uses HTTP immediately so a partially deployed or older Worker cannot add a five-second timeout to gameplay. Connected match clients submit versioned commands over their existing authenticated `bbp-match-v1` socket. The object rechecks the currently claimed controller and its managed lobby membership before dispatching every command into the *same* authenticated command handler, rule reducer and D1 persistence used by HTTP.

An accepted write is persisted to D1 **before** its projection is broadcast. The handler hands the committed full state back to the coordinator using a request-scoped asynchronous context, avoiding the extra D1 state read after every action. HTTP remains the recovery transport. A stable, per-action `commandId` is reused for every retry so a lost acknowledgement cannot execute an action twice.

Snapshots and compact patches are always derived from the separately redacted per-player view; no server-internal engine metadata or opponent private cards are transmitted. Patches are sent only when versions are consecutive and the encoded patch is at least 20% smaller than the full snapshot. Other transitions use a full snapshot. A version gap, invalid patch or reconnection triggers a full authoritative snapshot; no local action is predicted.

The live socket and public HTTP entrypoints share schema validation, D1 rate limiting and D1-backed replay receipts. The public Worker strips all internal coordinator, seat and compact-receipt markers before any external request reaches the route. An internal socket command receives a minimal receipt, avoiding redundant seat-projection and full-response serialization. Active controller, lobby membership and unexpired/non-banned session are checked in one fresh D1 query per socket command and broadcast recipient; no cross-command authorization cache is used. Managed presence is also hydrated in one query. A cheap deadline eligibility check skips rules-engine work when no timer can resolve. D1 persistence reuses serialized state text for periodic snapshots without altering the atomic write or replay history.

On a duplicate command retry, MatchRoom compares the last completely published version with its snapshot and, if necessary, reads the committed D1 state and republishes it. This recovers a successful D1 commit whose earlier broadcast was interrupted. Publication is only marked complete after recipient delivery attempts and required series finalization. HTTP fallback still returns the complete seat-redacted state.

## Latency measurement

A browser `bbp-match-latency` event is emitted for each accepted action acknowledgement, with `detail.commandId` for correlation, and `detail.transport` (`websocket` or `http`), `detail.elapsedMs` (monotonic client input-to-ack), `detail.serverMs` (including Durable Object queue and authorization) and `detail.serverPhases` (queue, auth, handler, publication, receipt), when available. The Worker logs the same aggregate phase timings as `match_realtime_latency`. None of these timings include card or account data.

Both clients emit `bbp-match-state-applied` when an authoritative state or patch publishes to the client store. Its payload contains `commandId`, `version`, `frameType`, monotonic `receivedAt`/`appliedAt` and `frameChars`. The additional `bbp-match-frame-ready` event records `frameReadyAt` after two visible animation frames, only if the same version remains current. This is a **render/paint proxy**, not proof of actual pixels presented by the display. Correlate the same command ID across two browser sessions to measure each screen's response; calibrate clock offsets before comparing timestamps. All events are transient browser events, not uploads of private match state.

Run `node --import tsx scripts/benchmark-match-realtime.mts` to profile synthetic projected state sizes and patch generation without network latency. Run `node --import tsx scripts/benchmark-match-persistence.mts` for serialization-only costs of periodic D1 snapshots; its numbers do not include D1 network latency. Run `node --import tsx --test tests/match-realtime-performance.test.ts` to validate versioning, privacy, integrity and the fallback wiring.

For real-world comparisons, capture matching-action input and both players' publication times in two authenticated browsers on representative networks, both before and after deployment. Record p50/p95 client acknowledgement, p50/p95 remote visual update, payload size, D1 query count, DO CPU duration and disconnect recovery. Target under 500 ms p95 action-to-both-screens on low-latency networks, **not** a guaranteed result. Browser/server clocks cannot be compared directly without offset calibration.

## Recovery, rollout and rollback

1. Deploy and verify both match controllers can connect over `/api/game/socket`.
2. Run casual and Ranked series in two independent authenticated browsers: turns, card choices, simultaneous commands, reconnects, version gaps, exhausted deadlines, series completion, privacy and settlement.
3. Disable the WebSocket in browser DevTools. Every action must still use the same HTTP handler and command receipts.
4. Force a missing/misordered patch and verify the client requests an authoritative full state.
5. Review the browser event distribution and Worker metrics against a prior deployment.

For rollback, redeploy the last known-good Worker and frontend together. No new D1 migration or schema changes are required. Old clients and HTTP still use the existing endpoint and full state protocol, with the new socket command messages ignored safely by old code. Preserving command receipts and authoritative D1 records keeps replay and ranked settlement compatible.

### Security invariants

- The browser is never authoritative for game results, match versions or opponent-private state.
- All actions require a live claimed controller and authorized managed-lobby seat.
- Every successful command is committed to D1 before publication.
- Duplicate command IDs are checked against persisted receipts.
- Sockets are closed when the controller is replaced; reconnect and HTTP snapshot recovery are supported.
- Failed or stale patch application never silently advances the local state.


## Follow-up verification and deployment gates

Before claiming a production latency improvement, compare the same command types on both players' actual browsers and collect p50, p95 and p99 for acknowledgements and both-seat frame-ready proxies. Segment server queue, authorization, command handler and publication timings. Diagnose high D1 wall times using Cloudflare's D1 metrics/query insights; browser events and synthetic benchmarks cannot independently count production D1 calls or measure database regions. Test guest/account logout, bans, controller replacement, departure, reconnect, conflicting commands, replay settlement and deliberately failed publication; never reduce authorization checks or publish state before D1 commit to improve a benchmark. Deploy with the existing HTTP fallback and validate rollback using the preceding known-good main commit.
