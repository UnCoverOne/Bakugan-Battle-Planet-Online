import {aiIdentityText,isTrainingBot} from "./ai-identity";
export type SeriesEnd = { outcome: "winner" | "draw" | "cancelled" | "abandoned" | "unknown"; winnerId?: string; reason?: string; forfeitingPlayerId?: string; forfeitureReason?: "expired" | "left" };
export type CompletedGame = { number: number; winnerId?: string; outcome: "winner" | "draw" | "cancelled"; reason?: string };
export type MatchResultSnapshot = {
  id: string;
  gameNumber: number;
  phase: string;
  winner: string;
  format?: string;
  seriesEnd?: SeriesEnd;
  completedGames?: CompletedGame[];
  series?: Record<string, number>;
  ranked?: unknown;
  resultReason?: string;
};

export function isCompletedSeriesResult(match: MatchResultSnapshot | null | undefined) {
  if (!match) return false;
  if (match.seriesEnd) return match.phase === "result";
  if (match.phase !== "result" || !match.winner) return false;
  const target = match.format === "bo3" ? 2 : match.format === "bo1" ? 1 : Infinity;
  return (match.series?.[match.winner] ?? 0) >= target;
}

export function isSeriesIntermissionResult(match: MatchResultSnapshot | null | undefined) {
  return Boolean(match?.phase === "result" && !isCompletedSeriesResult(match) && match.winner);
}

/** Stable identity for a fully completed match series. */
export function completedSeriesResultKey(match: MatchResultSnapshot | null | undefined) {
  return isCompletedSeriesResult(match) ? match!.id : "";
}

/**
 * Only an in-memory transition from an observed, unfinished game may produce
 * a new history record. Mounting or reloading an already-completed game must
 * never recreate history deleted by an administrator.
 */
export function isFreshCompletedMatchResult(
  previous: MatchResultSnapshot | null | undefined,
  current: MatchResultSnapshot | null | undefined,
) {
  return Boolean(
    previous && current
    && previous.id === current.id
    && previous.gameNumber === current.gameNumber
    && !completedMatchKey(previous)
    && completedMatchKey(current)
  );
}

/** Reject incomplete result payloads before showing or uploading a record. */
export function hasRecordableMatchDetails(match: MatchResultSnapshot | null | undefined) {
  const scores = Object.values(match?.series ?? {});
  return Boolean(
    match
    && typeof match.resultReason === "string"
    && match.resultReason.trim()
    && scores.length >= 2
    && scores.every((score) => Number.isInteger(score) && score >= 0)
    && scores.some((score) => score > 0)
  );
}

/** Stable identity for a completed game within a match series. */
export function completedMatchKey(match: MatchResultSnapshot | null | undefined) {
  if (match?.phase !== "result" || (!match.winner && !match.seriesEnd)) return "";
  if (match.ranked) {
    if (!isCompletedSeriesResult(match)) return "";
    return match.id;
  }
  return `${match.id}-${match.gameNumber}`;
}


/** A verified completed result belonging to the lobby's previous series can
 * remain mounted after the server advances the lobby back to preparation.
 * Never use an unrelated or unfinished snapshot as a terminal battlefield. */
export function canRetainCompletedBattlefield(match:MatchResultSnapshot|null|undefined,previousSeriesId:string|null|undefined){
  return Boolean(previousSeriesId&&match?.id===previousSeriesId&&isCompletedSeriesResult(match));
}
export type MatchEndView={
  key:string;complete:boolean;outcome:"victory"|"defeat"|"draw"|"cancelled"|"abandoned"|"unknown";
  reason:string;score:readonly [number|null,number|null];gameNumber:number;format?:string;
};
export function matchEndView(match:MatchResultSnapshot|null|undefined,playerId:string|undefined,opponentId:string|undefined):MatchEndView|null{
  if(!match||match.phase!=="result"||(!match.winner&&!match.seriesEnd))return null;
  const complete=isCompletedSeriesResult(match);
  const end=complete?match.seriesEnd:undefined;
  const winner=end?end.winnerId:match.winner;
  const outcome=end&&end.outcome!=="winner"?end.outcome:winner&&playerId&&opponentId&&(winner===playerId||winner===opponentId)?winner===playerId?"victory":"defeat":"unknown";
  const score=(id:string|undefined)=>{const n=id?match.series?.[id]:undefined;return typeof n==="number"&&Number.isInteger(n)&&n>=0?n:null;};
  return {key:match.id+":"+match.gameNumber,complete,outcome,reason:aiIdentityText((end?.reason??match.resultReason??"").trim(),isTrainingBot(playerId)||isTrainingBot(opponentId)),score:[score(playerId),score(opponentId)],gameNumber:match.gameNumber,format:match.format};
}
