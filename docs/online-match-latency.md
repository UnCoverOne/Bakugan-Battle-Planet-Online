# Online match latency and recovery

## Authority and critical path

An online command is sent over the authenticated match WebSocket where supported, or through the same-identity HTTP fallback. The match Durable Object serialises transitions. The canonical `POST /api/game` command handler is invoked directly in that coordinator rather than through an additional framework router dispatch. It still validates identity, command IDs, versions, D1 rate limits, managed presence, deadlines and rules, and persists the transition and receipt before publication.

Publication writes the latest snapshot and alarm while separately reauthorising all WebSocket recipients. Both operations must complete before any private projection is sent. The coordinator projects the state separately for each authorised seat. Its per-connection cache is **not** authoritative: it only records the last successfully sent, already-redacted state for compact patching. Hibernation drops the cache and results in a full snapshot. Reconnecting sockets receive a full snapshot and restart from that exact baseline.

The `publishedVersion` marker is written only after publication attempts and required series finalisation. An interrupted broadcast can be reconciled using the durable D1 record and command receipt. Ranked settlement, deadline recovery and replay archival remain server-authoritative.

## When the next action is unlocked

An online action may complete after either:

1. A successfully applied authoritative frame includes the **same command ID**, the same match ID and a version greater than that command's expected version; or
2. A successful command receipt is received and the local authoritative snapshot has reached the receipt's committed version.

Another player's action, an unrelated command ID, a stale snapshot or an invalid patch must never unlock the pending action. If the receipt arrives before the state, the client requests full sync. If the receipt or connection is lost, the client retries via HTTP with the **original command ID** so D1 receipts prevent double execution. An 8-second WebSocket acknowledgement watchdog is a recovery bound, not an intentional minimum wait. HTTP commands have a 15-second timeout; polling requests have a 12-second timeout.

The game does not mutate its own state optimistically. Roll presentation, placement, mandatory choices, terminal result transitions and related visual locks remain in place when they enforce meaningful rules or animation sequencing. Pure transport acknowledgement waiting no longer extends those locks.

## Socket recovery

The match socket advertises `heartbeat:true` in its capabilities. Only after that explicit negotiation does the client send an application `ping` every 15 seconds while visible. A corresponding `pong` clears the watchdog. A missing reply for over 12 seconds closes the stalled connection and activates the existing reconnect and polling fallback. Heartbeats are suspended for hidden tabs, preventing throttled background timers from causing false failures. Older servers without heartbeat support still work.

A patch is always checked against its exact base version. An invalid patch triggers a full-state `sync` rather than guessing how to apply it.

## Compact state patches

Server patches are generated from each connection's last delivered **seat-projected** snapshot, never from an opponent's private state. Consecutive changes to arrays (for example, taking a card from the front of a deck or removing a discarded card) can use a bounded `splice` instead of replacing the full card list. Edits are checked for valid JSON-pointer paths, integer indices, deletion bounds and a maximum of 512 inserted elements. The existing limit of 192 patch operations applies. Expensive or unsuitable patches fall back to a full snapshot.

## Diagnostics

Browser events (listen through DevTools) include:

- `bbp-match-latency`: command ID, transport, elapsed milliseconds, optional server phases and whether state publication confirmed the action;
- `bbp-match-state-applied`: command ID, authoritative version, frame type, receive/apply timestamps and frame size;
- `bbp-match-frame-ready`: a two-requestAnimationFrame render proxy, not a literal paint timestamp.

Server logs include `match_realtime_latency` (queue, authorisation, command handler, publication, receipt) and `match_publication_latency` (parallel storage, recipient authorisation, projection, send and finalisation). These diagnostics contain no private card payloads.

Example browser instrumentation:

```js
for (const name of ["bbp-match-latency","bbp-match-state-applied","bbp-match-frame-ready"]) {
  window.addEventListener(name, event => console.info(name, event.detail));
}
```

Local benchmarking: `node --import tsx scripts/benchmark-match-realtime.mts`, alongside `node --import tsx scripts/benchmark-match-persistence.mts`.

## Automated validation

The regression suite includes authoritative action confirmation (including unrelated-command and stale-version rejection), card-zone patch round-trips, prototype-pollution and malformed splice rejection, private-information projection, lost-publication reconciliation, socket authorisation and gameplay regression tests. Run `npm test`, `npm run lint`, `npx tsc --noEmit --pretty false`, and the focused CI match-realtime job.

## Owner's later live test checklist

1. Play a match in two separate signed-in or guest sessions. Record repeated actions: draw, energize, play, pass, choice, roll and damage, including quick consecutive legal actions.
2. Watch `bbp-match-latency` and `bbp-match-state-applied` to distinguish transmission, publication and UI unlocking. Compare medians and 95th percentiles to the existing site.
3. Drop and restore connectivity for either client, then retry a command while its receipt is pending. No duplicate move should occur.
4. Force a version gap, reconnect, reload and controller rotation; confirm full-snapshot recovery and revocation behaviour.
5. Check both players' card privacy and ranked series result finalisation.
6. Verify reduced-motion settings and long presentation sequences don't introduce illegal action overlap.

No live latency claims are made by this change. A successful build, unit suite or benchmark is **not** equivalent to a measured two-player production match.

## Rollback

This work is isolated in one PR/feature branch. If a deployed version regresses, restore the previous main-branch build or revert the PR commit(s). The patch is backwards compatible with old servers at connection negotiation, and the server retains full snapshots; no new D1 migration or data reset is required.
