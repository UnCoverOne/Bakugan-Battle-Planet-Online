import test from "node:test";
import assert from "node:assert/strict";
import {createTestRecipe,writeTestSession,readTestSession} from "../lib/testing/session";
import {TestTimeline} from "../lib/testing/timeline";
import {TestTimeline as WorkerTestTimeline} from "../lib/testing/timeline-core";
import {normalizeTestIntervention,applyTestIntervention} from "../lib/testing/intervention";
import {normalizeTestIntervention as normalizeWorkerTestIntervention} from "../lib/testing/intervention-validation";
import {validateTestHistory,emptyTestHistory,historyChildren} from "../lib/testing/history";
import {CARDS,CORES} from "../lib/data";
import {HEX_CELLS} from "../lib/game";
import {temporaryAmount} from "../lib/rules/temporary";

const recipe=createTestRecipe("24681357-1234-4234-8234-246813572468","paused-edits");
const timeline=()=>new TestTimeline(recipe);
const edit=(t:TestTimeline,label:string,edits:ReturnType<typeof normalizeTestIntervention>["edits"])=>t.apply({type:"intervene",edit:{label,edits}},t.view().revision);

test("the lean worker timeline loads its intervention executor only for advanced edits",()=>{
 const t=new WorkerTestTimeline(recipe),original=t.view();
 const input={label:"Inspect Energy",edits:[{type:"set",scope:"player",seat:"A",field:"energy",value:5}]};
 assert.deepEqual(normalizeWorkerTestIntervention(input),normalizeTestIntervention(input));
 assert.throws(()=>t.apply({type:"intervene",edit:normalizeWorkerTestIntervention(input)},original.revision),/executor has not loaded/);
 assert.deepEqual(t.view(),original);
 t.setInterventionExecutor(applyTestIntervention);
 const updated=t.apply({type:"intervene",edit:normalizeWorkerTestIntervention(input)},original.revision);
 assert.equal(updated.frame.match.players[0].energy,5);
 const restored=new WorkerTestTimeline(recipe,updated.history,t.opening.fingerprint,undefined,undefined,applyTestIntervention);
 assert.equal(restored.view().frame.fingerprint,updated.frame.fingerprint);
});
test("administrator edits are atomic, replayable and do not replace the original opening",()=>{
 const t=timeline(),first=t.view(),id=first.frame.match.players[0].hand[0].id;
 const second=edit(t,"Prepare test resources",[
  {type:"set",scope:"player",seat:"A",field:"energy",value:12},
  {type:"move-card",seat:"A",cardId:id,to:{zone:"deck"},index:0},
  {type:"set",scope:"player",seat:"A",field:"energizedThisTurn",value:true},
 ]);
 assert.equal(second.history.nodes.length,1);
 assert.equal(second.history.nodes[0].command.type,"TEST_INTERVENTION");
 assert.equal(second.frame.match.players[0].energy,12);
 assert.equal(second.frame.match.players[0].deckCards[0].id,id);
 assert.equal(first.frame.match.players[0].hand[0].id,id);
 assert.equal(first.frame.match.players[0].energy,0);
 assert.equal(second.frame.match.players[0].deck,second.frame.match.players[0].deckCards.length);
 const restored=new TestTimeline(recipe,second.history,t.opening.fingerprint);
 assert.equal(restored.view().frame.fingerprint,second.frame.fingerprint);
 assert.deepEqual(restored.view().frame.match,second.frame.match);
 const opening=t.apply({type:"seek",node:0},second.revision);
 assert.equal(opening.frame.fingerprint,t.opening.fingerprint);
});
test("edits branch without deleting earlier commands or checkpoints",()=>{
 const t=timeline();
 const first=edit(t,"Energy first",[{type:"set",scope:"player",seat:"A",field:"energy",value:5}]);
 t.apply({type:"checkpoint",name:"Control"},first.revision);
 const second=edit(t,"Energy second",[{type:"set",scope:"player",seat:"A",field:"energy",value:10}]);
 t.apply({type:"seek",node:1},second.revision);
 const branch=edit(t,"Alternative",[{type:"set",scope:"player",seat:"B",field:"energy",value:9}]);
 assert.equal(branch.history.nodes.length,3);
 assert.deepEqual(historyChildren(branch.history,1).map(node=>node.id),[2,3]);
 assert.equal(branch.history.checkpoints.length,1);
 assert.equal(branch.frame.match.players[0].energy,5);
 assert.equal(branch.frame.match.players[1].energy,9);
 assert.equal(new TestTimeline(recipe,branch.history,t.opening.fingerprint).view().frame.fingerprint,branch.frame.fingerprint);
});
test("advanced phase and rule interventions survive replay at transient positions",()=>{
 const t=timeline(),start=t.view().frame.match;
 const actor=start.players[0].id,attacker=start.players[1].bakugan[0].id;
 const result=edit(t,"Damage investigation",[
  {type:"set",scope:"match",field:"phase",value:"damage"},
  {type:"set",scope:"match",field:"pendingDamage",value:3},
  {type:"set",scope:"match",field:"pendingLoser",value:actor},
  {type:"set",scope:"match",field:"damageOrigin",value:attacker},
  {type:"adjust",bakuganId:attacker,stat:"FrostStrike",amount:2},
 ]);
 assert.equal(result.frame.match.phase,"damage");
 assert.equal(result.frame.match.pendingDamage,3);
 assert.equal(temporaryAmount(result.frame.match,attacker,"FrostStrike"),2);
 const recovered=new TestTimeline(recipe,result.history,t.opening.fingerprint);
 assert.equal(recovered.view().frame.fingerprint,result.frame.fingerprint);
});
test("BakuCore attachment and replacement preserve physical IDs",()=>{
 const t=timeline(),match=t.view().frame.match,core=match.placements[0],bakugan=match.players[0].bakugan[0];
 const after=edit(t,"Test attached Core",[
  {type:"set",scope:"bakugan",seat:"A",slot:0,field:"open",value:true},
  {type:"attach-core",coreId:core.core.id,bakuganId:bakugan.id},
 ]);
 assert.equal(after.frame.match.placements[0].core.id,core.core.id);
 assert.equal(after.frame.match.placements[0].attachedTo,bakugan.id);
 assert.deepEqual(after.frame.match.players[0].bakugan[0].heldCoreCells,[core.cell]);
 assert.notEqual(after.frame.fingerprint,t.opening.fingerprint);
});
test("invalid interventions reject without incrementing revision or corrupting state",()=>{
 const t=timeline(),original=t.view();
 const fail=(edits:ReturnType<typeof normalizeTestIntervention>["edits"])=>{
  assert.throws(()=>edit(t,"Invalid",edits));
  assert.deepEqual(t.view(),original);
 };
 fail([{type:"set",scope:"player",seat:"A",field:"energy",value:-1}]);
 fail([{type:"set",scope:"match",field:"priority",value:"nobody"}]);
 fail([{type:"set",scope:"bakugan",seat:"A",slot:0,field:"open",value:"true"}]);
 fail([{type:"set",scope:"match",field:"pendingChoice",value:{id:"malformed"}}]);
 fail([{type:"move-card",seat:"A",cardId:"missing",to:{zone:"hand"}}]);
 fail([{type:"set",scope:"match",field:"phase",value:"unrecognized"}]);
 assert.throws(()=>normalizeTestIntervention({label:"bad",edits:[{type:"set",scope:"match",field:"id",value:"forged"}]}),/not editable/);
 assert.throws(()=>normalizeTestIntervention({label:"bad",edits:[{type:"set",scope:"match",field:"rules",value:{}}]}),/not editable/);
});
test("history schema one restores; schema two enforces explicit intervention records",()=>{
 const legacy={schema:1 as const,cursor:0,nodes:[],checkpoints:[]};
 assert.deepEqual(validateTestHistory(legacy),legacy);
 assert.equal(emptyTestHistory().schema,2);
 const t=timeline();const v=edit(t,"History",[{type:"set",scope:"player",seat:"A",field:"energy",value:4}]);
 assert.equal(v.history.schema,2);
 assert.throws(()=>validateTestHistory({...v.history,schema:1}),/schema 2/);
 assert.throws(()=>validateTestHistory({...v.history,nodes:[{...v.history.nodes[0],actor:"test-a"}]}),/system/);
});
test("session recovery and generated regression fixtures include intervention history",()=>{
 const t=timeline();const v=edit(t,"Energy",[{type:"set",scope:"player",seat:"B",field:"energy",value:13}]);
 const m=new Map<string,string>(),storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 assert.ok(writeTestSession(storage,"test-admin",{recipe,fingerprint:t.opening.fingerprint,history:v.history}));
 const record=readTestSession(storage,"test-admin");
 assert.equal(record.kind,"ready");
 if(record.kind==="ready"){
  const restored=new TestTimeline(record.record.recipe,record.record.history,record.record.fingerprint);
  assert.equal(restored.view().frame.match.players[1].energy,13);
 }
});
test("Energy orientation follows physical cards and clears on zone exit",()=>{
 const t=timeline(),source=t.view().frame.match.players[0].hand[0];
 const intoEnergy=edit(t,"Energize exact card",[
  {type:"move-card",seat:"A",cardId:source.id,to:{zone:"energy"}},
  {type:"set",scope:"player",seat:"A",field:"unchargedEnergyIds",value:[source.id]},
 ]);
 assert.equal(intoEnergy.frame.match.players[0].energyZone[0].id,source.id);
 assert.deepEqual(intoEnergy.frame.match.players[0].unchargedEnergyIds,[source.id]);
 const intoHand=edit(t,"Return card to hand",[
  {type:"move-card",seat:"A",cardId:source.id,to:{zone:"hand"},index:0},
 ]);
 assert.equal(intoHand.frame.match.players[0].hand[0].id,source.id);
 assert.deepEqual(intoHand.frame.match.players[0].unchargedEnergyIds,[]);
 assert.equal(new TestTimeline(recipe,intoHand.history,t.opening.fingerprint).view().frame.fingerprint,intoHand.frame.fingerprint);
});
test("Baku-Gear attachments can be moved to and from an existing Bakugan",()=>{
 const t=timeline(),source=t.view().frame.match.players[0].hand[0];
 const gear=CARDS.find(c=>c.type==="Baku-Gear");
 assert.ok(gear);
 const attached=edit(t,"Equip Gear",[
  {type:"replace-card",seat:"A",cardId:source.id,catalogId:gear.catalogId},
  {type:"move-card",seat:"A",cardId:source.id,to:{zone:"gear",slot:0}},
 ]);
 assert.equal(attached.frame.match.players[0].bakugan[0].bakuGear?.[0]?.id,source.id);
 const returned=edit(t,"Unequip Gear",[
  {type:"move-card",seat:"A",cardId:source.id,to:{zone:"discard"}},
 ]);
 assert.equal(returned.frame.match.players[0].bakugan[0].bakuGear?.length,0);
 assert.equal(returned.frame.match.players[0].discard.at(-1)?.id,source.id);
 assert.equal(new TestTimeline(recipe,returned.history,t.opening.fingerprint).view().frame.fingerprint,returned.frame.fingerprint);
});

