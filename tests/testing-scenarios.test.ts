import { temporaryAmount } from "../lib/rules/temporary";
import test from "node:test";
import assert from "node:assert/strict";
import {BAKUGAN,CARDS,CORES,CARD_BY_ID} from "../lib/data";
import {createTestRecipe,writeTestSession,readTestSession} from "../lib/testing/session";
import {createTestOpening} from "../lib/testing/opening";
import {scenarioFromOpening,changeScenarioPhase,moveScenarioCard} from "../lib/testing/scenario-model";
import {scenarioCardCount} from "../lib/testing/scenario";
import {readScenarioLibrary,saveScenario,deleteScenario,exportScenario,importScenario,scenarioLibraryKey} from "../lib/testing/scenario-library";
import {totalPower} from "../lib/game";
import {brawlCombatants,brawlIsEngaged} from "../components/gameplay/brawlState";
import {ruleDefinitionForCard} from "../lib/rules/catalogue";
const id="12345678-1234-4234-8234-123456789abc",seed="scenario-stage-2";
const standard=()=>createTestOpening(createTestRecipe(id,seed));
const config=()=>scenarioFromOpening(standard().match,"Scenario test");
const open=(value:ReturnType<typeof config>)=>createTestOpening(createTestRecipe(id,seed,value));
const storage=()=>{const data=new Map<string,string>();return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};};
test("standard opening converts to a versioned custom checkpoint with unique physical cards",()=>{
 const value=config(),a=open(value),b=open(value);
 assert.equal(a.fingerprint,b.fingerprint);assert.deepEqual(a.match,b.match);
 assert.equal(a.match.phase,"draw");assert.equal(a.match.placements.length,12);
 const cards=a.match.players.flatMap(p=>[...p.hand,...p.deckCards,...p.discard,...p.energyZone,...p.heroes,...p.bakugan.map(b=>b.character)]);
 assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
 assert.ok(a.match.players.every(p=>p.hand.length+p.deckCards.length===40));
 assert.deepEqual(a.match.players.map(p=>p.hand.map(c=>c.catalogId)),[value.players.A.zones.hand,value.players.B.zones.hand]);
});
test("all supported stable phases construct with consistent draw, selected and energy metadata",()=>{
 for(const phase of ["draw","energize","selection","preRoll","target","power","endPlay"] as const){
  const value=changeScenarioPhase(config(),phase);value.turn=4;
  const result=open(value).match;
  assert.equal(result.phase,phase);assert.equal(result.turn,4);assert.equal(result.drawPreparedTurn,4);
  assert.equal(result.players.every(p=>p.energizedThisTurn),!["draw","energize"].includes(phase));
  if(phase==="power")assert.ok(result.players.every(p=>p.bakugan.find(b=>b.id===result.selected[p.id])?.open));
 }
});
test("ordered zone movement, charged orientation, energy pool and card replacement are independent",()=>{
 const value=changeScenarioPhase(config(),"power"),p=value.players.A;
 const before=p.zones.hand[0];
 value.players.A=moveScenarioCard(p,"hand",0,"energy");value.players.A.uncharged=[0];value.players.A.energy=3;
 value.players.A=moveScenarioCard(value.players.A,"deck",0,"energy",0);
 assert.deepEqual(value.players.A.uncharged,[1]);
 const result=open(value).match.players[0];
 assert.equal(result.energyZone[1].catalogId,before);assert.equal(result.energy,3);assert.deepEqual(result.unchargedEnergyIds,[result.energyZone[1].id]);
 assert.equal(scenarioCardCount(value.players.A),40);assert.equal(p.zones.hand.length,5);
});
test("core attachments and temporary modifiers use the existing battlefield model without mutating catalogue",()=>{
 const snapshot=JSON.stringify({BAKUGAN,CARDS,CORES}),value=changeScenarioPhase(config(),"power");
 const slot=value.players.A.selected!;value.players.A.bakugan[slot].power=200;value.players.A.bakugan[slot].accuracy=0;value.players.A.bakugan[slot].doubleCore=100;value.placements[0].holder={seat:"A",slot};
 const state=open(value).match,b=state.players[0].bakugan[slot];
 assert.equal(state.placements[0].attachedTo,b.id);assert.deepEqual(b.heldCoreCells,[value.placements[0].cell]);assert.equal(temporaryAmount(state, b.id, "power"),200);
 assert.equal(b.rollAccuracy,0);assert.equal(b.doubleCoreChance,100);assert.ok(Number.isFinite(totalPower(state,"test-a")));
 assert.equal(JSON.stringify({BAKUGAN,CARDS,CORES}),snapshot);
});
test("malformed, inconsistent and unknown catalogue references are rejected",()=>{
 let v=config();v.players.A.zones.hand.pop();assert.throws(()=>open(v),/exactly 40/);
 v=config();v.placements[1].cell=v.placements[0].cell;assert.throws(()=>open(v),/distinct/);
 v=config();v.placements[0].cell="h999-999";assert.throws(()=>open(v),/connected/);
 v=config();v.placements[0].holder={seat:"A",slot:0};assert.throws(()=>open(v),/open Bakugan/);
 v=config();v.players.A.zones.hand[0]="unknown-card";assert.throws(()=>open(v),/Unknown or invalid/);
 v=config();v.players.A.bakugan[1].character=v.players.A.bakugan[0].character;assert.throws(()=>open(v),/distinct Bakugan/);
 v=config();v.players.A.zones.heroes.push(v.players.A.zones.hand.shift()!);if(CARD_BY_ID.get(v.players.A.zones.heroes[0])?.type!=="Hero"&&CARD_BY_ID.get(v.players.A.zones.heroes[0])?.type!=="Flip Hero")assert.throws(()=>open(v),/not a Hero/);
 v=changeScenarioPhase(config(),"power");v.players.A.bakugan[v.players.A.selected!].open=false;assert.throws(()=>open(v),/requires both/);
});
test("batch setup announces canonical Actions through the actual reducer, with no fabricated objects",()=>{
 const value=changeScenarioPhase(config(),"power");value.priority="A";value.starting="A";
 // Choose a reviewed, inexpensive Action without declaration/payment choices.
 const candidates=CARDS.filter(c=>c.type==="Action"&&typeof c.cost==="number"&&c.cost<=2&&/draw/i.test(c.effect)).filter(c=>{try{return !ruleDefinitionForCard(c).play.choices.some(c=>c.timing==="announce"||c.timing==="pay");}catch{return false;}});
 assert.ok(candidates.length);
 const card=candidates[0];value.players.A.zones.hand[0]=card.catalogId;value.players.A.energy=10;value.batch=[{seat:"A",handIndex:0}];
 const result=open(value);assert.ok(result.match.batch.some(b=>b.card.catalogId===card.catalogId&&b.kind==="card"));assert.equal(result.match.players[0].hand.length,4);assert.ok(result.commandCount>0);
 const again=open(value);assert.equal(again.fingerprint,result.fingerprint);
 value.batch.push({seat:"A",handIndex:0});assert.throws(()=>open(value),/same physical/);
});
test("library is account-scoped, bounded, exportable and independent of current recovery",()=>{
 const store=storage(),value=config(),recipe=createTestRecipe(id,seed,value),record={id,recipe,updatedAt:10};
 assert.deepEqual(readScenarioLibrary(store,"a"),[]);saveScenario(store,"a",record);assert.deepEqual(readScenarioLibrary(store,"a"),[record]);assert.deepEqual(readScenarioLibrary(store,"b"),[]);
 const result=open(value);assert.equal(writeTestSession(store,"a",{recipe,fingerprint:result.fingerprint}),true);
 const imported=importScenario(exportScenario(record),"87654321-4321-4321-8321-cba987654321",20);
 assert.deepEqual(imported.recipe.scenario,value);assert.notEqual(imported.id,id);saveScenario(store,"a",imported);assert.equal(readScenarioLibrary(store,"a").length,2);
 deleteScenario(store,"a",id);assert.equal(readScenarioLibrary(store,"a").length,1);assert.equal(readTestSession(store,"a").kind,"ready");
 assert.throws(()=>importScenario('{"schema":999}',id,0),/Unsupported/);assert.throws(()=>importScenario("x".repeat(70000),id,0),/too large/);
 store.data.set(scenarioLibraryKey("a"),"{bad");assert.throws(()=>saveScenario(store,"a",record));assert.equal(store.data.get(scenarioLibraryKey("a")),"{bad");
});

