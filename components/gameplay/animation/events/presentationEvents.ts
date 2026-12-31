import type {MatchState,CoinFlipResult} from "../../../../lib/game";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import {currentRollOutcomes,rollResultCells} from "../../../../lib/rolling";
import {rollResultSignature,rollResolutionVersion,type RollWitness} from "../../../../lib/rollIdentity";
import {rollContactPlan,type RollContact} from "../../rollMagneticMotion";
import {isCompletedSeriesResult} from "../../../../lib/match-result-navigation";
import {presentationContinuity,type PresentationMode,type TransitionContinuity} from "../../presentationContinuity";
import {describeTurnTransition,turnProgressSnapshot,type TurnTransition} from "../../turnProgressState";
import {batchDepartures,batchEffectIsPublic,batchVisualEffect,type BatchVisualTerminal} from "../../batchPresentationState";
import {armorReduction,damageIdentity} from "../../damagePresentationState";
import {CORE_PLACEMENT_TOTAL} from "../../corePlacementState";
import {corePlacementMovements,type CorePlacementMovement} from "../../corePlacementMovements";
import {tieBreakInterrupted,tieBreakView,type TieBreakView} from "../../tieBreakPresentationState";
import {resolveAlternateWin,alternateWinKey,type AlternateWinCard} from "../../alternateWinPresentation";
import {coreCellResourceKey,corePieceResourceKey} from "../core/resourceKeys";
import {coinFlipDuration} from "../../coinFlipPresentationState";
import {cardMovements,type CardMovement} from "./cardMovement";

/** No raw engine payload, private state, or unprojected card may cross this boundary.
 * Physical movement adapters are responsible for face visibility and redaction. */
export type ObservedTarget={kind:"effect"|"card"|"core";id:string;key:string};
export type TargetObservation={effectId:string;sourceCardId:string;targets:readonly ObservedTarget[]};
type EventPayloads={
  "card-movement":{movement:CardMovement};
  "core-movement":{movement:CorePlacementMovement};
  "placement-progress":{placed:number;total:number};
  "core-attachment":{cell:string;fromBakuganId:string|null;toBakuganId:string|null};
  "bakugan-open":{playerId:string;bakuganId:string;open:boolean};
  "bakugan-fusion":{playerId:string;bakuganId:string;fused:boolean};
  "roll-resolved":{signature:string;bakuganIds:readonly string[];cells:readonly string[];resources:readonly string[];contacts?:readonly RollContact[];drop?:boolean};
  "brawl-victor":{playerId:string};
  "progression":{transition:TurnTransition};
  "deck-shuffled":{playerId:string};
  "priority-changed":{playerId:string};
  "damage-changed":{ownerId:string;previous:number;remaining:number};
  "damage-revealed":{ownerId:string;cardId:string};
  "armor-applied":{ownerId:string;amount:number};
  "damage-completed":{ownerId:string;scope:string;armor:boolean};
  "batch-added":{effectId:string;public:boolean;physical:boolean};
  "batch-terminal":{effectId:string;status:"resolved"|"negated";public:boolean;departure:BatchVisualTerminal};
  "decision-changed":{decision:"card-choice"|"reroll"|"trigger-order";previousId:string;currentId:string};
  "targets-observed":{observations:readonly TargetObservation[]};
  "coin-flip":{flipId:string;result:CoinFlipResult;opening:boolean;duration:number};
  "tie-break":{key:string;outcome:"waiting"|"equal"|"resolved";cardIds:readonly string[];winnerId?:string;view:TieBreakView};
  "game-ended":{winnerId:string;outcome:"winner"|"draw"|"cancelled"|"abandoned"|"unknown"};
  "series-completed":{winnerId:string};
  "alternate-win":{definitionId:string;winnerId:string;cards:readonly AlternateWinCard[]};
  "chat":{entryId:string};
};
export type PresentationEventKind=keyof EventPayloads;
type PresentationEventMap={
  [P in PresentationEventKind]:Readonly<{kind:P;id:string;matchId:string;gameNumber:number;version:number;payload:Readonly<EventPayloads[P]>}>
};
export type PresentationEvent<K extends PresentationEventKind=PresentationEventKind>=PresentationEventMap[K];
export type PresentationTransition=Readonly<{continuity:TransitionContinuity;previousVersion:number|null;events:readonly PresentationEvent[];alternateWin:PresentationEvent<"alternate-win">|null;roll:PresentationEvent<"roll-resolved">|null;coin:PresentationEvent<"coin-flip">|null;tieBreak:PresentationEvent<"tie-break">|null;progressionReset:boolean;gameEnded:PresentationEvent<"game-ended">|null}>;
function event<K extends PresentationEventKind>(match:MatchState,kind:K,identity:string,payload:EventPayloads[K]):PresentationEvent<K>{
  // The generic kind and payload are correlated by the constructor signature.
  // TypeScript cannot prove that correlation for a generic indexed mapped union.
  return {kind,id:JSON.stringify([match.id,match.gameNumber,match.version,kind,identity]),matchId:match.id,gameNumber:match.gameNumber,version:match.version,payload} as unknown as PresentationEvent<K>;
}
export function eventsOf<K extends PresentationEventKind>(transition:PresentationTransition,kind:K):PresentationEvent<K>[]{
  return transition.events.filter((candidate):candidate is PresentationEvent<K>=>candidate.kind===kind);
}
/** Terminal descriptor is also available on reconnect/seek; this is not an
 * instruction to celebrate. Only an adjacent transition emits a new event. */
