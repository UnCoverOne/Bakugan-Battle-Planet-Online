import type {GameCommand} from "../../lib/engine/types";
import {fusionActivationRequirements,playerCanActivateIntrinsicReroll,type MatchState} from "../../lib/game";
import {playerCanDrawTurnCard} from "../../lib/turnStart";
import {hasPendingDraws} from "../../lib/drawQueue";
import {availableRollTargets,playerCanConfirmRoll,playerCanSelectRollTarget} from "../../lib/rolling";
import {manualTieBreakState,playerCanFlipTieBreak} from "../../lib/manualTieBreak";
import {isCompletedSeriesResult} from "../../lib/match-result-navigation";
import {energyCardCanTap} from "../../lib/energy";
import {damageView} from "../gameplay/damagePresentationState";
import {placementView} from "../gameplay/corePlacementState";
import {canSkipEnergizing,handDiscardRequirement,isPriorityWindow,playableDiscardCards,playableHandCards} from "../gameplay/matchHudState";
import type {TestActor} from "../../lib/testing/history";

export type TestAction={label:string;actor:TestActor;command:GameCommand;cardId?:string;group?:string};
export function testActions(match:MatchState,actor:"test-a"|"test-b",clock:number):TestAction[]{
 const p=match.players[actor==="test-a"?0:1];if(!p)return [];
 const playerId=p.id;
 const actions:TestAction[]=[];
 const add=(label:string,command:GameCommand,group?:string,cardId?:string,by:TestActor=actor)=>actions.push({label,actor:by,command,group,cardId});
 if(match.pendingCoinFlip){
  if(match.pendingCoinFlip.controllerId===playerId)add("Complete coin flip",{type:"COMPLETE_COIN_FLIP"});
  return actions;
 }
 if(match.pendingChoice||match.triggerOrders.some(r=>!r.orderedIds))return actions;
 if(match.phase==="startingPlayer"){add("Begin Core placement",{type:"BEGIN_CORE_PLACEMENT"},undefined,undefined,"system");return actions;}
 if(match.phase==="lobby"){
  add(p.ready?"Not ready":"Ready",{type:"SET_LOBBY_READY",ready:!p.ready});
  if(match.players.every(p=>p.ready))add("Start match",{type:"START_MATCH"});return actions;
 }
 if(match.phase==="result"){
  if(!isCompletedSeriesResult(match)&&!match.resultAcknowledgedBy?.includes(playerId))add("Acknowledge game result",{type:"ACK_GAME_RESULT"});
  return actions;
 }
 const placement=placementView(match,playerId);
 if(placement)return actions; // The shared placement model supplies the two-dimensional choices.
 if(playerCanDrawTurnCard(match,playerId,Math.max(clock,match.drawReadyAt??clock)))add("Draw card",{type:"DRAW_TURN_CARD"});
 if(hasPendingDraws(match))return actions;
 const tie=manualTieBreakState(match);
 if(tie){
  if(playerCanFlipTieBreak(match,playerId))add("Flip tie-break card",{type:"REVEAL_DAMAGE_FLIP"});
  if(tie.status==="resolved"&&tie.secondPasserId===playerId)add("Complete tie-break",{type:"PASS_PRIORITY"});
  return actions;
 }
 const damage=damageView(match,playerId);
 if(damage?.canFlip)add("Flip damage card",{type:"REVEAL_DAMAGE_FLIP"});
 if(damage?.decision){
  if(damage.canPlay&&match.revealedFlip)add("Play "+match.revealedFlip.displayName,{type:"PLAY_DAMAGE_FLIP",cardId:match.revealedFlip.id,choices:{}});
  add("Skip Flip",{type:"PLAY_DAMAGE_FLIP",choices:{}});
  return actions;
 }
 if(match.phase==="damage")return actions;
 if(match.phase==="energize"&&canSkipEnergizing(match,playerId)){
  add("Skip Energize",{type:"ENERGIZE"});
  for(const c of p.hand)add(c.displayName,{type:"ENERGIZE",cardId:c.id},"Energize",c.id);
 }
 if(match.phase==="selection"&&!match.selected[playerId]){
  const available=p.bakugan.filter(b=>!b.open);
  for(const b of available.length?available:p.bakugan)add(b.name,{type:"SELECT_BAKUGAN",bakuganId:b.id},"Select Bakugan");
 }
 if(playerCanSelectRollTarget(match,playerId))for(const item of availableRollTargets(match))add(item.cell+" · "+item.core.type,{type:"SELECT_ROLL_TARGET",cell:item.cell},"Roll target");
 if(playerCanConfirmRoll(match,playerId))add("Roll",{type:"CONFIRM_ROLL"});
 if(match.pendingEffectPlay&&match.pendingEffectPlay.controllerId!==playerId)return actions;
 for(const c of playableHandCards(match,playerId))add(c.displayName,{type:"PREPARE_CARD_PLAY",cardId:c.id,choices:{}},"Play from hand",c.id);
 for(const c of playableDiscardCards(match,playerId))add(c.displayName,{type:"PREPARE_CARD_PLAY",cardId:c.id,choices:{}},"Play from discard",c.id);
 const energySnapshot=structuredClone(match);
 for(const c of p.energyZone)if(energyCardCanTap(energySnapshot,playerId,c.id))add(c.displayName,{type:"TAP_ENERGY_CARD",cardId:c.id},"Uncharge Energy",c.id);
 if(playerCanActivateIntrinsicReroll(match,playerId))add("Reroll",{type:"ACTIVATE_REROLL"});
 if(match.priority===playerId&&isPriorityWindow(match)&&!match.pendingReroll&&!match.pendingEffectPlay)for(const b of p.bakugan)for(const requirement of fusionActivationRequirements(match,playerId,b.id).filter(r=>r.legal))add(b.name+" · "+requirement.label,{type:"ACTIVATE_FUSION",bakuganId:b.id,requirement:requirement.id},"Fusion");
 const pass=match.pendingEffectPlay?match.pendingEffectPlay.controllerId===playerId&&match.pendingEffectPlay.optional:match.priority===playerId&&(isPriorityWindow(match)||(match.phase==="draw"&&match.turn===1&&match.batch.length>0)||(match.phase==="energize"&&match.players.every(p=>p.energizedThisTurn)&&match.batch.length>0)||(match.phase==="reset"&&match.batch.length>0));
 if(pass)add(match.pendingEffectPlay?"Skip optional play":"Pass priority",{type:"PASS_PRIORITY"});
 if(match.priority===playerId&&!match.batch.length&&!match.pendingEffectPlay&&(match.phase==="charge"||match.phase==="reset"||match.phase==="handLimit"&&!handDiscardRequirement(match,playerId)))add("Advance step",{type:"NEXT_TURN"});
 return actions;
}

