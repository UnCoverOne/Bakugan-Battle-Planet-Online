import type {CardChoices} from "../game";
import type {GameCommand} from "../engine/types";
import {normalizeTestIntervention,type TestIntervention} from "./intervention-validation";

export const TEST_HISTORY_LIMIT=160;
export const TEST_HISTORY_BYTES=262144;
export const TEST_CHECKPOINT_LIMIT=32;
export const TEST_ACTORS=["test-a","test-b","system"] as const;
export type TestActor=typeof TEST_ACTORS[number];
export type TestHistoryNode={id:number;parent:number;actor:TestActor;command:GameCommand|{type:"TEST_INTERVENTION"};intervention?:TestIntervention;fingerprint:string;clock:number;phase:string;turn:number;fault?:string};
export type TestCheckpoint={node:number;name:string};
export type TestHistory={schema:1|2;cursor:number;nodes:TestHistoryNode[];checkpoints:TestCheckpoint[]};
export const emptyTestHistory=():TestHistory=>({schema:2,cursor:0,nodes:[],checkpoints:[]});
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("Invalid test history object.");return v as Record<string,unknown>;};
const integer=(v:unknown,min:number,max:number):number=>{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)throw Error("Invalid test history number.");return v;};
const str=(v:unknown,max=200):string=>{if(typeof v!=="string"||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error("Invalid test history text.");return v;};
const list=(v:unknown,max=40)=>{if(!Array.isArray(v)||v.length>max)throw Error("Invalid test history list.");return v;};
const ids=(v:unknown)=>list(v,80).map(x=>str(x));
const choiceStrings=["sourceBakuganId","targetBakuganId","secondaryTargetBakuganId","targetEffectId","targetCardId","targetPlayerId","targetHeroId","targetEvoId","targetEnergyId","coreCell","secondaryCoreCell","deckCardId","eventCardId","syncCardId","mode","paymentMode","keepBakuGearId"] as const;
const choiceLists=["targetCardIds","targetEnergyIds","discardCardIds","handCardIds","orderedCardIds","deckCardIds"] as const;
function choices(v:unknown):CardChoices{
 const input=record(v),out:CardChoices={};
 for(const key of choiceStrings)if(input[key]!==undefined){
  // Mode can be multi-select until the shared choice schema merges it.
  if(key==="mode"&&Array.isArray(input[key]))Object.assign(out,{mode:ids(input[key])});
  else Object.assign(out,{[key]:str(input[key])});
 }
 for(const key of choiceLists)if(input[key]!==undefined)out[key]=ids(input[key]);
 if(input.xValue!==undefined)out.xValue=integer(input.xValue,0,100000);
 if(input.confirmed!==undefined){if(typeof input.confirmed!=="boolean")throw Error("Invalid confirmation.");out.confirmed=input.confirmed;}
 if(input.empower!==undefined){if(typeof input.empower!=="boolean"&&typeof input.empower!=="string")throw Error("Invalid Empower choice.");out.empower=typeof input.empower==="boolean"?input.empower:str(input.empower);}
 // Simultaneous answers are assembled by the reducer, not accepted from clients.
 return out;
}
export function normalizeTestCommand(value:unknown,actor:TestActor):GameCommand{
 const c=record(value),type=c.type;
 if(actor==="system"&&type!=="RESOLVE_DEADLINE"&&type!=="BEGIN_CORE_PLACEMENT")throw Error("Unsupported system test command.");
 if(actor!=="system"&&type==="RESOLVE_DEADLINE")throw Error("Only the test clock may resolve a deadline.");
 switch(type){
  case "SET_LOBBY_READY":if(typeof c.ready!=="boolean")throw Error("Invalid ready state.");return {type,ready:c.ready};
  case "START_MATCH":case "BEGIN_CORE_PLACEMENT":case "DRAW_TURN_CARD":case "DRAW_PENDING_CARD":case "CONFIRM_ROLL":case "ACTIVATE_REROLL":case "CANCEL_CARD_CHOICE":case "PASS_PRIORITY":case "COMPLETE_COIN_FLIP":case "REVEAL_DAMAGE_FLIP":case "NEXT_TURN":case "START_NEXT_SERIES_GAME":case "ACK_GAME_RESULT":case "CONCEDE":case "RESOLVE_DEADLINE":return {type};
  case "PLACE_CORE":return {type,coreId:str(c.coreId),cell:str(c.cell)};
  case "ENERGIZE":return c.cardId===undefined?{type}:{type,cardId:str(c.cardId)};
  case "TAP_ENERGY_CARD":return {type,cardId:str(c.cardId)};
  case "SELECT_BAKUGAN":return {type,bakuganId:str(c.bakuganId)};
  case "SELECT_ROLL_TARGET":return {type,cell:str(c.cell)};
  case "ACTIVATE_FUSION":return {type,bakuganId:str(c.bakuganId),...(c.requirement===undefined?{}:{requirement:str(c.requirement)})};
  case "PREPARE_CARD_PLAY":case "PLAY_CARD":return {type,cardId:str(c.cardId),choices:choices(c.choices)};
  case "SUBMIT_CARD_CHOICE":return {type,choices:choices(c.choices)};
  case "ORDER_TRIGGERS":return {type,requestId:str(c.requestId),orderedIds:ids(c.orderedIds)};
  case "PLAY_DAMAGE_FLIP":return {type,...(c.cardId===undefined?{}:{cardId:str(c.cardId)}),choices:choices(c.choices)};
  case "DISCARD_TO_HAND_LIMIT":return {type,cardIds:ids(c.cardIds)};
  default:throw Error("Command is not available in isolated testing.");
 }
}
export function normalizeTestActor(value:unknown):TestActor{
 if(!TEST_ACTORS.includes(value as TestActor))throw Error("Unknown test actor.");return value as TestActor;
}
export function checkpointName(value:unknown){return str(value,60).trim();}
export function validateTestHistory(value:unknown):TestHistory{
 const h=record(value);if(h.schema!==1&&h.schema!==2)throw Error("Unsupported test history version.");
 const nodes=list(h.nodes,TEST_HISTORY_LIMIT).map((value,index):TestHistoryNode=>{
  const n=record(value),id=integer(n.id,index+1,index+1),parent=integer(n.parent,0,id-1),actor=normalizeTestActor(n.actor),fingerprint=str(n.fingerprint,16);
  if(!/^[a-f0-9]{16}$/.test(fingerprint))throw Error("Invalid test history fingerprint.");
  const isIntervention=record(n.command).type==="TEST_INTERVENTION";
  if(isIntervention&&(h.schema!==2||actor!=="system"))throw Error("Only schema 2 system history may contain interventions.");
  if(!isIntervention&&n.intervention!==undefined)throw Error("Unexpected intervention in command history.");
  const command=isIntervention?{type:"TEST_INTERVENTION" as const}:normalizeTestCommand(n.command,actor);
  const intervention=isIntervention?normalizeTestIntervention(n.intervention):undefined;
  return {id,parent,actor,command,...(intervention?{intervention}:{}),fingerprint,clock:integer(n.clock,1600000000000,1900000000000),phase:str(n.phase,32),turn:integer(n.turn,0,100000),...(n.fault===undefined?{}:{fault:str(n.fault,160)})};
 });
 const checkpoints=list(h.checkpoints,TEST_CHECKPOINT_LIMIT).map(v=>{const c=record(v);return {node:integer(c.node,0,nodes.length),name:checkpointName(c.name)};});
 if(new Set(checkpoints.map(c=>c.node)).size!==checkpoints.length)throw Error("Duplicate test checkpoint.");
 const history:TestHistory={schema:h.schema as 1|2,cursor:integer(h.cursor,0,nodes.length),nodes,checkpoints};
 if(JSON.stringify(history).length>TEST_HISTORY_BYTES)throw Error("Test history exceeds its size limit.");
 return history;
}
export function historyPath(history:TestHistory,node=history.cursor):TestHistoryNode[]{
 const path:TestHistoryNode[]=[];for(let id=node;id;){const entry=history.nodes[id-1];if(!entry||entry.id!==id)throw Error("Unknown test timeline position.");path.push(entry);id=entry.parent;}return path.reverse();
}
export function historyChildren(history:TestHistory,node=history.cursor){return history.nodes.filter(n=>n.parent===node);}