export function alternateWinResult(match:MatchState|null|undefined):PresentationEvent<"alternate-win">|null{
  const definition=resolveAlternateWin(match);
  if(!definition||!match)return null;
  return {...event(match,"alternate-win",definition.id,{definitionId:definition.id,winnerId:match.winner,cards:[...definition.requirements(match),definition.source(match)]}),id:alternateWinKey(match)};
}
/** Persistent descriptors seed static views/recovery without emitting transient cues. */
export function rollDescriptor(match:MatchState|null):PresentationEvent<"roll-resolved">|null{
  if(!match||!match.rolls)return null;
  const signature=rollResultSignature(match);if(!signature)return null;
  const cells=rollResultCells(match),outcomes=currentRollOutcomes(match);
  const resources=cells.flatMap(cell=>{const core=match.placements.find(p=>p.cell===cell)?.core;return [coreCellResourceKey(cell),...(core?[corePieceResourceKey(core.id)]:[])];});
  return {...event(match,"roll-resolved",signature,{signature,bakuganIds:outcomes.map(r=>r.bakuganId),cells,resources,contacts:rollContactPlan(outcomes),drop:outcomes.some(o=>o.deployment==="drop")}),id:JSON.stringify([match.id,match.gameNumber,"roll",signature])};
}
function coinDescriptor(match:MatchState|null):PresentationEvent<"coin-flip">|null{
  if(!match||match.phase==="result")return null;
  const opening=match.phase==="startingPlayer",flip=opening?match.startingPlayerCoinFlip:match.pendingCoinFlip;
  if(!flip)return null;
  return {...event(match,"coin-flip",flip.id,{flipId:flip.id,result:flip.result,opening,duration:coinFlipDuration(flip)}),id:JSON.stringify([match.id,match.gameNumber,"coin",flip.id])};
}
function tieDescriptor(match:MatchState|null,viewer?:string,previous?:MatchState|null):PresentationEvent<"tie-break">|null{
  if(!match||tieBreakInterrupted(match))return null;
  const view=tieBreakView(match,viewer,previous);if(!view)return null;
  return {...event(match,"tie-break",view.key,{key:view.key,outcome:view.outcome,cardIds:view.sides.flatMap(s=>s.reveal?[s.reveal.card.id]:[]),winnerId:view.winnerId,view}),id:JSON.stringify([match.id,match.gameNumber,"tie",view.key])};
}
function gameEndedDescriptor(match:MatchState|null):PresentationEvent<"game-ended">|null{
  if(!match||match.phase!=="result")return null;
  const recorded=match.completedGames?.find(g=>g.number===match.gameNumber);
  const outcome=recorded?.outcome??match.seriesEnd?.outcome??(match.winner?"winner":"unknown");
  return {...event(match,"game-ended",String(match.gameNumber),{winnerId:match.winner,outcome}),id:JSON.stringify([match.id,match.gameNumber,"result"])};
}
export type ResolveOptions={viewerId?:string;mode:PresentationMode;now:number;projectedEvents?:readonly PublicGameEvent[];rollWitnesses?:readonly RollWitness[]};
export function resolvePresentationTransition(previous:MatchState|null,current:MatchState|null,options:ResolveOptions):PresentationTransition{
  const continuity=presentationContinuity(previous,current),alternateWin=alternateWinResult(current);
  const viewer=options.viewerId??current?.players[0]?.id;
  const gameEnded=gameEndedDescriptor(current),roll=rollDescriptor(current),coin=coinDescriptor(current),tieBreak=tieDescriptor(current,viewer);
  const events:PresentationEvent[]=[];
  const result={continuity,previousVersion:previous?.version??null,events,alternateWin,roll,coin,tieBreak,gameEnded,progressionReset:continuity==="baseline"||continuity==="discontinuous"||current?.phase==="result"};
  if(continuity!=="adjacent"||!previous||!current){
    // A witness is recorded only for a roll published in this browser.
    // Accept it on the first rendered snapshot too: fast bot updates can
    // coalesce before the presentation provider mounts.
    if(options.mode==="live"&&current&&roll){
      const witnessed=options.rollWitnesses?.some(candidate=>
        candidate.matchId===current.id&&candidate.gameNumber===current.gameNumber&&
        candidate.signature===roll.payload.signature&&candidate.version<=current.version&&
        (!previous||(previous.id===current.id&&previous.gameNumber===current.gameNumber&&
          current.version>previous.version&&candidate.version>previous.version)));
      if(witnessed||(previous&&rollResolutionVersion(previous,current,options.projectedEvents??[])!==null))events.push(roll);
    }
    return result;
  }
  const emit=<K extends PresentationEventKind>(kind:K,identity:string,payload:EventPayloads[K])=>events.push(event(current,kind,identity,payload));
  // Engine events are only origin evidence. Card faces always come from the
  // projected snapshots, not arbitrary event payload artwork or names.
  if(viewer){
    for(const movement of cardMovements(previous,current,viewer,options.projectedEvents,options.now,options.mode==="replay"))emit("card-movement",movement.id,{movement});
    for(const movement of corePlacementMovements(previous,current,viewer,options.mode,roll&&roll.payload.signature!==rollResultSignature(previous)?roll.payload.cells:[]))emit("core-movement",movement.id,{movement});
  }
  for(const player of current.players){
    const prior=previous.players.find(p=>p.id===player.id);
    if(!prior)continue;
    if((player.deckShuffles??0)>(prior.deckShuffles??0))emit("deck-shuffled",player.id,{playerId:player.id});
    for(const bakugan of player.bakugan){
      const old=prior.bakugan.find(b=>b.id===bakugan.id);if(!old)continue;
      if(old.open!==bakugan.open)emit("bakugan-open",bakugan.id,{playerId:player.id,bakuganId:bakugan.id,open:bakugan.open});
      if(Boolean(old.fused)!==Boolean(bakugan.fused))emit("bakugan-fusion",bakugan.id,{playerId:player.id,bakuganId:bakugan.id,fused:Boolean(bakugan.fused)});
    }
  }
  if(current.phase==="placement"&&(previous.phase!=="placement"||previous.placements.length!==current.placements.length))emit("placement-progress","setup",{placed:Math.min(CORE_PLACEMENT_TOTAL,current.placements.length),total:CORE_PLACEMENT_TOTAL});
  const oldCells=new Map(previous.placements.map(p=>[p.cell,p.attachedTo??null]));
  const newCells=new Map(current.placements.map(p=>[p.cell,p.attachedTo??null]));
  for(const cell of new Set([...oldCells.keys(),...newCells.keys()])){
    const fromBakuganId=oldCells.get(cell)??null,toBakuganId=newCells.get(cell)??null;
    if(fromBakuganId!==toBakuganId)emit("core-attachment",cell,{cell,fromBakuganId,toBakuganId});
  }
  if(roll&&roll.payload.signature!==rollResultSignature(previous))events.push(roll);
  if(current.brawlWinner&&current.brawlWinner!==previous.brawlWinner)emit("brawl-victor",current.brawlWinner,{playerId:current.brawlWinner});
  const priorProgress=turnProgressSnapshot(previous),currentProgress=turnProgressSnapshot(current);
  const progress=describeTurnTransition(priorProgress,currentProgress);
  const backwards=priorProgress&&currentProgress&&(currentProgress.round<priorProgress.round||currentProgress.round===priorProgress.round&&currentProgress.stepIndex<priorProgress.stepIndex);
  if(backwards)result.progressionReset=true;
  if(progress&&!backwards&&current.phase!=="result")emit("progression",progress.signature,{transition:progress});
  if(current.priority&&current.priority!==previous.priority)emit("priority-changed",current.priority,{playerId:current.priority});
  if(current.pendingDamage!==previous.pendingDamage||current.pendingLoser!==previous.pendingLoser){
    const ownerId=current.pendingLoser||previous.pendingLoser;
    if(ownerId)emit("damage-changed",ownerId,{ownerId,previous:previous.pendingDamage,remaining:current.pendingDamage});
  }
  const amount=previous.pendingLoser?armorReduction(previous,current,previous.pendingLoser):0;
  if(previous.pendingLoser&&amount>0)emit("armor-applied",previous.pendingLoser,{ownerId:previous.pendingLoser,amount});
  const priorDamage=damageIdentity(previous);
  if(priorDamage&&!damageIdentity(current)&&current.phase!=="result"&&previous.turn===current.turn&&(current.pendingDamage===0||!current.pendingLoser))emit("damage-completed",priorDamage.scope,{...priorDamage,armor:amount>0});
  const oldBatch=new Set(previous.batch.map(e=>e.id));
  for(const effect of current.batch)if(!oldBatch.has(effect.id))emit("batch-added",effect.id,{effectId:effect.id,public:batchEffectIsPublic(effect),physical:effect.kind==="card"});
  for(const departure of batchDepartures(previous,current)){
    emit("batch-terminal",departure.id,{effectId:departure.id,status:departure.status,public:batchEffectIsPublic(departure.effect),departure:{...departure,effect:batchVisualEffect(departure.effect)}});
  }
  const decision=(kind:EventPayloads["decision-changed"]["decision"],previousId:string,currentId:string)=>{
    if(previousId!==currentId)emit("decision-changed",kind+":"+(currentId||previousId),{decision:kind,previousId,currentId});
  };
  decision("card-choice",previous.pendingChoice?.id??"",current.pendingChoice?.id??"");
  decision("reroll",previous.pendingReroll?.id??"",current.pendingReroll?.id??"");
  // Only trigger-order request identity is public; no pending choices or answers.
  const priorOrders=new Set((previous.triggerOrders??[]).filter(o=>!o.orderedIds).map(o=>o.id));
  const nextOrders=new Set((current.triggerOrders??[]).filter(o=>!o.orderedIds).map(o=>o.id));
  for(const id of priorOrders)if(!nextOrders.has(id))decision("trigger-order",id,"");
  for(const id of nextOrders)if(!priorOrders.has(id))decision("trigger-order","",id);
  if(current.revealedFlip?.id&&current.revealedFlip.id!==previous.revealedFlip?.id&&current.pendingLoser&&current.revealedFlip.catalogId!=="hidden")
    emit("damage-revealed",current.revealedFlip.id,{ownerId:current.pendingLoser,cardId:current.revealedFlip.id});
  if(coin&&coin.id!==coinDescriptor(previous)?.id)events.push(coin);
  const tieTransition=tieDescriptor(current,viewer,previous);
  if(tieTransition&&tieTransition.id!==tieDescriptor(previous,viewer)?.id)events.push(tieTransition);
  if(gameEnded&&previous.phase!=="result"){
    events.push(gameEnded);
    if(alternateWin)events.push(alternateWin);
  }
  if(isCompletedSeriesResult(current)&&!isCompletedSeriesResult(previous))emit("series-completed",current.id,{winnerId:current.seriesEnd?.winnerId??current.winner});
  const oldLogs=new Set((previous.log??[]).map(entry=>entry.id));
  const observations:TargetObservation[]=[];
  for(const entry of current.log??[]){
    if(oldLogs.has(entry.id))continue;
    if(String(entry.kind)==="chat")emit("chat",entry.id,{entryId:entry.id});
    const interaction=entry.interaction;
    if(!interaction||interaction.status!=="pending"||interaction.source.catalogId==="hidden"||!interaction.source.art||interaction.source.art.includes("/card-back.png"))continue;
    const targets:ObservedTarget[]=[];
    for(const target of interaction.targets){
      if(target.relation!=="target")continue;
      if(target.kind==="card"){
        if(target.card.catalogId==="hidden"||!target.card.art||target.card.art.includes("/card-back.png"))continue;
        targets.push(target.key.startsWith("effect:")?{kind:"effect",id:target.key.slice(7),key:target.key}:{kind:"card",id:target.card.id,key:target.key});
      }else{
        if(target.core.catalogId==="hidden"||!target.core.art||/(?:\/core-backs\/|\/bakucores\/backs\/)/.test(target.core.art))continue;
        const placement=current.placements.find(p=>p.core.id===target.core.id&&(p.revealed||p.attachedTo));
        if(placement)targets.push({kind:"core",id:placement.cell,key:target.key});
      }
    }
    if(targets.length)observations.push({effectId:interaction.effectId,sourceCardId:interaction.source.id,targets});
  }
  if(observations.length)emit("targets-observed","targets",{observations});
  return result;
}