/** Commands that the ordinary live runtime normally advances automatically. Testing exposes these at the HUD rather than in a duplicate gameplay menu. */
export function testLifecycleActions(match:MatchState,actor:"test-a"|"test-b"):TestAction[]{
 const player=match.players[actor==="test-a"?0:1];if(!player)return [];
 if(match.pendingCoinFlip)return match.pendingCoinFlip.controllerId===player.id?[{label:"Complete coin flip",actor,command:{type:"COMPLETE_COIN_FLIP"}}]:[];
 if(match.pendingChoice||match.triggerOrders.some(r=>!r.orderedIds))return [];
 if(match.phase==="startingPlayer")return [{label:"Begin Core placement",actor:"system",command:{type:"BEGIN_CORE_PLACEMENT"}}];
 if(match.phase==="lobby")return [{label:player.ready?"Not ready":"Ready",actor,command:{type:"SET_LOBBY_READY",ready:!player.ready}},...(match.players.every(p=>p.ready)?[{label:"Start match",actor,command:{type:"START_MATCH" as const}}]:[])];
 if(match.priority===player.id&&!match.batch.length&&!match.pendingEffectPlay&&(match.phase==="charge"||match.phase==="reset"||match.phase==="handLimit"&&!handDiscardRequirement(match,player.id)))return [{label:"Advance step",actor,command:{type:"NEXT_TURN"}}];
 return [];
}
