import type { MatchState, Phase } from "./game";
import type { DrawQueueMetadata } from "./drawQueue";

/** Ordinary response windows permit card plays; Batch-only windows do not. */
export const REGULAR_PRIORITY_PHASES = ["preRoll", "power", "victor", "postDamage", "endPlay"] as const;
export type PriorityWindow = "regular" | "batch-only" | "reset" | "none";

export function isRegularPriorityPhase(phase: Phase | undefined): boolean {
  return REGULAR_PRIORITY_PHASES.some(candidate => candidate === phase);
}

export function priorityWindow(state: MatchState): PriorityWindow {
  if (isRegularPriorityPhase(state.phase)) return "regular";
  if (state.phase === "reset") return "reset";
  if (!state.batch.length) return "none";
  if (state.phase === "draw" && state.turn === 1) return "batch-only";
  if (state.phase === "energize" && state.players.every(player => player.energizedThisTurn)) return "batch-only";
  return "none";
}

export function priorityBlocker(state: MatchState): string | undefined {
  if ((state as MatchState & DrawQueueMetadata).pendingDrawQueue?.length) return "Complete every pending Draw action before passing priority.";
  if (state.pendingCoinFlip) return "Wait for the pending coin flip to finish before passing priority.";
  if (state.pendingChoice) return "Complete the pending player choice before passing priority.";
  if (state.triggerOrders.some(request => !request.orderedIds)) return "Order every simultaneous trigger before passing priority.";
  if (state.pendingReroll) return "Complete the pending reroll before passing priority.";
  if (state.pendingEffectPlay) return "Complete the pending effect card play before passing priority.";
  return undefined;
}

export function priorityPassError(state: MatchState, playerId: string): string | undefined {
  return priorityBlocker(state) ?? (priorityWindow(state) === "none" || state.priority !== playerId
    || !state.players.some(player => player.id === playerId) ? "You do not have priority." : undefined);
}

export function canPassPriority(state: MatchState | null | undefined, playerId?: string): boolean {
  return Boolean(state && playerId && !priorityPassError(state, playerId));
}

export function canPlayInPriority(state: MatchState, playerId: string): boolean {
  return priorityWindow(state) === "regular" && canPassPriority(state, playerId);
}

/** Energize choices are independent until both seats have finished. */
export function canMakeEnergizeDecision(state: MatchState | null | undefined, playerId?: string): boolean {
  return Boolean(state && state.phase === "energize" && !priorityBlocker(state)
    && state.players.some(player => player.id === playerId && !player.energizedThisTurn));
}

export function canFinishEnergizeStep(state: MatchState): boolean {
  return state.phase === "energize" && state.players.every(player => player.energizedThisTurn)
    && !state.batch.length && !state.triggerOrders.length && !priorityBlocker(state);
}

/** Diagnostic only: do not mutate a suspended rule object or guess a decision. */
export function inspectPriorityResolution(state: MatchState) {
  const window = priorityWindow(state);
  const blocker = priorityBlocker(state);
  const top = state.batch.at(-1);
  const issues: string[] = [];
  if (state.batch.length && window !== "none" && !blocker && !state.players.some(player => player.id === state.priority)) {
    issues.push("The Batch has no valid priority owner.");
  }
  if (state.pendingChoice?.kind === "resolution" && !state.batch.some(effect => effect.id === state.pendingChoice?.pendingEffectId)) {
    issues.push("A pending resolution choice has no originating Batch effect.");
  }
  if (state.pendingEffectPlay && !state.batch.some(effect => effect.id === state.pendingEffectPlay?.parentEffectId)) {
    issues.push("An effect card-play decision has no originating Batch effect.");
  }
  return {
    phase: state.phase, window, priority: state.priority,
    batchEntries: state.batch.length, topEffect: top?.card.displayName || top?.card.name,
    expectedAction: blocker ?? (window !== "none" ? "Pass priority" : state.phase === "energize" ? "Complete Energize decisions" : "Continue the current step"),
    issues,
  };
}
