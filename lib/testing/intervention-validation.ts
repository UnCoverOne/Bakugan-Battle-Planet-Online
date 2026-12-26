/** Bounded, pure validation for administrator testing interventions. */
import {HEX_CELLS,type Phase} from "../game";
import {ZONES,type ScenarioZone,type Seat} from "./scenario";

export type TestCardLocation={zone:ScenarioZone|"evo"|"gear";slot?:number};
export type TestEdit=
 | {type:"set";scope:"match"|"player"|"bakugan"|"rules";field:string;value:unknown;seat?:Seat;slot?:number}
 | {type:"move-card";seat:Seat;cardId:string;to:TestCardLocation;index?:number}
 | {type:"replace-card";seat:Seat;cardId:string;catalogId:string}
 | {type:"add-card";seat:Seat;catalogId:string;to:TestCardLocation;index?:number;quantity?:number}
 | {type:"remove-card";seat:Seat;cardId:string}
 | {type:"duplicate-card";seat:Seat;cardId:string;to?:TestCardLocation;index?:number;quantity?:number}
 | {type:"clear-zone";seat:Seat;zone:TestCardLocation}
 | {type:"reorder-zone";seat:Seat;zone:TestCardLocation;cardIds:string[]}
 | {type:"replace-bakugan";seat:Seat;slot:number;catalogId:string}
 | {type:"replace-core";seat:Seat;slot:number;catalogId:string}
 | {type:"move-core";coreId:string;cell:string}
 | {type:"add-core";seat:Seat;catalogId:string;cell:string}
 | {type:"duplicate-core";coreId:string;cell:string}
 | {type:"remove-core";coreId:string}
 | {type:"replace-matrix-core";coreId:string;catalogId:string}
 | {type:"attach-core";coreId:string;bakuganId:string|null}
 | {type:"adjust";bakuganId:string;stat:"power"|"damage"|"FrostStrike"|"DoubleStrike"|"ShadowStrike";amount:number};
export type TestIntervention={label:string;edits:TestEdit[]};
export const TEST_EDIT_LIMIT=32;
export const TEST_EDIT_BYTES=32768;
export const TEST_EDIT_FIELD_LIMIT=16384;
export const TEST_PHASES:readonly Phase[]=["lobby","startingPlayer","placement","draw","energize","selection","preRoll","target","reroll","power","victor","damage","postDamage","retract","endPlay","charge","reset","handLimit","result"];

export const TEST_EDIT_MATCH_FIELDS=[
 "phase","stepLabel","turn","priority","startingPlayer","initialStartingPlayer","deadline",
 "drawPreparedTurn","drawReadyAt","drawDeadline","drawnPlayerIds","drawRemainingByPlayer",
 "selected","targets","rolls","pendingReroll","pendingCoinFlip","coinFlipResults",
 "pendingEffectDamageResume","pendingEffectPlay","pendingRerollOpenEvent",
 "rerollOpenedByEffect","rerollTargetByEffect","rerollUsage","rerollSequence",
 "repeatRollAfterReroll","nextCardCostReduction","nextCardEmpowerReduction",
 "nextCardEmpowerFree","temporaryVictorDiscards","passes","batch","pendingChoice",
 "triggerOrders","collectedEventKeys","gameStartEventedGame","placementTurn",
 "pendingDamage","pendingLoser","damageOrigin","damageFaction","revealedFlip",
 "teamAttack","pendingBrawlRetracts","delayedRetracts","copyNextAction",
 "brawlWinner","winner","resultReason","resultAcknowledgedBy",
 "victorByDamage","startingPlayerRevealedAt","startingPlayerCoinFlip",
 "informationEpoch","priorityEpoch"
] as const;
export const TEST_EDIT_PLAYER_FIELDS=[
 "name","energy","ready","connected","energizedThisTurn","unchargedEnergyIds",
 "energyRechargeLocks","deckShuffles","energizeStepActionsThisTurn",
 "energizedCardCountThisTurn","cardsPlayedThisTurn","playedCardCostsThisTurn",
 "playedCardTypesThisTurn","playedCardMechanicsThisTurn","factionsPlayedThisTurn",
 "discardedCardIdsThisTurn","revealedDeckCardId","revealedDeckCardIds"
] as const;
export const TEST_EDIT_BAKUGAN_FIELDS=["open","fused","rollAccuracy","doubleCoreChance","bPower","damage","openedTurn"] as const;
export const TEST_EDIT_RULE_FIELDS=[
 "modifiers","replacements","triggerUsage","costModifiers","delayedCardTriggers",
 "scheduledActions","ignoreArmorRating","armorDamageReducedThisTurn"
] as const;

