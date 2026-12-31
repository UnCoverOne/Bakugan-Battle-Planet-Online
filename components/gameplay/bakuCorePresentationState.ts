import {combatants} from "../../lib/combatants";
import type { MatchState } from "../../lib/game";
import type { ZoneOwner } from "./gameScreenState";
import {DROP_MOTION,DROP_RESULT_AT,ROLL_MOTION,ROLL_TRANSFER_MS,rollTraceDuration,rollResultDuration,rollResultAt} from "./rollMagneticMotion";

export const ROLL_TARGET_MS = ROLL_MOTION.target;
export const ROLL_TRACE_MS = rollTraceDuration();
export const ROLL_RESULTS_MS = ROLL_MOTION.resultHold;
export const CORE_TRANSFER_DURATION_MS = ROLL_TRANSFER_MS;
export const ROLL_TOTAL_MS = rollPresentationDuration(["core"]);
export const ROLL_MAX_TOTAL_MS = rollPresentationDuration(["core"],false,true);

export const ROLL_RESULT_DISMISS_GUARD_MS = ROLL_MOTION.dismissGuard;

/** A deliberate dismissal advances only the result hold, not the Core transfer. */
export function rollResultDismissalElapsed(stage: RollPresentationStage, reducedMotion: boolean, secondary=false,drop=false): number | null {
  if (stage.phase !== "results" || stage.elapsedInPhase < ROLL_RESULT_DISMISS_GUARD_MS) return null;
  return (reducedMotion ? 0 : drop ? DROP_RESULT_AT : rollResultAt(secondary)) + stage.elapsedInPhase + (stage.nextMs??0);
}

export type RollPresentationRecord = {
  signature: string;
  startedAt: number;
  elapsedMs?: number;
  completed?: boolean;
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
  slot: 1 | 2 | 3 | 4;
  bakuganId: string;
};

const EMPTY_STAGE: RollPresentationStage = {
  phase: "settled", deferredCoreCells: [], transferringCoreCells: [], nextMs: null, elapsedInPhase: 0,
};

export function rollPresentationStorageKey(matchId: string, playerId?: string) {
  return `bbp-roll-presentation-v3:${matchId}:${playerId ?? "local"}`;
}

export function restoreRollPresentationRecord(raw: unknown, signature: string, now: number): RollPresentationRecord {
  if (raw && typeof raw === "object" && "signature" in raw && raw.signature === signature) {
    if ("startedAt" in raw && typeof raw.startedAt === "number" && Number.isFinite(raw.startedAt)) {
      return {signature, startedAt: Math.min(now, raw.startedAt),
        ...("elapsedMs" in raw&&typeof raw.elapsedMs==="number"&&Number.isFinite(raw.elapsedMs)?{elapsedMs:Math.max(0,raw.elapsedMs)}:{}),
        ...("completed" in raw&&raw.completed===true?{completed:true}:{})};
    }
  }
  return {signature, startedAt: now};
}

/** Logical checkpoint; hidden and paused wall-clock time cannot consume animation. */
export function rollCheckpointElapsed(record:RollPresentationRecord,now:number,total:number){
  return record.completed?total:Math.max(0,Math.min(total,record.elapsedMs??now-record.startedAt));
}

/** One absolute timeline for trace, results and transfer. Remounts resume or settle. */
export function rollPresentationStage(
  signature: string, cells: readonly string[], record: RollPresentationRecord | null,
  now: number, reducedMotion = false, secondary=false, drop=false,
): RollPresentationStage {
  if (!signature) return EMPTY_STAGE;
  const unique = [...new Set(cells)];
  const elapsed = record?.signature === signature ? Math.max(0, now - record.startedAt) : 0;
  const targetEnd = reducedMotion ? 0 : drop ? DROP_MOTION.target : ROLL_TARGET_MS;
  const traceEnd = reducedMotion ? 0 : drop ? DROP_RESULT_AT : rollResultAt(secondary);
  const resultsEnd = traceEnd + (drop && !reducedMotion ? DROP_MOTION.result : rollResultDuration(unique.length>0,reducedMotion));
  const transferEnd = resultsEnd + (reducedMotion || !unique.length ? 0 : drop ? DROP_MOTION.transfer : CORE_TRANSFER_DURATION_MS);
  if (elapsed < targetEnd) return {phase:"target", deferredCoreCells:unique, transferringCoreCells:[], nextMs:targetEnd-elapsed, elapsedInPhase:elapsed};
  if (elapsed < traceEnd) return {phase:"trace", deferredCoreCells:unique, transferringCoreCells:[], nextMs:traceEnd-elapsed, elapsedInPhase:elapsed-targetEnd};
  if (elapsed < resultsEnd) return {phase:"results", deferredCoreCells:unique, transferringCoreCells:[], nextMs:resultsEnd-elapsed, elapsedInPhase:elapsed-traceEnd};
  if (elapsed < transferEnd) return {phase:"transfer", deferredCoreCells:[], transferringCoreCells:unique, nextMs:transferEnd-elapsed, elapsedInPhase:elapsed-resultsEnd};
  return EMPTY_STAGE;
}

export function rollPresentationDuration(cells:readonly string[],reducedMotion=false,secondary=false,drop=false){
  return (reducedMotion?0:drop?DROP_RESULT_AT:rollResultAt(secondary))+(drop&&!reducedMotion?DROP_MOTION.result:rollResultDuration(cells.length>0,reducedMotion))+(reducedMotion||!cells.length?0:drop?DROP_MOTION.transfer:CORE_TRANSFER_DURATION_MS);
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
    const slotIndex = combatants(player).findIndex((bakugan) => bakugan.id === placement.attachedTo);
    if (slotIndex < 0 || slotIndex > 3) continue;
    return {
      owner: player.id === localPlayer.id ? "player" : "opponent",
      slot: (slotIndex + 1) as 1 | 2 | 3 | 4,
      bakuganId: placement.attachedTo,
    };
  }

  return null;
}

