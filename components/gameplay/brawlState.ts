import {findCombatant} from "../../lib/combatants";
import type { Bakugan, Core, GameCard, MatchState, PendingEffect, PlayerState, RollOutcome } from "../../lib/game";
import { activeAttackDamageModifiers, evaluateBakuganCharacteristics, type AppliedModifier } from "../../lib/rules/modifiers";
import { effectiveBakucoreCells, effectiveBakuganFactions } from "../../lib/rules/derived-characteristics";
import { ruleDefinitionForCard } from "../../lib/rules/catalogue";
import type { RulesBackedMatchState } from "../../lib/rules/state";
import type { AbilityDefinition, RuleAction } from "../../lib/rules/model";
import { cardTimelineEntries } from "../../lib/chat";
import { publicInteractionCards } from "../../lib/gameplay-interactions";

export const BRAWL_PHASES = new Set(["power","victor","damage","postDamage","retract"]);
export const BRAWL_PREVIEW_PHASES = new Set(["power","victor"]);
export type BrawlVictorStat = "power" | "damage";
export function brawlVictorStat(match: Pick<MatchState,"victorByDamage"> | null | undefined): BrawlVictorStat {
  return match?.victorByDamage ? "damage" : "power";
}

export type BrawlRollView = {
  status:"closed"|"open"|"pending"; label:string; coreCount:number;
  result:RollOutcome["result"]|null; note:string; reroll:boolean; coreTypes:Core["type"][];
};
export function brawlRollView(roll:RollOutcome|undefined):BrawlRollView {
  if(!roll)return {status:"pending",label:"Roll pending",coreCount:0,result:null,note:"Roll pending",reroll:false,coreTypes:[]};
  const closed=roll.result==="miss-closed";
  // Captured cells, rather than a probabilistic double-core flag or current attachments,
  // are the final historical pickup outcome after collision resolution.
  const coreCount=closed?0:new Set(roll.cores??[]).size;
  const label=closed?"Closed":coreCount===0?"Open — No Core":coreCount===1?"Open — Single Core":coreCount===2?"Open — Double Core":`Open — ${coreCount} Cores`;
  const detail:Record<RollOutcome["result"],string>={"miss-closed":"Missed","open-no-core":"Opened without a Core","intended-core":"Hit target","overshoot":"Overshot","undershoot":"Undershot","skew-left":"Skew left","skew-right":"Skew right","path-intercept":"Path interception"};
  return {status:closed?"closed":"open",label,coreCount,result:roll.result,note:[detail[roll.result],roll.note,...(roll.collisionDecisions??[]).map(d=>d.kind==="primary-contested"?"Contested Core":"Secondary Core yielded"),roll.rerollSource?"Reroll: "+roll.rerollSource:""].filter(Boolean).join(" · "),reroll:Boolean(roll.rerollSource||roll.rerollSequence),coreTypes:!closed&&roll.capturedCoreTypes?.length===coreCount?[...roll.capturedCoreTypes]:[]};
}
export function brawlRollLabel(result:RollOutcome["result"]|null|undefined){
  return result==="miss-closed"?"Closed":result==="open-no-core"?"Open — No Core":result?"Open":"Roll pending";
}

export type BrawlSource =
  | {kind:"card";id:string;card:GameCard}
  | {kind:"core";id:string;core:Core;cell:string}
  | {kind:"system";id:string;label:string};
export type BrawlContribution =
  | {kind:"base"|"modifier"|"prevented";id:string;stat:AppliedModifier["stat"];amount:number;record?:AppliedModifier}
  | {kind:"ability";id:string;text:string;scope:"intrinsic"|"attached"|"controller"|"scheduled"|"granted"}
  | {kind:"note";id:string;text:string};
export type BrawlSourceRow={source:BrawlSource;contributions:BrawlContribution[]};
export type BrawlCombatantView={
  playerId:string;playerName:string;bakuganId:string;bakuganName:string;card:GameCard;
  factions:ReturnType<typeof effectiveBakuganFactions>;participating:boolean;statsAvailable:boolean;roll:BrawlRollView;
  power:number;damage:number;basePower:number;baseDamage:number;
  keywords:{name:"FrostStrike"|"ShadowStrike"|"DoubleStrike";amount?:number}[];
  sources:BrawlSourceRow[];
};

