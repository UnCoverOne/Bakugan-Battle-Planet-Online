import type { MatchState } from "../../lib/game";
import type { ZoneOwner } from "./gameScreenState";

export const ROLL_TARGET_MS = 200;
export const ROLL_TRACE_MS = 1000;
export const ROLL_RESULTS_MS = 4000;
export const CORE_TRANSFER_DURATION_MS = 550;
export const ROLL_TOTAL_MS = ROLL_TARGET_MS + ROLL_TRACE_MS + ROLL_RESULTS_MS + CORE_TRANSFER_DURATION_MS;

export const ROLL_RESULT_DISMISS_GUARD_MS = 250;

/** A deliberate dismissal advances only the result hold, not the Core transfer. */
export function rollResultDismissalElapsed(stage: RollPresentationStage, reducedMotion: boolean): number | null {
  if (stage.phase !== "results" || stage.elapsedInPhase < ROLL_RESULT_DISMISS_GUARD_MS) return null;
  return (reducedMotion ? 0 : ROLL_TARGET_MS + ROLL_TRACE_MS) + ROLL_RESULTS_MS;
}

export type RollPresentationRecord = {
  signature: string;
  startedAt: number;
};
export type RollPresentationPhase = "target" | "trace" | "results" | "transfer" | "settled";
export type RollPresentationStage = {
  phase: RollPresentationPhase;
  deferredCoreCells: readonly string[];
  transferringCoreCells: readonly string[];
  nextMs: number | null;
  elapsedInPhase: number;
};

export type CoreTransferDestination = {
  owner: ZoneOwner;
  slot: 1 | 2 | 3;
  bakuganId: string;
};

const EMPTY_STAGE: RollPresentationStage = {
  phase: "settled", deferredCoreCells: [], transferringCoreCells: [], nextMs: null, elapsedInPhase: 0,
};

export function rollPresentationStorageKey(matchId: string, playerId?: string) {
  return `bbp-roll-presentation-v2:${matchId}:${playerId ?? "local"}`;
}

export function restoreRollPresentationRecord(raw: unknown, signature: string, now: number): RollPresentationRecord {
  if (raw && typeof raw === "object" && "signature" in raw && raw.signature === signature) {
    if ("startedAt" in raw && typeof raw.startedAt === "number" && Number.isFinite(raw.startedAt)) {
      return {signature, startedAt: Math.min(now, raw.startedAt)};
    }
  }
  return {signature, startedAt: now};
}

/** One absolute timeline for trace, results and transfer. Remounts resume or settle. */
export function rollPresentationStage(
  signature: string, cells: readonly string[], record: RollPresentationRecord | null,
  now: number, reducedMotion = false,
): RollPresentationStage {
  if (!signature) return EMPTY_STAGE;
  const unique = [...new Set(cells)];
  const elapsed = record?.signature === signature ? Math.max(0, now - record.startedAt) : 0;
  const targetEnd = reducedMotion ? 0 : ROLL_TARGET_MS;
  const traceEnd = targetEnd + (reducedMotion ? 0 : ROLL_TRACE_MS);
  const resultsEnd = traceEnd + ROLL_RESULTS_MS;
  const transferEnd = resultsEnd + (reducedMotion || !unique.length ? 0 : CORE_TRANSFER_DURATION_MS);
  if (elapsed < targetEnd) return {phase:"target", deferredCoreCells:unique, transferringCoreCells:[], nextMs:targetEnd-elapsed, elapsedInPhase:elapsed};
  if (elapsed < traceEnd) return {phase:"trace", deferredCoreCells:unique, transferringCoreCells:[], nextMs:traceEnd-elapsed, elapsedInPhase:elapsed-targetEnd};
  if (elapsed < resultsEnd) return {phase:"results", deferredCoreCells:unique, transferringCoreCells:[], nextMs:resultsEnd-elapsed, elapsedInPhase:elapsed-traceEnd};
  if (elapsed < transferEnd) return {phase:"transfer", deferredCoreCells:[], transferringCoreCells:unique, nextMs:transferEnd-elapsed, elapsedInPhase:elapsed-resultsEnd};
  return EMPTY_STAGE;
}

export function rollPresentationDuration(cells:readonly string[],reducedMotion=false){
  return (reducedMotion?0:ROLL_TARGET_MS+ROLL_TRACE_MS)+ROLL_RESULTS_MS+(reducedMotion||!cells.length?0:CORE_TRANSFER_DURATION_MS);
}

export function rollPresentationIsPending(stage: RollPresentationStage) {
  return stage.phase !== "settled";
}

export function coreTransferDestination(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  cell: string,
): CoreTransferDestination | null {
  if (!match?.players.length) return null;
  const placement = match.placements.find((candidate) => candidate.cell === cell);
  if (!placement?.attachedTo) return null;
  const localPlayer = match.players.find((candidate) => candidate.id === playerId)
    ?? match.players[0];

  for (const player of match.players) {
    const slotIndex = player.bakugan.findIndex((bakugan) => bakugan.id === placement.attachedTo);
    if (slotIndex < 0 || slotIndex > 2) continue;
    return {
      owner: player.id === localPlayer.id ? "player" : "opponent",
      slot: (slotIndex + 1) as 1 | 2 | 3,
      bakuganId: placement.attachedTo,
    };
  }

  return null;
}

