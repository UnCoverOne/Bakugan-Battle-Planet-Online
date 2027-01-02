import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import { acknowledgeOpeningGameplay, beginCorePlacement, concedeMatch, createMatch, setReady, startNextSeriesGame, type GameCard } from "../lib/game";
import {
  COIN_FLIP_RECOVERY_GRACE_MS,
  coinFlipRecoveryAt,
  nextMatchAlarmAt,
  resolveExpiredDeadline,
} from "../lib/deadlines";
import { projectMatchForPlayer } from "../lib/engine/projection";
import { withDeterministicRuntime } from "../lib/engine/runtime";
import { apiActionToCommand, isMatchApiAction } from "../lib/engine/commands";
import { dispatchRulesCommand } from "../lib/rules/runtime";

function card(catalogId: string, id: string): GameCard {
  const source = CARDS.find((candidate) => candidate.catalogId === catalogId);
  assert.ok(source, `Missing catalogue card ${catalogId}`);
  return { ...source, id };
}

function addUntappedEnergy(player: ReturnType<typeof makePlayer>, amount: number) {
  player.energyZone = Array.from({ length: amount }, (_, index) => (
    card("bb-10", `${player.id}-energy-${index}`)
  ));
  player.energy = 0;
}

function lostAtSeaDamageState() {
  const defender = makePlayer("coin-recovery-defender", "Defender", STARTER_DECKS[0]);
  const attacker = makePlayer("coin-recovery-attacker", "Attacker", STARTER_DECKS[1]);
  const lostAtSea = card("br-62", "lost-at-sea-recovery-test");
  defender.discard = [lostAtSea];
  addUntappedEnergy(defender, 2);

  const state = createMatch("COINRC", "bo1", [defender, attacker]);
  state.turn = 2;
  state.phase = "damage";
  state.stepLabel = "Damage Step • Flip decision • 3 remaining";
  state.startingPlayer = attacker.id;
  state.initialStartingPlayer = defender.id;
  state.priority = defender.id;
  state.pendingLoser = defender.id;
  state.pendingDamage = 3;
  state.damageOrigin = attacker.bakugan[0].id;
  state.damageFaction = attacker.bakugan[0].faction;
  state.revealedFlip = lostAtSea;
  state.selected[defender.id] = defender.bakugan[0].id;
  state.selected[attacker.id] = attacker.bakugan[0].id;
  defender.bakugan[0].open = true;
  attacker.bakugan[0].open = true;

  return { state, defender, attacker, lostAtSea };
}

function suspendLostAtSea() {
  const { state: initial, defender, attacker, lostAtSea } = lostAtSeaDamageState();
  let state = dispatchRulesCommand(initial, defender.id, {
    type: "PLAY_DAMAGE_FLIP",
    cardId: lostAtSea.id,
    choices: {},
  });
  state = dispatchRulesCommand(state, defender.id, { type: "PASS_PRIORITY" });
  state = dispatchRulesCommand(state, attacker.id, { type: "PASS_PRIORITY" });
  assert.ok(state.pendingCoinFlip);
  return { state, defender, attacker, lostAtSea };
}

