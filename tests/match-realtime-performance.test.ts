import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {createMatch} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";
import {projectMatchForPlayer} from "../lib/engine/projection";
import {applyCompactMatchPatch,createCompactMatchPatch,parseMatchCommandFrame} from "../lib/match-realtime-protocol";
import {COIN_FLIP_RECOVERY_GRACE_MS,deadlineResolutionMayBeDue} from "../lib/deadlines";

function sample(){
  return createMatch("LIVE01","bo1",[
    makePlayer("alice","Alice",STARTER_DECKS[0]),
    makePlayer("bob","Bob",STARTER_DECKS[1]),
  ]);
}
test("command protocol rejects oversize, malformed and incomplete frames",()=>{
  assert.equal(parseMatchCommandFrame("sync")?.type,"sync");
  assert.equal(parseMatchCommandFrame("not json"),null);
  assert.equal(parseMatchCommandFrame("x".repeat(16_385)),null);
  assert.equal(parseMatchCommandFrame(JSON.stringify({type:"command",requestId:"short",action:"pass",expectedVersion:0,payload:{}})),null);
  assert.equal(parseMatchCommandFrame(JSON.stringify({type:"command",requestId:"cmd-12345678",action:"pass",expectedVersion:0,payload:[]})),null);
  assert.equal(parseMatchCommandFrame(JSON.stringify({type:"command",requestId:"cmd-12345678",action:"pass",expectedVersion:-1,payload:{}})),null);
  assert.deepEqual(parseMatchCommandFrame(JSON.stringify({type:"command",requestId:"cmd-12345678",action:"pass",expectedVersion:12,payload:{}})),{
    type:"command",requestId:"cmd-12345678",action:"pass",expectedVersion:12,payload:{},
  });
});
test("small changes produce compact reversible seat-projected patches",()=>{
  const before=sample();
  const after=structuredClone(before);
  after.version++;
  after.players[0].energy+=2;
  after.priority=after.players[1].id;
  after.players[0].bakugan[0].bPower+=100;
  const from=projectMatchForPlayer(before,"alice");
  const to=projectMatchForPlayer(after,"alice");
  const patch=createCompactMatchPatch(from,to);
  assert.ok(patch);
  assert.ok(patch.length>0);
  assert.deepEqual(applyCompactMatchPatch(from,from.version,to.version,patch),to);
  assert.ok(JSON.stringify({patch}).length<JSON.stringify({state:to}).length,"ordinary commands should send less data");
  assert.equal(applyCompactMatchPatch(from,from.version+1,to.version,patch),null);
  assert.equal(applyCompactMatchPatch(from,from.version,to.version+1,patch),null);
});
test("array changes, field removal and full-snapshot recovery remain lossless",()=>{
  const before=sample(),after=structuredClone(before);
  after.version++;
  after.players[0].hand.pop();
  after.players[0].discard.push(after.players[0].deckCards[0]);
  after.players[0].deckCards.shift();
  after.passes=[...before.passes,"alice"];
  const from=projectMatchForPlayer(before,"alice"),to=projectMatchForPlayer(after,"alice");
  const patch=createCompactMatchPatch(from,to);
  assert.ok(patch);
  assert.deepEqual(applyCompactMatchPatch(from,from.version,to.version,patch),to);
  const jumped=structuredClone(after);jumped.version=before.version+2;
  assert.equal(createCompactMatchPatch(from,projectMatchForPlayer(jumped,"alice")),null,"version gaps require a full snapshot");
});
test("private card changes are never included in the opposing player's patch",()=>{
  const before=sample(),after=structuredClone(before);
  after.version++;
  after.players[1].hand[0].name="PRIVATE_CARD_TEST_SENTINEL";
  after.players[1].hand[0].displayName="PRIVATE_CARD_TEST_SENTINEL";
  const from=projectMatchForPlayer(before,"alice"),to=projectMatchForPlayer(after,"alice");
  const patch=createCompactMatchPatch(from,to);
  assert.ok(patch);
  assert.ok(!JSON.stringify(patch).includes("PRIVATE_CARD_TEST_SENTINEL"));
  assert.deepEqual(applyCompactMatchPatch(from,from.version,to.version,patch),to);
});
test("malicious JSON pointer paths and wrong versions reject without prototype pollution",()=>{
  const before=sample();
  const hacked=[{op:"replace" as const,path:"/__proto__/polluted" as const,value:true}];
  assert.equal(applyCompactMatchPatch(before,before.version,before.version+1,hacked),null);
  assert.equal(({} as Record<string,unknown>).polluted,undefined);
  assert.equal(applyCompactMatchPatch(before,before.version,before.version+1,[{op:"remove",path:"/players/0" }]),null);
});
test("socket actions preserve D1 receipts, authenticated seats, fallback and settlement",()=>{
  const worker=readFileSync("worker/index.ts","utf8");
  const route=readFileSync("app/api/game/route.ts","utf8");
  const store=readFileSync("components/gameplay/matchStore.ts","utf8");
  assert.match(worker,/webSocketMessage\(socket: WebSocket/);
  assert.match(worker,/type:"capabilities",commands:true/);
  assert.match(store,/transportSupportsCommands/);
  assert.match(worker,/loadMatchSeatCredential\(this\.env\.DB/);
  assert.match(worker,/managedIdentityOwnsSeat\(this\.env\.DB/);
  assert.match(worker,/markInternalMatchSocketSeat\(headers,attachment\.playerId\)/);
  assert.match(worker,/withMatchPublication/);
  assert.match(route,/recordCommittedMatch\(result\.state, result\.events\)/);
  assert.match(route,/persistTransition\(database/);
  assert.match(route,/settleCompletedRankedState\(database/);
  assert.match(store,/sendMatchCommand\(action:/);
  assert.match(store,/pendingCommands\.set\(commandId/);
  assert.match(store,/body:JSON\.stringify\(body\)/);
  assert.match(store,/socket\.send\("sync"\)/);
});

test("internal compact receipts never relax the public security boundary",()=>{
  const worker=readFileSync("worker/index.ts","utf8");
  const internal=readFileSync("lib/internal-request.ts","utf8");
  const route=readFileSync("app/api/game/route.ts","utf8");
  assert.match(internal,/headers\.delete\(COMPACT_RECEIPT_HEADER\)/);
  assert.match(route,/isInternalCompactMatchReceipt\(request,body\.playerId\)/);
  assert.match(worker,/markInternalCompactMatchReceipt\(headers\)/);
  assert.match(worker,/reconcileCommittedVersion/);
  assert.match(worker,/reconcileCommittedVersion\(String\(url\.searchParams\.get\("code"\)/);
  assert.doesNotMatch(worker,/new URL\(originalUrl\)\.searchParams\.get\("code"\)/);
  assert.match(route,/x-bbp-duplicate-version/);
});

test("deadline fast path respects regular, setup and coin-flip recovery timers",()=>{
  const state=sample();
  state.phase="preRoll";
  state.deadline=10_000;
  assert.equal(deadlineResolutionMayBeDue(state,10_000),false,"deadline comparison is strict");
  assert.equal(deadlineResolutionMayBeDue(state,10_001),true);
  state.deadline=Number.NaN;
  assert.equal(deadlineResolutionMayBeDue(state,10_001),true,"invalid timers should defer to authoritative reducer");
  state.deadline=10_000;
  state.phase="lobby";
  assert.equal(deadlineResolutionMayBeDue(state,10_001),false);
  state.phase="startingPlayer";
  state.openingGameplayReady=undefined;
  state.startingPlayerRevealedAt=9_000;
  assert.equal(deadlineResolutionMayBeDue(state,8_999),false);
  assert.equal(deadlineResolutionMayBeDue(state,9_000),true);
  state.deadline=8_000;
  assert.equal(deadlineResolutionMayBeDue(state,8_500),true,"expired ordinary deadline still receives authoritative recovery");
  state.deadline=10_000;
  state.openingGameplayReady={};
  assert.equal(deadlineResolutionMayBeDue(state,50_000),false);
  state.openingGameplayReady=undefined;
  state.phase="preRoll";
  state.deadline=50_000;
  state.pendingCoinFlip={resolveAt:10_000,controllerId:"alice"} as NonNullable<typeof state.pendingCoinFlip>;
  assert.equal(deadlineResolutionMayBeDue(state,10_000+COIN_FLIP_RECOVERY_GRACE_MS-1),false);
  assert.equal(deadlineResolutionMayBeDue(state,10_000+COIN_FLIP_RECOVERY_GRACE_MS),true);
});
test("latency stages and render proxy preserve authoritative state flow",()=>{
  const worker=readFileSync("worker/index.ts","utf8");
  const store=readFileSync("components/gameplay/matchStore.ts","utf8");
  const eventStore=readFileSync("lib/engine/event-store.ts","utf8");
  assert.match(worker,/event:"match_realtime_latency"/);
  assert.match(worker,/queueMs: Math\.round\(queueMs\)/);
  assert.match(worker,/loadAuthorizedMatchSocketSeat/);
  assert.match(store,/bbp-match-frame-ready/);
  assert.match(store,/serverPhases:data\.phases/);
  assert.match(eventStore,/const nextJson = JSON\.stringify\(options\.next\)/);
  assert.match(worker,/publishedVersion/);
  assert.match(worker,/reconcileCommittedVersion/);
});
