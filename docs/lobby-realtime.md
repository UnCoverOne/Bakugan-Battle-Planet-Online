# Lobby realtime synchronization

The managed lobby uses a **read-only, authenticated WebSocket invalidation channel**. Lobby state, deck selections, controller credentials, membership admission, and chat messages remain authoritative in D1 and are accessed only through the existing authenticated HTTP endpoints.

## Transport

- The Worker accepts `/api/lobby/socket?lobbyId=...&membershipId=...` with subprotocol `bbp-lobby-v1`, checks same-origin, resolves the account or verified guest cookie, confirms the exact active membership and renews its lease, then forwards the authenticated identity and opaque session proof to the lobby's `LOBBY_ROOMS` Durable Object.
- `LobbyRoom` stores only the membership, room, identity and hashed cookie proof as a hibernation attachment. On every invalidation it checks that the account/guest session is still valid, the membership remains active and unexpired, the room is open, and no active-series departure has revoked access. Failed authorization closes the socket.
- The room sends **only** `{type:"lobby.changed"}` or `{type:"lobby.chat-changed"}`. It never broadcasts deck objects, Ranked bans, chat text, account details or controller credentials. The browser requests a new player-scoped recovery from `/api/lobby/session` or a chat page from `/api/lobby/chat`.
- After a committed create, join, departure, preparation change, settings update, start, invitation acceptance or series completion, the server schedules a room invalidation. Chat sends and read receipts send a chat invalidation. A lobby state invalidation also refreshes chat to include system messages written by D1 triggers.
- Connecting/reconnecting renews membership first and invalidates the other room sockets. On disconnect an alarm triggers a follow-up invalidation after the 30-second presence grace period. Multiple browser tabs are supported with a per-membership connection cap.

## Fallback, ordering and performance

- The session's **12-second membership heartbeat** now uses `heartbeat-only`, which extends the D1 membership lease without building a full lobby projection. This request is independent of the UI request/command queue.
- With a healthy WebSocket, the client reconciles authoritative lobby state on notifications and runs a **45-second safety reconciliation** to recover dropped events and presence updates. If the socket is unavailable, the original 12-second HTTP recovery cadence resumes automatically.
- Chat synchronizes on push notifications, retaining 30-second fallback polling while the socket is connected. When offline or the lobby socket is disconnected, chat retains 3-second polling when open and 12-second polling when closed.
- Lobby commands remain serialized and use their authoritative HTTP results. Background recovery no longer occupies the command queue; a recovery that races a command is discarded, and conflicting commands automatically refresh the UI. Consecutive invalidations while recovery is running are coalesced with one additional recovery.
- Reconnection uses exponential backoff; the active socket sends an application ping every 25 seconds. Identity changes dispose the prior connection and clear in-flight operations.

## Diagnostics and verification

Worker logs: `lobby_realtime_delivery` (recipient count and send duration) and `lobby_realtime_failed` (delivery failures). Browser console: `lobby_heartbeat_latency`, `lobby_recovery_latency`, `lobby_invalidation_recovery`, and `lobby_command_latency`. These carry no private decks or controller secrets.

Run `node --import tsx --test tests/lobby-realtime-contract.test.ts tests/lobby-client-integration-contract.test.ts` and the standard CI workflow. Test with two authenticated accounts, two guest browsers, one guest and one account, disconnect/reconnect, stale credentials, membership departure and starting/finishing both Casual and Ranked series. Compare browser `lobby_invalidation_recovery` and Worker delivery logs before attributing remaining delay to Cloudflare/D1 or network latency. There is no guaranteed sub-500 ms SLA, especially across geographic regions.

Cloudflare deployment requires Wrangler's `LOBBY_ROOMS` Durable Object migration tag `v3` (production and preview bindings). No D1 schema migration is required.