test("a replacement printing uses the original instance ID",()=>{
 const t=timeline(),match=t.view().frame.match,original=match.players[0].hand[0];
 const candidate=CARDS.find(c=>c.type==="Action"&&c.catalogId!==original.catalogId);
 assert.ok(candidate);
 const view=edit(t,"Alternate printing",[{type:"replace-card",seat:"A",cardId:original.id,catalogId:candidate.catalogId}]);
 const replacement=view.frame.match.players[0].hand[0];
 assert.equal(replacement.id,original.id);assert.equal(replacement.catalogId,candidate.catalogId);
});

test("physical testing edits remain replayable and isolated",()=>{
 const t=timeline(),first=t.view(),source=first.frame.match.players[0].hand[0],candidate=CARDS.find(c=>c.type==="Action");
 assert.ok(candidate);
 const after=edit(t,"Insert and duplicate test resources",[
  {type:"add-card",seat:"A",catalogId:candidate.catalogId,to:{zone:"hand"},quantity:2},
  {type:"duplicate-card",seat:"A",cardId:source.id,quantity:2},
 ]);
 const beforeIds=new Set(first.frame.match.players.flatMap(p=>[...p.hand,...p.deckCards,...p.discard,...p.energyZone,...p.heroes].map(c=>c.id)));
 const additions=after.frame.match.players[0].hand.filter(c=>!beforeIds.has(c.id));
 assert.equal(additions.length,4);
 assert.equal(new Set(additions.map(c=>c.id)).size,4);
 assert.equal(new TestTimeline(recipe,after.history,t.opening.fingerprint).view().frame.fingerprint,after.frame.fingerprint);
 const removed=edit(t,"Remove and clear",[
  {type:"remove-card",seat:"A",cardId:additions[0].id},
  {type:"clear-zone",seat:"A",zone:{zone:"discard"}},
 ]);
 assert.equal(removed.frame.match.players[0].hand.some(c=>c.id===additions[0].id),false);
 assert.equal(removed.frame.match.players[0].discard.length,0);
 assert.equal(new TestTimeline(recipe,removed.history,t.opening.fingerprint).view().frame.fingerprint,removed.frame.fingerprint);
});
test("physical edits are validated before or during replay without corrupting history",()=>{
 const t=timeline(),snapshot=t.view(),source=snapshot.frame.match.players[0].hand[0];
 for(const edits of [
  [{type:"add-card",seat:"A",catalogId:"missing",to:{zone:"hand"}}],
  [{type:"add-card",seat:"A",catalogId:source.catalogId,to:{zone:"hand"},quantity:100}],
  [{type:"remove-card",seat:"A",cardId:"missing"}],
  [{type:"duplicate-card",seat:"A",cardId:"missing"}],
  [{type:"clear-zone",seat:"A",zone:{zone:"invalid"}}],
 ]){
  assert.throws(()=>edit(t,"Invalid physical card edit",edits as ReturnType<typeof normalizeTestIntervention>["edits"]));
  assert.deepEqual(t.view(),snapshot);
 }
});