const scalar=(value:unknown,name:string,max=160)=>{
 if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error("Invalid "+name+".");
 return value;
};
const seat=(s:unknown):Seat=>{if(s!=="A"&&s!=="B")throw Error("Choose Player A or B.");return s;};
const slot=(n:unknown,max:number)=>{if(!Number.isSafeInteger(n)||typeof n!=="number"||n<0||n>=max)throw Error("Invalid slot.");return n;};
const amount=(n:unknown,min:number,max:number)=>{if(typeof n!=="number"||!Number.isSafeInteger(n)||n<min||n>max)throw Error("Invalid numeric edit.");return n;};
const record=(v:unknown)=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const jsonValue=(value:unknown):unknown=>{
 const seen=new Set<object>();
 function visit(v:unknown,depth:number):void{
  if(depth>24)throw Error("Edit JSON is too deeply nested.");
  if(v===null||typeof v==="string"&&v.length<=TEST_EDIT_FIELD_LIMIT||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))return;
  if(typeof v!=="object")throw Error("Edit contains a non-JSON value.");
  if(seen.has(v))throw Error("Edit contains a circular reference.");
  seen.add(v);
  if(Array.isArray(v)){if(v.length>256)throw Error("Edit array is too large.");for(const child of v)visit(child,depth+1);}
  else{const entries=Object.entries(v);if(entries.length>256)throw Error("Edit object is too large.");for(const [key,child] of entries){if(["__proto__","prototype","constructor"].includes(key)||key.length>100)throw Error("Unsafe edit field.");visit(child,depth+1);}}
  seen.delete(v);
 }
 visit(value,0);
 const json=JSON.stringify(value);
 if(json===undefined||json.length>TEST_EDIT_FIELD_LIMIT)throw Error("Edit field exceeds its size limit.");
 return JSON.parse(json);
};
function location(v:unknown):TestCardLocation{
 if(!record(v))throw Error("Choose a card destination.");
 const l=v as Record<string,unknown>,zone=l.zone;
 if(![...ZONES,"evo","gear"].includes(zone as string))throw Error("Invalid card destination.");
 return zone==="evo"||zone==="gear"?{zone,slot:slot(l.slot,3)}:{zone:zone as ScenarioZone};
}
export function normalizeTestIntervention(input:unknown):TestIntervention{
 if(!record(input))throw Error("Invalid test intervention.");
 const v=input as Record<string,unknown>,label=scalar(v.label,"intervention label",80).trim();
 if(!Array.isArray(v.edits)||!v.edits.length||v.edits.length>TEST_EDIT_LIMIT)throw Error("Interventions require 1–"+TEST_EDIT_LIMIT+" edits.");
 const edits:TestEdit[]=v.edits.map(value=>{
  if(!record(value))throw Error("Invalid intervention operation.");
  const e=value as Record<string,unknown>;
  switch(e.type){
   case "set":{
    const scope=e.scope;if(!["match","player","bakugan","rules"].includes(scope as string))throw Error("Invalid edit scope.");
    const field=scalar(e.field,"edit field",80);
    const allowed=scope==="match"?TEST_EDIT_MATCH_FIELDS:scope==="player"?TEST_EDIT_PLAYER_FIELDS:scope==="bakugan"?TEST_EDIT_BAKUGAN_FIELDS:TEST_EDIT_RULE_FIELDS;
    if(!(allowed as readonly string[]).includes(field))throw Error("This engine field is not editable: "+field);
    return {type:"set",scope:scope as "match"|"player"|"bakugan"|"rules",field,value:jsonValue(e.value),...(scope==="player"||scope==="bakugan"?{seat:seat(e.seat)}:{}),...(scope==="bakugan"?{slot:slot(e.slot,3)}:{})};
   }
   case "move-card":return {type:"move-card",seat:seat(e.seat),cardId:scalar(e.cardId,"card instance"),to:location(e.to),...(e.index===undefined?{}:{index:amount(e.index,0,100)})};
   case "replace-card":return {type:"replace-card",seat:seat(e.seat),cardId:scalar(e.cardId,"card instance"),catalogId:scalar(e.catalogId,"catalogue card")};
   case "add-card":return {type:"add-card",seat:seat(e.seat),catalogId:scalar(e.catalogId,"catalogue card"),to:location(e.to),...(e.index===undefined?{}:{index:amount(e.index,0,1000)}),...(e.quantity===undefined?{}:{quantity:amount(e.quantity,1,32)})};
   case "remove-card":return {type:"remove-card",seat:seat(e.seat),cardId:scalar(e.cardId,"card instance")};
   case "duplicate-card":return {type:"duplicate-card",seat:seat(e.seat),cardId:scalar(e.cardId,"card instance"),...(e.to===undefined?{}:{to:location(e.to)}),...(e.index===undefined?{}:{index:amount(e.index,0,1000)}),...(e.quantity===undefined?{}:{quantity:amount(e.quantity,1,32)})};
   case "reorder-zone":{if(!Array.isArray(e.cardIds)||e.cardIds.length>1000)throw Error("Invalid zone order.");return {type:"reorder-zone",seat:seat(e.seat),zone:location(e.zone),cardIds:e.cardIds.map(id=>scalar(id,"card instance"))};}
   case "clear-zone":return {type:"clear-zone",seat:seat(e.seat),zone:location(e.zone)};
   case "replace-bakugan":return {type:"replace-bakugan",seat:seat(e.seat),slot:slot(e.slot,3),catalogId:scalar(e.catalogId,"Character")};
   case "replace-core":return {type:"replace-core",seat:seat(e.seat),slot:slot(e.slot,HEX_CELLS.length),catalogId:scalar(e.catalogId,"BakuCore")};
   case "add-core":return {type:"add-core",seat:seat(e.seat),catalogId:scalar(e.catalogId,"BakuCore"),cell:scalar(e.cell,"Hide Matrix cell")};
   case "duplicate-core":return {type:"duplicate-core",coreId:scalar(e.coreId,"BakuCore"),cell:scalar(e.cell,"Hide Matrix cell")};
   case "remove-core":return {type:"remove-core",coreId:scalar(e.coreId,"BakuCore")};
   case "replace-matrix-core":return {type:"replace-matrix-core",coreId:scalar(e.coreId,"BakuCore"),catalogId:scalar(e.catalogId,"BakuCore")};
   case "move-core":return {type:"move-core",coreId:scalar(e.coreId,"BakuCore"),cell:scalar(e.cell,"Hide Matrix cell")};
   case "attach-core":return {type:"attach-core",coreId:scalar(e.coreId,"BakuCore"),bakuganId:e.bakuganId===null?null:scalar(e.bakuganId,"Bakugan")};
   case "adjust":return {type:"adjust",bakuganId:scalar(e.bakuganId,"Bakugan"),stat:(["power","damage","FrostStrike","DoubleStrike","ShadowStrike"].includes(e.stat as string)?e.stat:(()=>{throw Error("Unknown adjustment.");})()) as "power"|"damage"|"FrostStrike"|"DoubleStrike"|"ShadowStrike",amount:amount(e.amount,-10000,10000)};
   default:throw Error("Unsupported administrator intervention.");
  }
 });
 const edit={label,edits};
 if(JSON.stringify(edit).length>TEST_EDIT_BYTES)throw Error("Intervention exceeds its size limit.");
 return edit;
}