function activeBakugan(match:MatchState,player:PlayerState):Bakugan|null{
  return findCombatant(player,match.selected[player.id])??null;
}
export function brawlTopCard(bakugan:Bakugan):GameCard{
  return bakugan.evoStack.at(-1)??(bakugan.fused?bakugan.fusionCharacter:undefined)??bakugan.character;
}
function publicCard(card:GameCard|undefined):card is GameCard{
  return Boolean(card&&card.catalogId!=="hidden"&&card.name.toLowerCase()!=="hidden card"&&card.art&&!card.art.includes("/card-back.png"));
}
/** Never resolve a modifier source from hidden hand, deck or face-down Energy.
 * Public history is instance-specific, including cards that have left play. */
export function publicBrawlCards(match:MatchState|null|undefined):GameCard[]{
  if(!match)return [];
  const rules=(match as RulesBackedMatchState).rules;
  // Do not accept catalogue-based legacy timeline guesses as instance identity.
  const history=cardTimelineEntries(match).flatMap(e=>e.interaction?.source?[e.interaction.source]:e.cardInstanceId===e.card.id?[e.card]:[]);
  return [...new Map([
    ...history,...publicInteractionCards(match),
    ...(rules?.delayedCardTriggers??[]).map(e=>e.card),
    ...(rules?.scheduledActions??[]).map(e=>e.card),
  ].filter(publicCard).map(c=>[c.id,c])).values()];
}
export function brawlIsEngaged(match:MatchState|null|undefined,authoredCheckpoint=false){
  if(!match||!BRAWL_PREVIEW_PHASES.has(match.phase)||match.players.length!==2)return false;
  const entries=match.players.map(p=>({bakugan:activeBakugan(match,p),roll:match.rolls[p.id]}));
  return entries.every(({bakugan,roll})=>Boolean(bakugan&&(roll?bakugan.id===roll.bakuganId:authoredCheckpoint)))&&entries.some(({bakugan,roll})=>Boolean(bakugan?.open&&(roll?roll.result!=="miss-closed":authoredCheckpoint)));
}
const combatTriggerEvents=new Set(["VICTOR_DECLARED","ATTACK_CREATED","ATTACK_DAMAGE_DEALT","TEAM_ATTACK_STARTED","TEAM_ATTACK_COMPLETED"]);
/** These are descriptions of available abilities, not assertions that a
 * conditional trigger has fired. Pure static numeric grants are represented
 * by evaluated contributions instead of duplicate printed text. */
function hasNonNumericAction(action:RuleAction):boolean{
  if(action.kind==="conditional")return action.whenTrue.some(hasNonNumericAction)||Boolean(action.whenFalse?.some(hasNonNumericAction));
  if(action.kind==="sequence")return action.effects.some(hasNonNumericAction);
  return action.kind!=="modify-stat"&&action.kind!=="grant-keyword"&&action.kind!=="continuous";
}
function abilityText(ability:AbilityDefinition):string{
  return [...new Set(ability.instructions.map(i=>i.sourceText.trim()).filter(Boolean))].join(" ");
}

