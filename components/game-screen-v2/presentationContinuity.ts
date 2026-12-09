import type {MatchState} from "../../lib/game";

export type PresentationMode="live"|"replay";
export type TransitionContinuity="baseline"|"unchanged"|"adjacent"|"discontinuous";
type Snapshot=Pick<MatchState,"id"|"gameNumber"|"version">;
export function presentationContinuity(previous:Snapshot|null|undefined,current:Snapshot|null|undefined):TransitionContinuity{
  if(!previous||!current)return "baseline";
  if(previous.id!==current.id||previous.gameNumber!==current.gameNumber)return "discontinuous";
  if(previous.version===current.version)return "unchanged";
  return current.version===previous.version+1?"adjacent":"discontinuous";
}
/** Only adjacent live snapshots may produce transient sound. */
export function isLiveMatchTransition(previous:Snapshot|null|undefined,current:Snapshot|null|undefined,visibilityState:DocumentVisibilityState="visible"){
  return visibilityState==="visible"&&presentationContinuity(previous,current)==="adjacent";
}
