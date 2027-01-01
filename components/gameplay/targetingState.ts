import type {CardChoices,MatchState} from "../../lib/game";
import type {ChoiceField,ChoiceKind} from "../../lib/rules/choices";

export const TARGET_KINDS=new Set<ChoiceKind>(["batch-object","hero","evo","energy","bakugan","core","card","permanent-cards","player","hand-cards","discard-pile-cards"]);
export function choiceValues(answers:CardChoices,field:ChoiceField):string[]{
  const value=answers[field.id];
  return Array.isArray(value)?value.map(String):typeof value==="boolean"?[value?"yes":"no"]:value==null?[]:[String(value)];
}
export function assignChoice(answers:CardChoices,field:ChoiceField,values:string[]):CardChoices{
  const next={...answers};
  if(field.maximum>1||["discardCardIds","handCardIds","targetEnergyIds","orderedCardIds","targetCardIds","deckCardIds"].includes(field.id))Object.assign(next,{[field.id]:values});
  else if(field.id==="xValue"){if(values.length)next.xValue=Number(values[0]);else delete next.xValue;}
  else if(field.id==="confirmed"){if(values.length)next.confirmed=values[0]==="yes";else delete next.confirmed;}
  else Object.assign(next,{[field.id]:values[0]});
  return next;
}
export function canToggleTarget(field:ChoiceField,selected:readonly string[],id:string):boolean{
  const option=field.options.find(o=>o.id===id);
  if(!option||option.disabled)return false;
  if(selected.includes(id))return true;
  if(field.maximum===0||field.maximum>1&&selected.length>=field.maximum)return false;
  if(field.maximum!==1&&field.cardTypeLimits?.some(limit=>option.card&&limit.types.includes(option.card.type)&&field.options.filter(o=>selected.includes(o.id)&&o.card&&limit.types.includes(o.card.type)).length>=limit.maximum))return false;
  if(field.maxPerCardType!=null&&option.card?.type&&field.maximum!==1&&field.options.filter(o=>selected.includes(o.id)&&o.card?.type===option.card?.type).length>=field.maxPerCardType)return false;
  return true;
}
export function toggleChoice(answers:CardChoices,field:ChoiceField,id:string):CardChoices{
  const selected=choiceValues(answers,field);
  if(!canToggleTarget(field,selected,id))return answers;
  return assignChoice(answers,field,selected.includes(id)?selected.filter(v=>v!==id):field.maximum===1?[id]:[...selected,id]);
}
export function choiceComplete(answers:CardChoices,field:ChoiceField):boolean{
  const selected=choiceValues(answers,field);
  return selected.length>=field.minimum&&selected.length<=field.maximum&&new Set(selected).size===selected.length&&selected.every(id=>field.options.some(o=>o.id===id&&!o.disabled))&&!(field.cardTypeLimits??[]).some(limit=>field.options.filter(o=>selected.includes(o.id)&&o.card&&limit.types.includes(o.card.type)).length>limit.maximum)&&!(field.maxPerCardType!=null&&field.options.filter(o=>selected.includes(o.id)).some(o=>!o.card?.type||field.options.filter(p=>selected.includes(p.id)&&p.card?.type===o.card?.type).length>field.maxPerCardType!));
}
/** The chooser's own hand has a physical identity for each card. Never
 * manufacture identities for an opponent's concealed hand. */
export function normalizeTargetField(field:ChoiceField,match:MatchState|null|undefined):ChoiceField{
  if(field.id==="keepBakuGearId"&&field.kind==="mode")return {...field,kind:"permanent-cards"};
  if(field.kind==="card"&&field.options.length&&field.options.every(option=>match?.players.some(p=>p.discard.some(c=>c.id===option.id))))return {...field,kind:"discard-pile-cards"};
  return field;
}
export function isPhysicalTarget(field:ChoiceField,match:MatchState|null|undefined,playerId:string|undefined){
  if(!TARGET_KINDS.has(field.kind)||field.viewerOnly)return false;
  if(field.kind==="hand-cards"){
    const own=new Set(match?.players.find(p=>p.id===playerId)?.hand.map(c=>c.id)??[]);
    return field.options.every(o=>o.disabled||own.has(o.id));
  }
  return true;
}
export function discardTargetOwners(field:ChoiceField|undefined,match:MatchState|null|undefined,playerId:string|undefined):("player"|"opponent")[]{
  if(field?.kind!=="discard-pile-cards"||!match||!playerId)return [];
  const eligible=new Set(field.options.filter(o=>!o.disabled).map(o=>o.id));
  return match.players.filter(p=>p.discard.some(c=>eligible.has(c.id))).map(p=>p.id===playerId?"player":"opponent");
}
export type TargetIdentity={kind:"effect"|"bakugan"|"card"|"core"|"player";id:string};
export type TargetRepresentation={identity:TargetIdentity;zone:string;shape:"hex"|"rect"};
/** A single identity registry adapter, shared by every rendered surface.
 * Domain identity is distinct from the chosen representation. */
export function targetRepresentations(element:Element):TargetRepresentation[]{
  const zone=element.closest("[data-zone-kind]")?.getAttribute("data-zone-kind")??"";
  const values:TargetRepresentation[]=[];
  const add=(kind:TargetIdentity["kind"],attribute:string,shape:TargetRepresentation["shape"]="rect")=>{
    const id=element.getAttribute(attribute);if(id)values.push({identity:{kind,id},zone,shape});
  };
  if(zone==="batch"&&!element.hasAttribute("data-batch-terminal")){add("effect","data-rule-object-id","hex");add("card","data-card-id","hex");}
  if(zone==="character-card"){add("bakugan","data-bakugan-id");add("card","data-evo-card-id");if(!element.hasAttribute("data-evo-card-id"))add("card","data-card-id");}
  if(["hero","baku-gear","energy","hand","discard-browser","deck-browser"].includes(zone))add("card","data-card-id");
  if(element.hasAttribute("data-core-cell")&&!element.closest("[data-brawl-core]"))add("core","data-core-cell","hex");
  if(element.hasAttribute("data-target-player-id"))add("player","data-target-player-id");
  return values;
}
export const TARGET_REPRESENTATION_SELECTOR="[data-rule-object-id],[data-bakugan-id],[data-card-id],[data-core-cell],[data-target-player-id]";
export function fieldRepresentation(field:ChoiceField,representations:readonly TargetRepresentation[]):TargetRepresentation|undefined{
  const kind=field.kind;
  return representations.find(r=>{
    if(kind==="batch-object")return r.identity.kind==="effect";
    if(kind==="bakugan")return r.identity.kind==="bakugan";
    if(kind==="core")return r.identity.kind==="core";
    if(kind==="player")return r.identity.kind==="player";
    if(r.identity.kind!=="card")return false;
    if(kind==="hero")return r.zone==="hero";
    if(kind==="evo")return r.zone==="character-card";
    if(kind==="energy")return r.zone==="energy";
    if(kind==="hand-cards")return r.zone==="hand";
    if(kind==="discard-pile-cards")return r.zone==="discard-browser";
    if(kind==="deck-card"||kind==="deck-order")return r.zone==="deck-browser";
    return (kind==="card"||kind==="permanent-cards")&&["hero","baku-gear","character-card"].includes(r.zone);
  });
}
