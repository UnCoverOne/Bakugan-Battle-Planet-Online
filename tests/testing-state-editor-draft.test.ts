import test from "node:test";
import assert from "node:assert/strict";
import {createTestRecipe} from "../lib/testing/session";
import {TestTimeline} from "../lib/testing/timeline";
import type {TestEdit} from "../lib/testing/intervention";
import {previewDraft,replaceDraftSet} from "../components/testing/state-editor/useInterventionDraft";

const state=()=>new TestTimeline(createTestRecipe("24681357-1234-4234-8234-246813572468","editor-draft")).view().frame.match;

test("state editor consolidates repeated field edits and removes a reverted change",()=>{
 const opening=state();
 let draft:TestEdit[]=[];
 draft=replaceDraftSet(opening,draft,"player","energy",5,"A");
 draft=replaceDraftSet(opening,draft,"player","energy",7,"A");
 assert.deepEqual(draft,[{type:"set",scope:"player",field:"energy",value:7,seat:"A"}]);
 draft=replaceDraftSet(opening,draft,"player","energy",3,"B");
 assert.equal(draft.length,2);
 assert.equal((draft[0] as Extract<TestEdit,{type:"set"}>).value,7);
 draft=replaceDraftSet(opening,draft,"player","energy",opening.players[0].energy,"A");
 assert.deepEqual(draft,[{type:"set",scope:"player",field:"energy",value:3,seat:"B"}]);
});

test("independent Bakugan slots retain independent staged values",()=>{
 const opening=state();
 let draft:TestEdit[]=[];
 const first=(opening.players[0].bakugan[0].rollAccuracy+1)%101;
 const second=(opening.players[0].bakugan[1].rollAccuracy+1)%101;
 const revised=(first+1)%101;
 draft=replaceDraftSet(opening,draft,"bakugan","rollAccuracy",first,"A",0);
 draft=replaceDraftSet(opening,draft,"bakugan","rollAccuracy",second,"A",1);
 draft=replaceDraftSet(opening,draft,"bakugan","rollAccuracy",revised,"A",0);
 assert.equal(draft.length,2);
 assert.deepEqual(draft.map(e=>e.type==="set"?[e.slot,e.value]:[]),[[1,second],[0,revised]]);
});

test("visual editor previews exactly the atomic intervention without mutating its source",()=>{
 const opening=state();
 const before=JSON.stringify(opening);
 const edits:TestEdit[]=[
  {type:"set",scope:"player",seat:"A",field:"energy",value:7},
  {type:"set",scope:"match",field:"pendingDamage",value:3},
 ];
 const preview=previewDraft(opening,edits);
 assert.equal(preview.error,"");
 assert.equal(preview.value.players[0].energy,7);
 assert.equal(preview.value.pendingDamage,3);
 assert.equal(preview.value.version,opening.version+1);
 assert.equal(JSON.stringify(opening),before);
});

test("invalid draft previews leave the source snapshot unchanged and explain rejection",()=>{
 const opening=state();
 const invalid=previewDraft(opening,[{type:"remove-card",seat:"A",cardId:"missing-physical-card"}]);
 assert.ok(invalid.error.length>0);
 assert.strictEqual(invalid.value,opening);
 assert.equal(previewDraft(opening,[]).error,"");
 assert.strictEqual(previewDraft(opening,[]).value,opening);
});