test("authored Power preview uses real statistics without fabricated roll records",()=>{
 const value=changeScenarioPhase(config(),"power"),state=open(value).match;
 assert.deepEqual(state.rolls,{});
 assert.equal(brawlIsEngaged(state),false);
 assert.equal(brawlIsEngaged(state,true),true);
 const views=brawlCombatants(state,"test-a",true);
 assert.equal(views.length,2);
 assert.ok(views.every(v=>v.roll.result===null&&v.participating&&v.statsAvailable));
 assert.equal(views[0].power,totalPower(state,"test-a"));
});
test("saved scenario references survive recovery and competing edits are rejected",()=>{
 const store=storage(),value=config(),recipe=createTestRecipe(id,seed,value),record={id,recipe,updatedAt:10};
 saveScenario(store,"a",record);
 const result=open(value),session={recipe,fingerprint:result.fingerprint,entryKey:"new:123",savedScenarioId:id,savedRevision:10};
 assert.ok(writeTestSession(store,"a",session));assert.deepEqual(readTestSession(store,"a"),{kind:"ready",record:session});
 saveScenario(store,"a",{...record,updatedAt:20},10);
 assert.throws(()=>saveScenario(store,"a",{...record,updatedAt:30},10),/changed or was deleted/);
 assert.equal(readScenarioLibrary(store,"a")[0].updatedAt,20);
});
