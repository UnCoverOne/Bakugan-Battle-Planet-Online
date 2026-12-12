import { setTurnAdjustment } from "../lib/rules/temporary";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { STARTER_DECKS, makePlayer } from "../lib/data";
import { accountStatMatches } from "../lib/match-statistics";
import {
  completeMatch,
  createMatch,
  passPriority,
  type MatchState,
} from "../lib/game";
import {
  compactMatchHudSlots,
  visibleMatchHudActions,
} from "../components/gameplay/matchHudState";

function passWindow(state: MatchState) {
  state = passPriority(state, state.priority);
  return passPriority(state, state.priority);
}

test("a zero-Damage Victor skips damage cards and enters post-damage priority", () => {
  const winner = makePlayer("winner", "Winner", STARTER_DECKS[0]);
  const loser = makePlayer("loser", "Loser", STARTER_DECKS[1]);
  let state = createMatch("ZERODMG", "bo1", [winner, loser]);
  const attacking = winner.bakugan[0];
  attacking.open = true;
  state.phase = "victor";
  state.stepLabel = "Brawl Phase • Victor Step";
  state.startingPlayer = winner.id;
  state.priority = winner.id;
  state.brawlWinner = winner.id;
  state.selected[winner.id] = attacking.id;
  setTurnAdjustment(state, attacking.id, "damage", -(attacking.character.damage ?? attacking.damage));
  const loserDeckSize = loser.deckCards.length;

  state = passWindow(state);

  assert.equal(state.pendingDamage, 0);
  assert.equal(state.phase, "postDamage");
  assert.equal(state.priority, winner.id);
  assert.equal(state.revealedFlip, undefined);
  assert.equal(state.players.find((player) => player.id === loser.id)?.deckCards.length, loserDeckSize);
});

test("completed games freeze engine decisions and expose only Exit in the Action HUD", () => {
  const winner = makePlayer("winner", "Winner", STARTER_DECKS[0]);
  const loser = makePlayer("loser", "Loser", STARTER_DECKS[1]);
  const state = createMatch("COMPLETE", "bo1", [winner, loser]);
  state.priority = loser.id;
  state.passes = [winner.id];
  state.pendingChoice = {} as NonNullable<MatchState["pendingChoice"]>;

  completeMatch(state, winner.id, "Regression test");
  const actions = visibleMatchHudActions({
    match: state,
    playerId: winner.id,
    mode: null,
    selectedCardId: "",
    selectionPending: false,
  });

  assert.equal(state.phase, "result");
  assert.equal(state.priority, "");
  assert.equal(state.pendingChoice, undefined);
  assert.equal(state.undoWindow, undefined);
  assert.deepEqual(Object.entries(actions).filter(([, visible]) => visible).map(([action]) => action), ["exit"]);
  assert.deepEqual(compactMatchHudSlots(actions), [null, "exit"]);
});

test("practice records are excluded from competition statistics", () => {
  const history = [
    { id: "practice", result: "Victor", mode: "training" as const, at: "2026-08-01T00:00:00.000Z" },
    { id: "online", result: "Defeat", mode: "online" as const, at: "2026-08-02T00:00:00.000Z" },
  ];
  assert.deepEqual(accountStatMatches(history).map((record) => record.id), ["online"]);
});

test("completed battlefield stays mounted; result navigation requires explicit acknowledgement",()=>{
  const read=(name:string)=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
  const provider=read("components/application/AppProvider.tsx"),gameplay=read("components/gameplay/GameplayClient.tsx"),
    coordinator=read("components/gameplay/MatchStateCoordinator.tsx"),hud=read("components/gameplay/MatchHudLayer.tsx"),
    menu=read("components/gameplay/GameMenuHud.tsx"),route=read("components/routes/PersistentPlayRoutes.tsx");
  assert.doesNotMatch(provider,/shouldOpenMatchResult|router\.replace\("\/play\/result"\)/);
  assert.match(gameplay,/onExit=\{matchEnd\.reopen\}/);
  assert.match(hud,/label: "View Result"/);
  assert.match(coordinator,/const proceed=async\(\)=>/);
  assert.match(coordinator,/if\(!key\|\|!canShow\|\|inFlight\.current\)return/);
  assert.match(coordinator,/finalizeCompletedMatchExit\(\)[\s\S]*router\.replace\("\/play\/result\?seriesId="/);
  assert.match(menu,/disabled=\{completed\|\|busy\|\|!undoAvailable\}/);
  assert.match(menu,/!completed&&<button ref=\{concedeButton\}/);
  assert.match(route,/const retainFinal=completed&&!seriesId/);
});

test("result dismissal is presentation-only across completed games and intermissions",()=>{
  const coordinator=readFileSync(new URL("../components/gameplay/MatchStateCoordinator.tsx",import.meta.url),"utf8");
  const dialog=readFileSync(new URL("../components/gameplay/MatchEndWindow.tsx",import.meta.url),"utf8");
  assert.match(dialog,/aria-label="Close result window"/);
  assert.match(dialog,/onCancel=\{event=>\{event\.preventDefault\(\);if\(!busy\)onClose\(\);\}\}/);
  assert.match(dialog,/onClick=\{onContinue\}/);
  assert.match(coordinator,/onClose=\{\(\)=>\{if\(!inFlight\.current\)setDismissed\(key\);\}\}/);
  assert.match(coordinator,/onContinue=\{\(\)=>void proceed\(\)\}/);
  assert.match(coordinator,/view&&canShow&&dismissed!==key/);
});
