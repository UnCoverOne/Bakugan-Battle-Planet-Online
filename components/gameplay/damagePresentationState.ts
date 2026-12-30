import {alternateWinEffectPending,cardRerollTimingLegal,revealedFlipCanBePlayed,type MatchState} from "../../lib/game";
import {playerCanFlipDamage} from "../../lib/manualDamage";
import {cardPaymentModes} from "../../lib/rules/costs";
import {buildChoiceSchemaFromSpecs,schemaHasLegalCompletion} from "../../lib/rules/choices";
import {ruleDefinitionForCard} from "../../lib/rules/catalogue";
import type {RulesBackedMatchState} from "../../lib/rules/state";
import {hasPendingDraws} from "../../lib/drawQueue";
import {presentationContinuity} from "./presentationContinuity";

export const DAMAGE_PRESENTATION_TIMING={armorEnter:100,armorHold:550,armorExit:150,complete:400} as const;
export type DamageView={scope:string;ownerId:string;remaining:number;revealedId:string;canFlip:boolean;decision:boolean;canPlay:boolean;prompt:string};
export function damageDecisionBlocked(match:MatchState){
  return Boolean((match.flipPrePayment&&!match.flipPrePayment.ready)||match.pendingChoice||match.pendingCoinFlip||match.pendingReroll||match.pendingEffectPlay||
    match.triggerOrders?.some(request=>!request.orderedIds)||hasPendingDraws(match));
}
/** Lightweight semantic identity, independent of viewer-specific legal controls. */
export function damageIdentity(match:MatchState|null|undefined){
  if(!match||!match.pendingLoser||!match.players.some(p=>p.id===match.pendingLoser))return null;
  const rules=(match as RulesBackedMatchState).rules as (RulesBackedMatchState["rules"]&{damageResume?:unknown})|undefined;
  const active=match.phase==="damage"||(match.phase==="postDamage"&&Boolean(rules?.damageResume||match.pendingDamage>0));
  if(!active)return null;
  const ownerId=match.pendingLoser;
  return {scope:[match.id,match.gameNumber,match.turn,ownerId,match.damageOrigin,match.pendingEffectDamageResume?.sourceEffectId??""].join(":"),ownerId};
}
export function damageView(match:MatchState|null|undefined,viewerId?:string):DamageView|null{
  const identity=damageIdentity(match);if(!match||!identity)return null;
  const {ownerId}=identity,local=ownerId===(viewerId??match.players[0]?.id),blocked=damageDecisionBlocked(match);
  const flip=match.phase==="damage"?match.revealedFlip:undefined;
  const canFlip=local&&!blocked&&playerCanFlipDamage(match,ownerId);
  const decision=local&&!blocked&&Boolean(flip);
  let canPlay=false,reason="";
  if(decision&&flip){
    if(alternateWinEffectPending(match)||!revealedFlipCanBePlayed(match,ownerId,flip)||!cardRerollTimingLegal(match,ownerId,flip))reason="This Flip cannot be played.";
    else {
      const modes=cardPaymentModes(match,ownerId,flip);
      const definition=ruleDefinitionForCard(flip);
      const alternateCostIds=new Set(definition.play.costModifiers.flatMap(modifier=>modifier.kind==="cost-alternative"
        ?modifier.components.flatMap(component=>component.kind==="cost-discard"?[component.choiceId]:[]):[]));
      const announce=buildChoiceSchemaFromSpecs(match,ownerId,flip,definition.play.choices,"announce",{});
      const pay=buildChoiceSchemaFromSpecs(match,ownerId,flip,definition.play.choices.filter(choice=>!alternateCostIds.has(choice.id)),"pay",{});
      canPlay=schemaHasLegalCompletion(announce)&&schemaHasLegalCompletion(pay)&&modes.some(mode=>mode.legal);
      if(!canPlay)reason=modes.length>0&&modes.every(mode=>!mode.legal)?"No legal payment is available for this Flip.":"No legal choice is available for this Flip.";
    }
  }
  const name=match.players.find(p=>p.id===ownerId)?.name??"Opponent";
  return {...identity,remaining:Math.max(0,match.pendingDamage),revealedId:flip?.id??"",canFlip,decision,canPlay,
    prompt:blocked||match.phase!=="damage"?"":local?flip?reason||"Play or skip the revealed Flip.":canFlip?"Flip the top card of your Deck.":"Resolving damage…":
      flip?"Waiting for "+name+"'s Flip decision.":"Waiting for "+name+" to flip damage cards."};
}
export function damageAdjacent(before:MatchState,after:MatchState){
  return before.turn===after.turn&&presentationContinuity(before,after)==="adjacent";
}
/** The rules counter records actual capped Armor absorption independently of
 * card consumption, Stop effects, and unrelated changes to pending damage. */
export function armorReduction(before:MatchState,after:MatchState,ownerId:string){
  if(!damageAdjacent(before,after)||before.phase!=="damage"||before.pendingLoser!==ownerId||before.revealedFlip)return 0;
  const total=(state:MatchState)=>(state as RulesBackedMatchState).rules?.armorDamageReducedThisTurn?.[ownerId]??0;
  const delta=total(after)-total(before);
  return Number.isFinite(delta)&&delta>0?Math.min(delta,Math.max(0,before.pendingDamage-1)):0;
}
export function armorOpacity(elapsed:number,from=0,reduced=false){
  const {armorEnter,armorHold,armorExit}=DAMAGE_PRESENTATION_TIMING;
  if(elapsed<0||elapsed>=armorEnter+armorHold+armorExit)return 0;
  if(reduced)return 1;
  if(elapsed<armorEnter)return from+(1-from)*elapsed/armorEnter;
  if(elapsed<armorEnter+armorHold)return 1;
  return 1-(elapsed-armorEnter-armorHold)/armorExit;
}
