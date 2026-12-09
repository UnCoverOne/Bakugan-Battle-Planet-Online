import type {GameCard,MatchState,PendingEffect,MatchLogEntry} from "../../lib/game";
import type {RuleObject} from "../../lib/rules/model";
import type {ChoiceKind} from "../../lib/rules/choices";
import {playerCanSelectRollTarget} from "../../lib/rolling";

export type BatchVisualCard=Pick<GameCard,"id"|"catalogId"|"name"|"displayName"|"art"|"type"|"hasProvidedScan">;
export type BatchVisualEffect=Pick<PendingEffect,"id"|"controllerId"|"kind"|"alternateWin"|"createdByEventId">&{card:BatchVisualCard};
export type BatchVisualTerminal=Omit<BatchTerminal,"effect">&{effect:BatchVisualEffect};
/** Only token rendering fields, never choice answers or executable rule data. */
export function batchVisualEffect(effect:PendingEffect):BatchVisualEffect{
  const {id,controllerId,kind,alternateWin}=effect;
  const {id:cardId,catalogId,name,displayName,art,type,hasProvidedScan}=effect.card;
  const card:BatchVisualCard=batchEffectIsPublic(effect)?{id:cardId,catalogId,name,displayName,art,type,hasProvidedScan}:{id:"",catalogId:"hidden",name:"Hidden effect",displayName:"Hidden effect",art:"",type:"Action"};
  return {id,controllerId,kind,alternateWin,card};
}
export type BatchStatus="pending"|"resolving"|"decision"|"resolved"|"negated";
export type BatchTerminal={id:string;effect:PendingEffect;status:"resolved"|"negated";index:number;logId:string};
export type BatchSnapshot={scope:string;version:number;effects:readonly PendingEffect[];log:readonly MatchLogEntry[]};
export function batchSnapshot(match:MatchState):BatchSnapshot{
  return {scope:match.id+":"+match.gameNumber,version:match.version,effects:[...match.batch].reverse(),log:match.log??[]};
}
/** A disappearance alone means nothing: undo, reset, projection and replay
 * seeking must never masquerade as successful resolution. */
export function batchDepartures(previous:BatchSnapshot,current:BatchSnapshot,mode:"live"|"replay"="live"):BatchTerminal[]{
  if(previous.scope!==current.scope||current.version<=previous.version||mode==="replay"&&current.version!==previous.version+1)return [];
  const previousLogs=new Set(previous.log.map(e=>e.id));
  const liveIds=new Set(current.effects.map(e=>e.id));
  const terminal=new Map<string,MatchLogEntry>();
  for(const entry of current.log){
    const interaction=entry.interaction;
    if(!previousLogs.has(entry.id)&&interaction&&(interaction.status==="resolved"||interaction.status==="negated"))terminal.set(interaction.effectId,entry);
  }
  return previous.effects.flatMap((effect,index)=>{
    const event=terminal.get(effect.id),status=event?.interaction?.status;
    if(liveIds.has(effect.id)||!event||(status!=="resolved"&&status!=="negated"))return [];
    return [{id:effect.id,effect:{...effect,card:event.interaction!.source},status,index,logId:event.id}];
  });
}
export function batchEffectStatus(match:MatchState,effect:PendingEffect):BatchStatus{
  const typed=effect as Partial<RuleObject>;
  if(effect.negated||typed.status==="negated")return "negated";
  if(typed.status==="resolved")return "resolved";
  if(match.pendingChoice?.pendingEffectId===effect.id||match.pendingChoice?.playRequest?.parentEffectId===effect.id
    ||match.pendingReroll?.sourceEffectId===effect.id||match.pendingEffectPlay?.parentEffectId===effect.id
    ||match.pendingEffectDamageResume?.sourceEffectId===effect.id&&Boolean(match.revealedFlip))return "decision";
  return typed.status==="resolving"||match.pendingCoinFlip?.sourceEffectId===effect.id||match.pendingEffectDamageResume?.sourceEffectId===effect.id?"resolving":"pending";
}
import {TARGET_KINDS as boardKinds} from "./targetingState";
export type BatchTargeting="normal"|"board"|"batch";
export function batchTargeting(match:MatchState,playerId:string|undefined,mode:"live"|"replay",activeKind?:ChoiceKind):BatchTargeting{
  if(mode==="replay"||!playerId)return "normal";
  if(activeKind==="batch-object")return "batch";
  if(activeKind&&boardKinds.has(activeKind))return "board";
  if(playerCanSelectRollTarget(match,playerId)||(match.pendingReroll?.playerId===playerId&&!match.pendingReroll.targetCell))return "board";
  // During the initial render before the choice HUD publishes, keep the full
  // sequence available for any imminent Batch selection.
  const field=match.pendingChoice?.schema.fields.find(f=>f.chooserId===playerId&&boardKinds.has(f.kind)&&!match.pendingChoice?.answers[playerId]);
  return field?.kind==="batch-object"?"batch":field?"board":"normal";
}
export function batchEffectIsPublic(effect:BatchVisualEffect):boolean{
  return !effect.createdByEventId?.startsWith("game-start:")&&effect.card.catalogId!=="hidden"&&Boolean(effect.card.art)&&!effect.card.art.includes("/card-back.png");
}
export function batchTokenLabel(effect:BatchVisualEffect,status:BatchStatus,next:boolean){
  return [batchEffectIsPublic(effect)?effect.card.displayName||effect.card.name:"Hidden effect",effect.kind==="trigger"?"Triggered ability":effect.kind==="copy"?"Copied effect":"Played card",effect.alternateWin?"Unrespondable":null,next?"Next to resolve":null,status==="decision"?"Awaiting decision":status].filter(Boolean).join(" · ");
}
