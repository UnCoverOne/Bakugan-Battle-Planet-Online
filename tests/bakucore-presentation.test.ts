import test from "node:test";
import assert from "node:assert/strict";
import { STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch } from "../lib/game";
import {
  buildHeldCoreZoneState,
  heldCoreFanLayout,
} from "../components/gameplay/gameScreenState";
import {
  ROLL_TARGET_MS,
  ROLL_TRACE_MS,
  ROLL_RESULTS_MS,
  ROLL_TOTAL_MS,
  restoreRollPresentationRecord,
  CORE_TRANSFER_DURATION_MS,
  coreTransferDestination,
  rollPresentationIsPending,
  rollPresentationStage,
  rollPresentationDuration,
} from "../components/gameplay/bakuCorePresentationState";
import {rollResultDuration} from "../components/gameplay/rollMagneticMotion";

test("all six permanent BakuCore zones exist before any Core is collected", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CORE-ZONES", "bo1", [player, opponent]);

  const zones = buildHeldCoreZoneState(match, player.id);
  assert.equal(zones.player.length, 3);
  assert.equal(zones.opponent.length, 3);
  assert.deepEqual(zones.player.map((zone) => zone.slot), [1, 2, 3]);
  assert.deepEqual(zones.opponent.map((zone) => zone.slot), [1, 2, 3]);
  assert.ok(zones.player.every((zone) => zone.bakugan));
  assert.ok(zones.opponent.every((zone) => zone.bakugan));
  assert.ok([...zones.player, ...zones.opponent].every((zone) => zone.placements.length === 0));
});

test("attached BakuCores settle into the matching Bakugan zone and can be presentation-hidden", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CORE-ATTACH", "bo1", [player, opponent]);
  const bakugan = player.bakugan[0];
  const core = player.cores[0];
  const cell = "h3-3";

  match.placements.push({
    playerId: player.id,
    core,
    cell,
    order: 1,
    attachedTo: bakugan.id,
  });
  bakugan.open = true;
  bakugan.heldCoreCells.push(cell);

  const settled = buildHeldCoreZoneState(match, player.id);
  assert.deepEqual(settled.player[0].placements.map((placement) => placement.cell), [cell]);
  assert.equal(settled.player[1].placements.length, 0);

  const hidden = buildHeldCoreZoneState(match, player.id, [cell]);
  assert.equal(hidden.player[0].placements.length, 0);
  assert.equal(match.placements[0].attachedTo, bakugan.id);

  assert.deepEqual(coreTransferDestination(match, player.id, cell), {
    owner: "player",
    slot: 1,
    bakuganId: bakugan.id,
  });
});

test("BakuCore fan spacing compresses while every Core remains in the zone", () => {
  const one = heldCoreFanLayout(1);
  const six = heldCoreFanLayout(6);
  const twelve = heldCoreFanLayout(12);

  assert.equal(one.stepPercent, 0);
  assert.ok(six.widthPercent < one.widthPercent);
  assert.ok(twelve.widthPercent < six.widthPercent);
  assert.ok(twelve.stepPercent < six.stepPercent);
});

test("one roll timeline reveals results before transferring only collected Cores", () => {
  const signature="game:1:roll",cells=["h3-3","h3-4"],startedAt=10_000,record={signature,startedAt};
  const stage=(elapsed:number)=>rollPresentationStage(signature,cells,record,startedAt+elapsed);
  assert.equal(stage(0).phase,"target");
  assert.equal(stage(ROLL_TARGET_MS).phase,"trace");
  const result=stage(ROLL_TARGET_MS+ROLL_TRACE_MS);
  assert.equal(result.phase,"results");
  assert.deepEqual(result.deferredCoreCells,cells);
  const transfer=stage(ROLL_TARGET_MS+ROLL_TRACE_MS+rollResultDuration(true));
  assert.equal(transfer.phase,"transfer");
  assert.deepEqual(transfer.transferringCoreCells,cells);
  assert.equal(transfer.nextMs,CORE_TRANSFER_DURATION_MS);
  assert.equal(rollPresentationIsPending(stage(ROLL_TOTAL_MS)),false);
  assert.deepEqual(stage(ROLL_TOTAL_MS).transferringCoreCells,[]);
});
test("no-Core and reduced-motion rolls omit unnecessary transfer and movement",()=>{
  const record={signature:"roll",startedAt:0};
  assert.equal(rollPresentationStage("roll",[],record,rollPresentationDuration([])).phase,"settled");
  assert.equal(rollPresentationStage("roll",["a"],record,0,true).phase,"results");
  assert.equal(rollPresentationStage("roll",["a"],record,ROLL_RESULTS_MS,true).phase,"settled");
});
test("refresh reconstructs elapsed stages and validates timestamps",()=>{
  const now=10000,signature="roll";
  assert.equal(restoreRollPresentationRecord({signature,startedAt:now-300},signature,now).startedAt,now-300);
  assert.equal(restoreRollPresentationRecord({signature,startedAt:now+100},signature,now).startedAt,now);
  assert.equal(restoreRollPresentationRecord({signature:"old",startedAt:1},signature,now).startedAt,now);
});
