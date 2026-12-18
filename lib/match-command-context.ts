import { AsyncLocalStorage } from "node:async_hooks";
import type { MatchState } from "./game";
import type { GameEvent } from "./engine/types";

/**
 * The public Worker forwards match commands to a single MatchRoom Durable Object.
 * A committed transition can be handed to the coordinator in the same isolate;
 * re-reading the full match from D1 is unnecessary and adds another round trip.
 * This context is scoped to one forwarded action, not global mutable state.
 */
type Publication = { onCommitted(state: MatchState, events: readonly GameEvent[]): void };
const active = new AsyncLocalStorage<Publication>();

export function withMatchPublication<T>(onCommitted: Publication["onCommitted"], run: () => T): T {
  return active.run({ onCommitted }, run);
}

export function recordCommittedMatch(state: MatchState, events: readonly GameEvent[] = []): void {
  active.getStore()?.onCommitted(state, events);
}

/** The Worker can request a minimal receipt only for authenticated internal socket commands. */
export const COMPACT_MATCH_RECEIPT_HEADER = "x-bbp-internal-compact-receipt";
export function isCompactMatchReceipt(request: Request) {
  // The internal marker is added by MatchRoom and never forwarded from public HTTP.
  return request.headers.get(COMPACT_MATCH_RECEIPT_HEADER) === "1";
}
