import assert from "node:assert/strict";
import test from "node:test";
import {createMatch} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";
import {confirmsAcknowledgedState,confirmsCommandPublication} from "../lib/match-command-confirmation";
import {applyCompactMatchPatch,createCompactMatchPatch,type CompactMatchPatchOperation} from "../lib/match-realtime-protocol";

test("only the exact committed action can unlock before its acknowledgement",()=>{
  const pending={commandId:"cmd-expected-0001",matchId:"match-1",expectedVersion:7};
  assert.equal(confirmsCommandPublication(pending,{commandId:"cmd-unrelated-0002",matchId:"match-1",version:8}),false);
  assert.equal(confirmsCommandPublication(pending,{commandId:pending.commandId,matchId:"different",version:8}),false);
  assert.equal(confirmsCommandPublication(pending,{commandId:pending.commandId,matchId:pending.matchId,version:7}),false);
  assert.equal(confirmsCommandPublication(pending,{commandId:pending.commandId,matchId:pending.matchId,version:Number.NaN}),false);
  assert.equal(confirmsCommandPublication(pending,{commandId:pending.commandId,matchId:pending.matchId,version:8}),true);
});

test("receipt confirmation requires an authoritative, sufficiently recent state",()=>{
  const pending={matchId:"match-1",expectedVersion:7};
  assert.equal(confirmsAcknowledgedState(pending,8,{id:"match-1",version:7}),false);
  assert.equal(confirmsAcknowledgedState(pending,8,{id:"wrong",version:10}),false);
  assert.equal(confirmsAcknowledgedState(pending,7,{id:"match-1",version:10}),false);
  assert.equal(confirmsAcknowledgedState(pending,undefined,{id:"match-1",version:10}),false);
  assert.equal(confirmsAcknowledgedState(pending,8,{id:"match-1",version:8}),true);
  assert.equal(confirmsAcknowledgedState(pending,8,{id:"match-1",version:10}),true);
});

test("contiguous card removal uses a bounded splice rather than replacing an entire card zone",()=>{
  const before=createMatch("ABCDEF","bo1",[
    makePlayer("alice","Alice",STARTER_DECKS[0]),
    makePlayer("bob","Bob",STARTER_DECKS[1]),
  ]);
  before.players[0].discard=structuredClone(before.players[0].deckCards.slice(0,25));
  const after=structuredClone(before);
  after.version++;
  after.players[0].discard.splice(3,1);
  const patch=createCompactMatchPatch(before,after);
  assert.ok(patch);
  assert.ok(patch.some(op=>op.op==="splice"&&op.path==="/players/0/discard"));
  assert.deepEqual(applyCompactMatchPatch(before,before.version,after.version,patch),after);
  assert.ok(JSON.stringify(patch).length<JSON.stringify(after.players[0].discard).length);
});

test("malformed splice edits are rejected without mutating their input or polluting prototypes",()=>{
  const before=createMatch("ABCDEF","bo1",[
    makePlayer("alice","Alice",STARTER_DECKS[0]),
    makePlayer("bob","Bob",STARTER_DECKS[1]),
  ]);
  const version=before.version+1;
  const cases:CompactMatchPatchOperation[]=[
    {op:"splice",path:"/players/0/deckCards",index:-1,deleteCount:0,items:[]},
    {op:"splice",path:"/players/0/deckCards",index:9999,deleteCount:0,items:[]},
    {op:"splice",path:"/players/0/deckCards",index:0,deleteCount:9999,items:[]},
    {op:"splice",path:"/players/0/name",index:0,deleteCount:0,items:[]},
    {op:"splice",path:"/__proto__/polluted",index:0,deleteCount:0,items:[]},
    {op:"splice",path:"/players/0/deckCards",index:0,deleteCount:0,items:Array.from({length:513},()=>null)},
  ];
  const original=JSON.stringify(before);
  for(const operation of cases)assert.equal(applyCompactMatchPatch(before,before.version,version,[operation]),null);
  assert.equal(JSON.stringify(before),original);
  assert.equal(({} as Record<string,unknown>).polluted,undefined);
});

test("stateful recovery and command locks remain coupled to the verified socket",()=>{
  const source=(path:string)=>requireSource(path);
  const store=source("components/gameplay/matchStore.ts");
  const worker=source("worker/index.ts");
  assert.match(store,/confirmPublishedCommand\(message\.commandId,applied\)/);
  assert.match(store,/confirmsAcknowledgedState/);
  assert.match(store,/signal:AbortSignal\.timeout\(15_000\)/);
  assert.match(store,/transportSupportsHeartbeat/);
  assert.match(worker,/recipientAuthMs/);
  assert.match(worker,/this\.delivered\.set/);
  assert.match(worker,/loadAuthorizedMatchSocketSeat/);
});
function requireSource(path:string){
  return readFileSync(path,"utf8");
}
import {readFileSync} from "node:fs";