export function brawlCombatantView(match:MatchState,player:PlayerState,publicCards=publicBrawlCards(match),authoredCheckpoint=false):BrawlCombatantView|null{
  const bakugan=activeBakugan(match,player);
  if(!bakugan)return null;
  const card=brawlTopCard(bakugan),recordedRoll=match.rolls[player.id];
  const held=match.placements.filter(p=>p.attachedTo===bakugan.id);
  const roll:BrawlRollView=authoredCheckpoint&&!recordedRoll
    ?{status:bakugan.open?"open":"closed",label:bakugan.open?"Configured open":"Configured closed",coreCount:held.length,result:null,note:"Authored checkpoint — no historical roll recorded",reroll:false,coreTypes:held.map(p=>p.core.type)}
    :brawlRollView(recordedRoll);
  const participating=bakugan.open&&roll.status==="open";
  const basePower=card.bPower??bakugan.bPower,baseDamage=card.damage??bakugan.damage;
  const identity={playerId:player.id,playerName:player.name,bakuganId:bakugan.id,bakuganName:publicCard(card)?card.displayName||bakugan.name:bakugan.name||"Bakugan",card,factions:publicCard(card)?effectiveBakuganFactions(bakugan):[],participating,roll,basePower,baseDamage};
  const unavailable=(message:string):BrawlCombatantView=>({...identity,statsAvailable:false,power:0,damage:0,keywords:[],sources:[{source:{kind:"system",id:"unavailable",label:message},contributions:[]}]});
  // Closed or redacted characters must never invoke the catalogue evaluator.
  // Older replay snapshots with missing reviewed definitions stay readable
  // without inventing combat statistics.
  if(!participating)return unavailable("Closed — not participating");
  if(!publicCard(card))return unavailable("Statistics unavailable");
  let evaluated:ReturnType<typeof evaluateBakuganCharacteristics>;
  try{evaluated=evaluateBakuganCharacteristics(match,bakugan,player);}
  catch{return unavailable("Statistics unavailable for this snapshot");}
  const cards=new Map(publicCards.map(c=>[c.id,c]));
  const cores=new Map(effectiveBakucoreCells(match,bakugan,player).flatMap(cell=>{
    const p=match.placements.find(x=>x.cell===cell);
    return p&&p.core.catalogId!=="hidden"&&!/(?:\/core-backs\/|\/bakucores\/backs\/)/.test(p.core.art)?[[p.core.id,{kind:"core",id:p.core.id,core:p.core,cell} as const]]:[];
  }));
  const rows=new Map<string,BrawlSourceRow>();
  const row=(source:BrawlSource)=>{
    const key=source.kind+":"+source.id;
    let result=rows.get(key);
    if(!result){result={source,contributions:[]};rows.set(key,result);}
    return result;
  };
  const cardSource=(c:GameCard):BrawlSource=>({kind:"card",id:c.id,card:c});
  const base=row(cardSource(card));
  base.contributions.push({kind:"base",id:"base-power",stat:"power",amount:basePower},{kind:"base",id:"base-damage",stat:"damage",amount:baseDamage});
  const sourceFor=(m:AppliedModifier):BrawlSource=>{
    if(m.sourceCategory==="bakucore")return cores.get(m.sourceId)??{kind:"system",id:"core:"+m.sourceId,label:"Unidentified BakuCore"};
    const c=cards.get(m.sourceId);
    return c?cardSource(c):{kind:"system",id:m.sourceId,label:"Unattributed effect"};
  };
  if(participating){
    for (const modifier of activeAttackDamageModifiers(match, player, bakugan)) {
      const sourceId = "instanceId" in modifier.source ? modifier.source.instanceId : modifier.source.id;
      const source = cards.get(sourceId);
      if (modifier.amount) row(source ? cardSource(source) : {kind:"system",id:sourceId,label:"Attack effect"})
        .contributions.push({kind:"note",id:modifier.id,text:`${modifier.amount > 0 ? "+" : ""}${modifier.amount} [Damage] to attacks`});
    }
    for(const [kind,modifiers] of [["modifier",evaluated.applied],["prevented",evaluated.prevented]] as const){
      for(const m of modifiers){
        if(!m.amount)continue;
        row(sourceFor(m)).contributions.push({kind,id:m.id,stat:m.stat,amount:m.amount,record:m});
      }
    }
    for(const source of cores.values()){
      const coreRow=row(source);
      if(source.core.bakuGearCostReduction)coreRow.contributions.push({kind:"note",id:"gear-cost",text:`−${source.core.bakuGearCostReduction} [Energy] [BakuGear]`});
      if(!coreRow.contributions.length)coreRow.contributions.push({kind:"note",id:"no-bonus",text:"No active bonus"});
    }
    // Final zero floors and older aggregate-only keyword flags are represented
    // explicitly, not assigned to a convenient but unrelated source.
    for(const stat of ["power","damage","frost"] as const){
      const initial=stat==="power"?basePower:stat==="damage"?baseDamage:0;
      const total=stat==="frost"?evaluated.frostStrike:evaluated[stat];
      const sum=initial+evaluated.applied.filter(m=>m.stat===stat).reduce((n,m)=>n+m.amount,0);
      if(sum!==total)row({kind:"system",id:"reconciliation",label:"Rules adjustment"}).contributions.push({kind:"modifier",id:"adjust-"+stat,stat,amount:total-sum});
    }
    for(const [stat,enabled] of [["shadow",evaluated.shadowStrike],["double",evaluated.doubleStrike]] as const){
      if(enabled&&!evaluated.applied.some(m=>m.stat===stat&&m.amount>0))row({kind:"system",id:"unattributed-keywords",label:"Unattributed effect"}).contributions.push({kind:"modifier",id:stat,stat,amount:1});
    }
  }
  const addAbilities=(source:GameCard,scope:"intrinsic"|"attached"|"controller",filter:(a:AbilityDefinition)=>boolean)=>{
    if(!publicCard(source))return;
    let abilities:AbilityDefinition[];
    try{abilities=ruleDefinitionForCard(source).abilities;}catch{return;}
    for(const ability of abilities){
      if(!filter(ability))continue;
      const grant=ability.presentationGrant;
      const text=grant?.text??abilityText(ability);
      if(text)row(cardSource(source)).contributions.push({kind:"ability",id:ability.id,text,scope:grant?.subject==="controller-bakugan"?"granted":scope});
    }
  };
  if(participating){
    const relevantAttached=(a:AbilityDefinition)=>a.kind!=="spell"&&(a.kind==="triggered"||a.kind==="activated"||a.instructions.some(i=>i.actions.some(hasNonNumericAction)));
    addAbilities(card,"intrinsic",relevantAttached);
    for(const gear of bakugan.bakuGear??[])addAbilities(gear,"attached",relevantAttached);
    // Hero triggers are controller-level abilities relevant to this combatant,
    // not granted/intrinsic keywords. Keep that distinction in the ledger.
    for(const hero of player.heroes)addAbilities(hero,"controller",a=>a.presentationGrant?.subject==="controller-bakugan"||(a.kind==="triggered"&&Boolean(a.trigger&&combatTriggerEvents.has(a.trigger.event)&&a.trigger.relationship!=="opponent"&&a.trigger.source!=="self")));
    const rules=(match as RulesBackedMatchState).rules;
    for(const watch of rules?.delayedCardTriggers??[]){
      if(watch.createdTurn===match.turn&&watch.controllerId===player.id&&combatTriggerEvents.has(watch.definition.event)&&publicCard(watch.card)){
        row(cardSource(watch.card)).contributions.push({kind:"ability",id:watch.id,text:watch.effectText,scope:"scheduled"});
      }
    }
    for(const action of rules?.scheduledActions??[]){
      if(action.createdTurn===match.turn&&action.controllerId===player.id&&publicCard(action.card)){
        row(cardSource(action.card)).contributions.push({kind:"ability",id:action.id,text:"After attack",scope:"scheduled"});
      }
    }
    if(rules?.ignoreArmorRating?.[player.id])row({kind:"system",id:"ignore-armor",label:"Controller effect"}).contributions.push({kind:"note",id:"ignore-armor",text:"Ignores Armor Rating"});
  }
  const keywords:BrawlCombatantView["keywords"]=[];
  if(participating&&evaluated.frostStrike>0)keywords.push({name:"FrostStrike",amount:evaluated.frostStrike});
  if(participating&&evaluated.shadowStrike)keywords.push({name:"ShadowStrike"});
  if(participating&&evaluated.doubleStrike)keywords.push({name:"DoubleStrike"});
  return {...identity,statsAvailable:true,power:evaluated.power,damage:evaluated.damage,keywords,sources:[...rows.values()].filter(r=>r.contributions.length>0)};
}
export function brawlCombatants(match:MatchState|null|undefined,playerId?:string,authoredCheckpoint=false):readonly BrawlCombatantView[]{
  if(!match||!brawlIsEngaged(match,authoredCheckpoint))return [];
  const local=match.players.find(p=>p.id===playerId)??match.players[0];
  const cards=publicBrawlCards(match);
  return [local,...match.players.filter(p=>p.id!==local.id)].map(p=>brawlCombatantView(match,p,cards,authoredCheckpoint)).filter((v):v is BrawlCombatantView=>Boolean(v));
}
export type BrawlStanding={kind:"ahead"|"tie"|"automatic"|"victor"|"unknown";playerId?:string;difference?:number};
export function brawlStanding(match:MatchState,views:readonly BrawlCombatantView[]):BrawlStanding{
  if(match.phase==="victor"&&match.brawlWinner)return {kind:"victor",playerId:match.brawlWinner};
  const [a,b]=views;
  if(!a||!b)return {kind:"tie"};
  if(a.participating!==b.participating)return {kind:"automatic",playerId:a.participating?a.playerId:b.playerId};
  if(!a.statsAvailable||!b.statsAvailable)return {kind:"unknown"};
  const stat=brawlVictorStat(match),difference=a[stat]-b[stat];
  return difference===0?{kind:"tie"}:{kind:"ahead",playerId:difference>0?a.playerId:b.playerId,difference:Math.abs(difference)};
}

export function orderedBatchEffects(
  match: MatchState | null | undefined,
): readonly PendingEffect[] {
  return [...(match?.batch ?? [])].reverse();
}

export function batchTopEffect(match: MatchState | null | undefined) {
  return match?.batch.at(-1) ?? null;
}

export function powerStepStatus(match: MatchState | null | undefined) {
  return {
    active: match?.phase === "power",
    priorityPlayerId: match?.phase === "power" ? match.priority : "",
    consecutivePasses: match?.phase === "power" ? match.passes.length : 0,
    batchCount: match?.phase === "power" ? match.batch.length : 0,
    topEffectId: match?.phase === "power" ? batchTopEffect(match)?.id ?? "" : "",
  };
}