test("test matrix edits add, duplicate, move, replace and delete physical cores deterministically",()=>{
 const t=timeline(),first=t.view().frame.match;
 const empty=HEX_CELLS.filter(c=>!first.placements.some(p=>p.cell===c.id));
 assert.ok(empty.length>=2);
 const original=first.placements[0],printing=CORES.find(c=>(c.catalogId??c.id)!==(original.core.catalogId??original.core.id))!;
 const added=edit(t,"Add Core",[{type:"add-core",seat:"A",catalogId:printing.catalogId??printing.id,cell:empty[0].id}]);
 const extra=added.frame.match.placements.find(p=>p.cell===empty[0].id)!;
 assert.notEqual(extra.core.id,original.core.id);
 const duplicated=edit(t,"Duplicate Core",[{type:"duplicate-core",coreId:original.core.id,cell:empty[1].id}]);
 const duplicate=duplicated.frame.match.placements.find(p=>p.cell===empty[1].id)!;
 assert.notEqual(duplicate.core.id,original.core.id);
 assert.notEqual(duplicate.core.id,extra.core.id);
 const swapped=edit(t,"Swap and replace",[
  {type:"move-core",coreId:extra.core.id,cell:empty[1].id},
  {type:"replace-matrix-core",coreId:extra.core.id,catalogId:original.core.catalogId??original.core.id},
 ]);
 assert.equal(swapped.frame.match.placements.find(p=>p.core.id===extra.core.id)?.cell,empty[1].id);
 const removed=edit(t,"Delete extra",[{type:"remove-core",coreId:extra.core.id}]);
 assert.ok(!removed.frame.match.placements.some(p=>p.core.id===extra.core.id));
 assert.equal(removed.frame.match.placements.length,first.placements.length+1);
 assert.equal(first.placements.length,12);
 const replay=new TestTimeline(recipe,removed.history);
 assert.equal(replay.view().frame.fingerprint,removed.frame.fingerprint);
});
test("zone reorder uses the full physical order and rejects stale IDs",()=>{
 const t=timeline(),state=t.view(),ids=state.frame.match.players[0].deckCards.map(c=>c.id).reverse();
 const result=edit(t,"Shuffle",[{type:"reorder-zone",seat:"A",zone:{zone:"deck"},cardIds:ids}]);
 assert.deepEqual(result.frame.match.players[0].deckCards.map(c=>c.id),ids);
 assert.throws(()=>edit(t,"Stale shuffle",[{type:"reorder-zone",seat:"A",zone:{zone:"deck"},cardIds:ids.slice(1)}]));
});
