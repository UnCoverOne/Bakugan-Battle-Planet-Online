import { combatants } from "./combatants";
import type {Bakugan,CardChoices,Core,GameCard,MatchState,PendingEffect} from "./game";

/** A historical reference contains only information that was public when observed.
 * Never use private hand/deck/energy contents to resolve a historical target. */
export type PreviewOutcome="destroyed"|"negated"|"returned"|"discarded"|"attached"|"removed"|"increased"|"decreased";
export type InteractionTarget=(
  {kind:"card";card:GameCard}|{kind:"core";core:Core}
)&{key:string;relation:"target"|"affected";outcome?:PreviewOutcome;detail?:string};
export type GameplayInteraction={effectId:string;source:GameCard;targets:InteractionTarget[];status:"pending"|"resolved"|"negated"};
export function publicCardSnapshot(c:GameCard):GameCard{
  const {id,catalogId,number,name,displayName,faction,factions,type,cost,rarity,effect,mechanics,bPower,damage,coreTypes,evolvesFrom,art,hasProvidedScan,collectorNumber,armorRating,fusionPairId,fusionFace}=c;
  return {id,catalogId,number,name,displayName,faction,factions:[...(factions??[])],type,cost,rarity,effect,mechanics:[...(mechanics??[])],bPower,damage,coreTypes:[...(coreTypes??[])],evolvesFrom,art,hasProvidedScan,collectorNumber,armorRating,fusionPairId,fusionFace};
}
const known=(card:GameCard|undefined):card is GameCard=>Boolean(card&&card.catalogId!=="hidden"&&card.art);
export function publicBakuganCard(b:Bakugan):GameCard|undefined{
  // Closed Characters are hidden during the Batch. Previously played Evos can
  // be shown only when the projected state actually exposes that printing.
  if(!b.open)return undefined;
  const c=b.evoStack.at(-1)??(b.fused?b.fusionCharacter:undefined)??b.character;
  return known(c)?c:undefined;
}
export function publicPermanentCards(state:MatchState):GameCard[]{
  return state.players.flatMap(p=>[...p.heroes,...combatants(p).flatMap(b=>[...b.evoStack,...(b.bakuGear??[])])]).filter(known);
}
export function publicInteractionCards(state:MatchState):GameCard[]{
  return [...publicPermanentCards(state),...state.players.flatMap(p=>[...p.discard,...combatants(p).map(publicBakuganCard).filter(known)]),...state.batch.filter(e=>!e.createdByEventId?.startsWith("game-start:")).map(e=>e.card)].filter(known);
}
export function cardInteractionTarget(card:GameCard,relation:InteractionTarget["relation"]="target",outcome?:PreviewOutcome,detail?:string):InteractionTarget{
  return {kind:"card",key:"card:"+card.id+":"+card.catalogId,card:publicCardSnapshot(card),relation,outcome,detail};
}
export function coreInteractionTarget(core:Core,relation:InteractionTarget["relation"]="target",outcome?:PreviewOutcome):InteractionTarget{
  return {kind:"core",key:"core:"+core.id,core:structuredClone(core),relation,outcome};
}
export function mergeInteractionTargets(previous:readonly InteractionTarget[],next:readonly InteractionTarget[]):InteractionTarget[]{
  const result=new Map(previous.map(t=>[t.key,t]));
  for(const t of next){const old=result.get(t.key);result.set(t.key,old?{...old,...t,relation:old.relation==="target"?"target":t.relation,outcome:t.outcome??old.outcome,detail:t.detail??old.detail}:t);}
  return [...result.values()];
}
export function selectedInteractionTargets(state:MatchState,choices:CardChoices,includeEvoRecipient=false):InteractionTarget[]{
  const result:InteractionTarget[]=[];
  const ids=new Set([choices.targetCardId,choices.targetHeroId,choices.targetEvoId,...(choices.targetCardIds??[])].filter(Boolean));
  for(const card of publicInteractionCards(state))if(ids.has(card.id))result.push(cardInteractionTarget(card));
  const bIds=new Set([choices.targetBakuganId,choices.secondaryTargetBakuganId,includeEvoRecipient?choices.sourceBakuganId:undefined].filter(Boolean));
  for(const b of state.players.flatMap(p=>combatants(p))){if(!bIds.has(b.id))continue;const c=publicBakuganCard(b);if(c)result.push(cardInteractionTarget(c));}
  const effect=state.batch.find(e=>e.id===choices.targetEffectId);
  if(effect&&known(effect.card)&&!effect.createdByEventId?.startsWith("game-start:"))result.push({...cardInteractionTarget(effect.card),key:"effect:"+effect.id});
  for(const p of state.placements){if((p.cell===choices.coreCell||p.cell===choices.secondaryCoreCell)&&(p.revealed||p.attachedTo)&&p.core.catalogId!=="hidden")result.push(coreInteractionTarget(p.core));}
  // Simultaneous private choices and hand/deck/energy IDs are intentionally excluded.
  return mergeInteractionTargets([],result);
}
export function effectInteraction(state:MatchState,effect:PendingEffect,status:GameplayInteraction["status"]):GameplayInteraction|undefined{
  if(!known(effect.card)||effect.createdByEventId?.startsWith("game-start:"))return undefined;
  const live=status==="pending"?selectedInteractionTargets(state,effect.choices,effect.card.type==="Evo"):[];
  return {effectId:effect.id,source:publicCardSnapshot(effect.card),targets:mergeInteractionTargets(effect.previewTargets??[],live),status};
}
export function interactionTargetLabel(t:InteractionTarget){return t.kind==="card"?t.card.displayName||t.card.name:t.core.name;}