test("online transport exposes the same coin-flip completion command as the gameplay client", () => {
  const route = readFileSync("app/api/game/route.ts", "utf8");
  const gameplay = readFileSync("components/gameplay/GameplayClient.tsx", "utf8");
  const coinLayer = readFileSync("components/gameplay/CoinFlipLayer.tsx", "utf8");

  assert.match(route, /!isMatchApiAction\(body.action\)/);
  assert.equal(isMatchApiAction("complete-coin-flip"), true);
  assert.match(gameplay, /submitMatchAction\(\s*"complete-coin-flip"/);
  assert.deepEqual(apiActionToCommand("complete-coin-flip", {}), { type: "COMPLETE_COIN_FLIP" });

  // The acknowledgement is a rules-liveness handshake, so a one-shot network
  // failure must be retried while the same pending flip is still visible.
  assert.match(coinLayer, /COIN_FLIP_COMPLETION_RETRY_MS/);
  assert.match(coinLayer, /catch[\s\S]*scheduleCompletion\(COIN_FLIP_COMPLETION_RETRY_MS\)/);
  assert.match(coinLayer, /resolveAt - Date\.now\(\)/);
});

test("opening toss projects the same seat assignment and outcome to both players", () => {
  const opening = createMatch("COINOP", "bo3", [
    makePlayer("alpha", "Alpha", STARTER_DECKS[0]),
    makePlayer("beta", "Beta", STARTER_DECKS[1]),
  ]);
  const ready = setReady(opening, "beta");
  assert.equal(ready.startingPlayerCoinFlip, undefined);
  const now = 1_900_000_000_000;
  const seen = new Set();

  for (const randomSeed of ["opening-a", "opening-b", "opening-c", "opening-d"]) {
    const start = () => withDeterministicRuntime({ now, randomSeed }, () => setReady(ready, "alpha"));
    const match = start();
    const toss = match.startingPlayerCoinFlip;
    assert.ok(toss);
    seen.add(toss.result);
    assert.deepEqual(toss, start().startingPlayerCoinFlip);
    assert.deepEqual(toss.sides, { heads: "alpha", tails: "beta" });
    assert.equal(match.initialStartingPlayer, toss.sides[toss.result]);
    assert.deepEqual(projectMatchForPlayer(match, "alpha").startingPlayerCoinFlip, toss);
    assert.deepEqual(projectMatchForPlayer(match, "beta").startingPlayerCoinFlip, toss);
    assert.throws(() => beginCorePlacement(match, toss.resolveAt - 1), /animation/i);
    assert.equal(nextMatchAlarmAt(match, now), toss.resolveAt);
    const placement = resolveExpiredDeadline(match, toss.resolveAt);
    assert.equal(placement.phase, "placement");
    assert.equal(placement.priority, toss.sides[toss.result]);
    assert.equal(placement.startingPlayerCoinFlip, undefined);

    const legacy = { ...match, startingPlayerCoinFlip: undefined };
    assert.equal(resolveExpiredDeadline(legacy, toss.resolveAt).priority, placement.priority);
  }
  assert.deepEqual([...seen].sort(), ["heads", "tails"]);
});

test("managed opening waits for gameplay readiness, expires old acknowledgements, and starts once",()=>{
  const initial=createMatch("COINWAIT","bo3",[makePlayer("alpha","Alpha",STARTER_DECKS[0]),makePlayer("beta","Beta",STARTER_DECKS[1])]);
  initial.openingReadinessRequired=true;
  const waiting=setReady(setReady(initial,"alpha"),"beta");
  assert.equal(waiting.phase,"startingPlayer");
  assert.deepEqual(waiting.openingGameplayReady,{});
  assert.equal(waiting.startingPlayerCoinFlip,undefined);
  assert.throws(()=>beginCorePlacement(waiting),/Waiting/);
  assert.equal(resolveExpiredDeadline(waiting,waiting.deadline+60_000),waiting);
  const base=1_900_000_000_000;
  const ack=(state:typeof waiting,actor:string,now:number,gameNumber=state.gameNumber)=>withDeterministicRuntime({now,randomSeed:"ready"},()=>acknowledgeOpeningGameplay(state,actor,gameNumber));
  const one=ack(waiting,"alpha",base);
  assert.equal(one.startingPlayerCoinFlip,undefined);
  const stale=ack(one,"beta",base+13_000);
  assert.equal(stale.startingPlayerCoinFlip,undefined);
  assert.throws(()=>ack(stale,"alpha",base+13_100,99),/not waiting/);
  const started=ack(stale,"alpha",base+13_100);
  assert.equal(started.openingGameplayReady,undefined);
  assert.equal(started.startingPlayerCoinFlip?.createdAt,base+13_850);
  assert.equal(started.startingPlayerCoinFlip?.resolveAt,base+17_350);
  assert.throws(()=>ack(started,"beta",base+14_000),/not waiting/);
  assert.equal(resolveExpiredDeadline(started,base+17_349),started);
  assert.equal(resolveExpiredDeadline(started,base+17_350).phase,"placement");
  const next=startNextSeriesGame(concedeMatch(started,"beta"));
  assert.equal(next.gameNumber,2);
  assert.deepEqual(next.openingGameplayReady,{});
  assert.equal(next.startingPlayerCoinFlip,undefined);
});

test("managed Training opening needs only the human seat",()=>{
  const initial=createMatch("COINAI","bo1",[makePlayer("alpha","Alpha",STARTER_DECKS[0]),makePlayer("training-bot","AI",STARTER_DECKS[1])]);
  initial.openingReadinessRequired=true;
  const waiting=setReady(setReady(initial,"alpha"),"training-bot");
  assert.ok(acknowledgeOpeningGameplay(waiting,"alpha",1).startingPlayerCoinFlip);
});

test("series games get a fresh opening toss and forfeits remove it", () => {
  const initial = createMatch("COINBO3", "bo3", [
    makePlayer("alpha", "Alpha", STARTER_DECKS[0]),
    makePlayer("beta", "Beta", STARTER_DECKS[1]),
  ]);
  const first = setReady(setReady(initial, "alpha"), "beta");
  assert.ok(first.startingPlayerCoinFlip);
  const conceded = concedeMatch(first, "beta");
  assert.equal(conceded.startingPlayerCoinFlip, undefined);
  const next = startNextSeriesGame(conceded);
  assert.equal(next.phase, "startingPlayer");
  assert.equal(next.gameNumber, 2);
  assert.ok(next.startingPlayerCoinFlip);
  assert.notEqual(next.startingPlayerCoinFlip.id, first.startingPlayerCoinFlip.id);
  assert.equal(next.initialStartingPlayer, next.startingPlayerCoinFlip.sides[next.startingPlayerCoinFlip.result]);
});

test("coin flip recovery gets its own alarm before the generic action deadline", () => {
  const { state } = suspendLostAtSea();
  const recoveryAt = coinFlipRecoveryAt(state);
  assert.ok(recoveryAt != null);
  assert.equal(recoveryAt, state.pendingCoinFlip!.resolveAt + COIN_FLIP_RECOVERY_GRACE_MS);
  assert.ok(recoveryAt < state.deadline);

  const alarmAt = nextMatchAlarmAt(state, state.pendingCoinFlip!.createdAt);
  assert.equal(alarmAt, recoveryAt);

  const notYet = resolveExpiredDeadline(state, recoveryAt - 1);
  assert.ok(notYet.pendingCoinFlip);
  assert.equal(notYet.pendingDamage, 3);
});

test("server recovery resumes Lost at Sea and applies heads even if the UI acknowledgement is lost", () => {
  const { state } = suspendLostAtSea();
  const effectId = state.pendingCoinFlip!.sourceEffectId;
  state.pendingCoinFlip!.result = "heads";
  state.coinFlipResults[effectId] = "heads";
  const recoveryAt = coinFlipRecoveryAt(state);
  assert.ok(recoveryAt != null);

  const recovered = resolveExpiredDeadline(state, recoveryAt);

  assert.equal(recovered.pendingCoinFlip, undefined);
  assert.equal(recovered.coinFlipResults[effectId], undefined);
  assert.equal(recovered.pendingDamage, 0);
  assert.equal(recovered.phase, "postDamage");
});
