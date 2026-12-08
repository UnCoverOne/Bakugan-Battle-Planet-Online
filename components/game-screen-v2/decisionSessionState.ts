import type {CardChoices,MatchState} from "../../lib/game";
import type {ChoiceField,PendingCardChoice} from "../../lib/rules/choices";
import {validateChoices} from "../../lib/rules/choices";
import {assignChoice,choiceComplete,choiceValues,isPhysicalTarget,normalizeTargetField} from "./targetingState";

export type DecisionCommand=(action:"choice"|"cancel-choice"|"order-triggers",payload:Record<string,unknown>)=>Promise<void>;
export function localChoiceFields(pending:PendingCardChoice|undefined,playerId:string|undefined){
  return pending&&playerId&&!pending.answers[playerId]?pending.schema.fields.filter(f=>f.chooserId===playerId):[];
}
export function canCancelCardDecision(pending:PendingCardChoice|undefined,playerId:string|undefined){
  return Boolean(pending?.kind==="card-play"&&pending.cancellable!==false&&!pending.irreversibleInformation&&pending.controllerId===playerId&&!Object.keys(pending.answers).length);
}
/** Only an independent own-Hand discard/energize can use the native hand HUD.
 * Compound choices must keep all answers under the decision session owner. */
export function independentHandField(match:MatchState|null|undefined,playerId:string|undefined){
  if(!match||!playerId||match.triggerOrders?.some(r=>!r.orderedIds))return undefined;
  const fields=localChoiceFields(match.pendingChoice,playerId);
  if(fields.length!==1||canCancelCardDecision(match.pendingChoice,playerId))return undefined;
  const field=fields[0],player=match.players.find(p=>p.id===playerId);
  if(!player||field.kind!=="hand-cards"||!field.options.every(o=>o.disabled||player.hand.some(c=>c.id===o.id)))return undefined;
  // Card-type constraints belong to the full schema selection controller.
  if(field.cardTypeLimits?.length||field.maxPerCardType!=null)return undefined;
  return field.id==="discardCardIds"||field.id==="handCardIds"&&field.minimum===0&&field.maximum===1&&/Energize/i.test(field.label)?field:undefined;
}
export function decisionFields(match:MatchState|null|undefined,playerId:string|undefined){
  const own=localChoiceFields(match?.pendingChoice,playerId);
  const native=independentHandField(match,playerId);
  return own.filter(f=>f!==native).map(f=>normalizeTargetField(f,match));
}
export function decisionPresentation(field:ChoiceField,match:MatchState|null|undefined,playerId?:string){
  if(isPhysicalTarget(field,match,playerId))return "physical";
  if((field.kind==="confirm"||field.id==="empower")&&field.maximum===1&&field.options.length>0&&field.options.every(o=>o.id==="yes"||o.id==="no"))return "binary";
  if(field.kind==="number"&&field.maximum===1&&field.options.every(o=>Number.isFinite(Number(o.id))))return "number";
  if(field.kind==="deck-order"&&(field.viewerOnly||field.maximum===0||field.maximum>=field.options.filter(o=>!o.disabled).length))return "order";
  return "options";
}
export function legalNumberOptions(field:ChoiceField){return field.options.filter(o=>!o.disabled&&Number.isFinite(Number(o.id))).map(o=>o.id).sort((a,b)=>Number(a)-Number(b));}
export function orderedTriggerIdsForSubmission(resolutionIds:readonly string[],legalIds:readonly string[]){
  if(resolutionIds.length!==legalIds.length||new Set(resolutionIds).size!==legalIds.length||!legalIds.every(id=>resolutionIds.includes(id)))return null;
  return [...resolutionIds].reverse();
}
export function moveDecisionId(ids:readonly string[],id:string,target:string){
  const from=ids.indexOf(id),to=ids.indexOf(target);
  if(from<0||to<0||from===to)return [...ids];
  const next=[...ids];next.splice(from,1);next.splice(to,0,id);return next;
}
export function completedChoiceAnswers(fields:readonly ChoiceField[],answers:CardChoices){
  let next={...answers};
  for(const field of fields){
    if(field.kind!=="deck-order"||!field.viewerOnly&&!field.orderRemainder)continue;
    const ids=field.viewerOnly?field.options.filter(o=>!o.disabled).map(o=>o.id):choiceValues(next,field);
    const chosen=(typeof next.deckCardId==="string"?[next.deckCardId]:next.deckCardIds??[]).filter(id=>ids.includes(id));
    next=assignChoice(next,field,[...chosen,...ids.filter(id=>!chosen.includes(id))].slice(0,field.maximum));
  }
  return next;
}
export function canSubmitDecision(pending:PendingCardChoice,playerId:string,fields:readonly ChoiceField[],answers:CardChoices){
  try{validateChoices(pending.schema,playerId,completedChoiceAnswers(fields,answers));return true;}catch{return false;}
}
export function nextDecisionField(fields:readonly ChoiceField[],completed:readonly string[],answers:CardChoices){
  return fields.find(f=>!completed.includes(String(f.id))||!choiceComplete(answers,f));
}
export function decisionWaiting(match:MatchState|null|undefined,playerId:string){
  const pending=match?.pendingChoice;
  if(pending&&!localChoiceFields(pending,playerId).length)return pending.schema.simultaneous?"Waiting for remaining decisions.":"Waiting for opponent’s decision.";
  if(match?.triggerOrders?.some(r=>!r.orderedIds)&&!match.triggerOrders.some(r=>r.controllerId===playerId&&!r.orderedIds))return "Waiting for opponent to order effects.";
  return "";
}
