import type {MatchState} from "../../lib/game";
import {playerCanDrawTurnCard} from "../../lib/turnStart";
import {playerCanSelectRollTarget} from "../../lib/rolling";
import {playerCanFlipDamage} from "../../lib/manualDamage";
import {canEnergizeCard} from "./matchHudState";
import {selectableCharacterBakugan} from "./selectionState";
import type {TurnStepKey} from "./turnProgressState";

export type ProgressionTarget = {key:string; selector:string; bakuganId?:string};
/** Match legal actions, not free-form step labels or private opponent choices. */
export function progressionTargets(match: MatchState | null, playerId: string | undefined, step: TurnStepKey, mode: "live" | "replay", now = Date.now()): ProgressionTarget[] {
  const actor = playerId ?? match?.players[0]?.id;
  if (!match || !actor || match.phase === "result" || match.pendingCoinFlip || match.pendingChoice || match.batch.length) return [];
  const zone = (kind:string, owner="player"): ProgressionTarget => ({key:owner+":"+kind, selector:`[data-zone-kind="${kind}"][data-zone-owner="${owner}"]`});
  switch (step) {
    case "draw":
      return match.phase === "draw" && playerCanDrawTurnCard(match,actor,mode==="replay" ? Math.max(match.drawReadyAt??0,0) : now) ? [zone("deck")] : [];
    case "energize":
      return canEnergizeCard(match,actor) ? [zone("energy")] : [];
    case "selection":
      return selectableCharacterBakugan(match,actor).map(bakugan=>({key:"character:"+bakugan.id, selector:'[data-zone-kind="character-card"][data-zone-owner="player"]', bakuganId:bakugan.id}));
    case "rolling":
      return playerCanSelectRollTarget(match,actor) ? [{key:"matrix",selector:'[data-hide-matrix-region="true"]'}] : [];
    case "damage":
      return match.pendingLoser && playerCanFlipDamage(match,match.pendingLoser) ? [zone("deck",match.pendingLoser===actor?"player":"opponent")] : [];
    // Power/Victor, Retracting, Play, Charge and Reset already have the
    // scoreboard, return/Action HUD or physical animations. Do not duplicate.
    default: return [];
  }
}
