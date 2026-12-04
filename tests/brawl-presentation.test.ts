import { setPhysicalEnergy } from "./helpers/energy";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import { resolveExpiredDeadline } from "../lib/deadlines";
import {
  createMatch,
  passPriority,
  playCard,
  redactForPlayer,
  selectBakugan,
  type MatchState,
  type RollOutcome,
} from "../lib/game";
import {
  allRollTargetsSelected,
  confirmRoll,
  playerCanConfirmRoll,
  selectRollTarget,
} from "../lib/rolling";
import {
  brawlCombatants,
  brawlIsEngaged,
  brawlRollView,
} from "../components/game-screen-v2/brawlState";
import { turnProgressSnapshot } from "../components/game-screen-v2/turnProgressState";
import { batchTargeting } from "../components/game-screen-v2/batchPresentationState";

function roll(
  playerId: string,
  bakuganId: string,
  result: RollOutcome["result"],
): RollOutcome {
  return {
    playerId,
    bakuganId,
    target: "h3-3",
    resolvedTarget: "h3-3",
    result,
    cores: [],
    accuracyRoll: result === "miss-closed" ? 100 : 1,
    deviationRoll: 1,
    doubleRoll: 100,
    secondCoreRoll: 100,
    doubleCore: false,
    path: [{ x: 900, y: 1090 }, { x: 900, y: 500 }, { x: 900, y: 450 }],
    note: result === "miss-closed"
      ? "The Bakugan remained closed."
      : "The Bakugan opened.",
  };
}

function previewMatch(phase: MatchState["phase"], opponentMissed = true) {
  const player = makePlayer("player", "Player", STARTER_DECKS[0]);
  const opponent = makePlayer("opponent", "Opponent", STARTER_DECKS[1]);
  const match = createMatch("PREVIEW", "bo1", [player, opponent]);
  const playerBakugan = player.bakugan[0];
  const opponentBakugan = opponent.bakugan[0];

  match.turn = 1;
  match.phase = phase;
  match.stepLabel = phase === "victor"
    ? "Brawl Phase • Victor Step"
    : phase === "damage"
      ? "Damage Step • 3 incoming"
      : "Brawl Phase • Power Step";
  match.selected = {
    [player.id]: playerBakugan.id,
    [opponent.id]: opponentBakugan.id,
  };
  match.rolls = {
    [player.id]: roll(player.id, playerBakugan.id, "open-no-core"),
    [opponent.id]: roll(
      opponent.id,
      opponentBakugan.id,
      opponentMissed ? "miss-closed" : "open-no-core",
    ),
  };
  playerBakugan.open = true;
  opponentBakugan.open = !opponentMissed;
  match.brawlWinner = opponentMissed ? player.id : "";
  return match;
}

function rollPhaseMatch() {
  const player = makePlayer("player", "Player", STARTER_DECKS[0]);
  const opponent = makePlayer("opponent", "Opponent", STARTER_DECKS[1]);
  const match = createMatch("ROLL01", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "selection";
  match.stepLabel = "Roll Phase • Selection Step";
  match.startingPlayer = player.id;
  match.priority = player.id;
  match.placements = [
    { playerId: player.id, core: player.cores[0], cell: "h3-3", order: 1 },
    { playerId: opponent.id, core: opponent.cores[0], cell: "h3-2", order: 2 },
  ];
  return match;
}

function passWindow(input: MatchState) {
  let match = passPriority(input, input.priority);
  match = passPriority(match, match.priority);
  return match;
}

function enterRollingStep() {
  let match = rollPhaseMatch();
  match = selectBakugan(match, match.players[0].id, match.players[0].bakugan[0].id);
  match = selectBakugan(match, match.players[1].id, match.players[1].bakugan[0].id);
  return passWindow(match);
}

test("the Batch HUD yields the Hide Matrix while a Reroll target is required", () => {
  const match = previewMatch("power");
  const bakugan = match.players[0].bakugan[0];
  match.phase = "reroll";
  match.pendingReroll = {
    id: "reroll-batch-hud",
    playerId: match.players[0].id,
    bakuganId: bakugan.id,
    sourceEffectId: "reroll-effect",
    sourceName: "Reroll card",
    mandatory: true,
    resumePriority: match.players[0].id,
    resumeDeadline: Date.now() + 30_000,
    resumeStepLabel: "Brawl Phase • Power Step",
  };

  assert.equal(batchTargeting(match,match.players[0].id,"live"), "board");
  match.phase = "power";
  assert.equal(batchTargeting(match,match.players[0].id,"live"), "board", "pending target selection owns the Hide Matrix even before phase synchronization");
  match.phase = "reroll";
  match.pendingReroll.targetCell = match.placements[0]?.cell ?? "h3-3";
  assert.equal(batchTargeting(match,match.players[0].id,"live"), "normal");
});

test("the Brawl Preview keeps both selected Bakugan visible when one roll misses", () => {
  const match = previewMatch("power", true);
  const views = brawlCombatants(match, "player");

  assert.equal(brawlIsEngaged(match), true);
  assert.equal(views.length, 2);
  assert.equal(views[0].participating, true);
  assert.equal(views[1].participating, false);
  assert.equal(views[1].roll.result, "miss-closed");
  assert.equal(views[1].roll.label, "Closed");
  assert.equal(views[1].power, 0);
  assert.equal(views[1].damage, 0);
  assert.equal(views[1].statsAvailable, false);
  assert.ok(views[1].sources.some(row=>row.source.kind==="system"&&row.source.label==="Closed — not participating"));
});

test("the Brawl Preview persists through Victor and closes when Damage begins", () => {
  assert.equal(brawlCombatants(previewMatch("power"), "player").length, 2);
  assert.equal(brawlCombatants(previewMatch("victor"), "player").length, 2);
  assert.equal(brawlCombatants(previewMatch("damage"), "player").length, 0);
});

test("contested Brawls still expose two active combatants and descriptive roll labels", () => {
  const views = brawlCombatants(previewMatch("power", false), "player");
  assert.equal(views.length, 2);
  assert.ok(views.every((view) => view.participating));
  const match=previewMatch("power",false);
  const outcome=match.rolls.player;
  assert.match(brawlRollView({...outcome,result:"intended-core",cores:["a"]}).note,/Hit target/);
  assert.match(brawlRollView({...outcome,result:"path-intercept",cores:["a"]}).note,/Path interception/);
});

test("the Brawl ledger represents actual Hero sources without empty contributions", () => {
  const match = previewMatch("power", false);
  const player = match.players[0];
  const strata = CARDS.find((card) => card.catalogId === "br-80");
  const lia = CARDS.find((card) => card.catalogId === "aa-71");
  const dan = CARDS.find((card) => card.catalogId === "br-81");
  assert.ok(strata && lia && dan);
  player.heroes = [
    { ...strata, id: "strata-in-play" },
    { ...lia, id: "lia-in-play" },
    { ...dan, id: "dan-in-play" },
  ];

  const view = brawlCombatants(match, player.id)[0];
  assert.ok(view.statsAvailable);
  for(const row of view.sources){
    if(row.source.kind==="card"&&player.heroes.some(hero=>hero.id===row.source.id))assert.ok(row.contributions.length>0);
  }
  assert.ok(!view.sources.some(row=>row.source.kind==="card"&&row.source.id==="strata-in-play"&&row.contributions.some(c=>c.kind==="modifier"&&c.amount===0)));
});

test("the Brawl breakdown is a separate keyboard-accessible panel", async () => {
  const [css,source]=await Promise.all([
    readFile(new URL("../components/game-screen-v2/BrawlScoreboard.module.css",import.meta.url),"utf8"),
    readFile(new URL("../components/game-screen-v2/BrawlScoreboard.tsx",import.meta.url),"utf8"),
  ]);
  assert.match(css,/\.dock\{position:fixed/);
  assert.match(source,/aria-controls=\{selected\?"brawl-breakdown":undefined\}/);
  assert.match(source,/id="brawl-breakdown"/);
  assert.doesNotMatch(source,/calculateBrawlHudPosition|BrawlPreviewEnhancements/);
});

test("Selection focuses Character Cards while Rolling focuses the Hide Matrix", async () => {
  const [source, css] = await Promise.all([
    readFile(
      new URL("../components/game-screen-v2/PhaseTransitionLayer.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../components/game-screen-v2/PhaseTransitionLayer.module.css", import.meta.url),
      "utf8",
    ),
  ]);

  assert.match(source, /PHASE_TRANSITION_DURATION_MS\s*=\s*4200/);
  assert.match(
    source,
    /case\s+"selection":[\s\S]*?primarySelector:\s*'\[data-zone-group="character-cards"\]\[data-zone-owner="player"\]'/,
  );
  assert.match(
    source,
    /case\s+"rolling":[\s\S]*?primarySelector:\s*'\[aria-label="BakuCores in the Hide Matrix"\]'/,
  );
  assert.match(css, /@keyframes transition-callout/);
  assert.match(
    css,
    /data-turn-transition-step="selection"\]\s*\[data-zone-kind="character-card"\]/,
  );
  assert.match(
    css,
    /data-turn-transition-step="rolling"\]\s*\[aria-label="BakuCores in the Hide Matrix"\]/,
  );
});

test("Selection owns pre-roll priority while BakuCore targeting belongs to Rolling", () => {
  const selection = turnProgressSnapshot({
    phase: "selection",
    stepLabel: "Roll Phase • Selection Step",
    turn: 1,
  });
  const preRoll = turnProgressSnapshot({
    phase: "preRoll",
    stepLabel: "A card named Rolling Damage is resolving",
    turn: 1,
  });
  const ambiguousTarget = turnProgressSnapshot({
    phase: "target",
    stepLabel: "Roll Phase • BakuCore Selection",
    turn: 1,
  });
  const secretTarget = turnProgressSnapshot({
    phase: "target",
    stepLabel: "Roll Phase • Secret target selection",
    turn: 1,
  });

  assert.equal(selection?.stepKey, "selection");
  assert.equal(preRoll?.stepKey, "selection");
  assert.equal(ambiguousTarget?.stepKey, "rolling");
  assert.equal(secretTarget?.stepKey, "rolling");
});

test("the Roll Phase advances from Selection priority to Rolling without bouncing back", () => {
  let match = rollPhaseMatch();
  const player = match.players[0];
  const opponent = match.players[1];

  match = selectBakugan(match, player.id, player.bakugan[0].id);
  match = selectBakugan(match, opponent.id, opponent.bakugan[0].id);
  assert.equal(match.phase, "preRoll");
  assert.equal(turnProgressSnapshot(match)?.stepKey, "selection");

  const printedFireball = CARDS.find((card) => card.number === 93);
  assert.ok(printedFireball);
  const priorityCard = { ...printedFireball, id: "pre-roll-priority-card" };
  const paymentEnergy = match.players[0].deckCards.shift()!;
  match.players[0].hand.push(priorityCard);
  match.players[0].energyZone.push(paymentEnergy);
  setPhysicalEnergy(match.players[0], 1);
  match.players[0].energy = 1;
  match = playCard(match, player.id, priorityCard.id);
  assert.equal(match.phase, "preRoll");
  assert.equal(match.batch.length, 1);
  assert.equal(turnProgressSnapshot(match)?.stepKey, "selection");

  match = passWindow(match);
  assert.equal(match.phase, "preRoll");
  assert.equal(match.batch.length, 0);
  assert.equal(turnProgressSnapshot(match)?.stepKey, "selection");

  match = passWindow(match);
  assert.equal(match.phase, "target");
  assert.equal(turnProgressSnapshot(match)?.stepKey, "rolling");

  match = selectRollTarget(match, player.id, match.placements[0].cell);
  assert.equal(match.phase, "target");
  assert.equal(match.priority, opponent.id);
  assert.match(match.stepLabel, /Rolling Step/);
  assert.equal(turnProgressSnapshot(match)?.stepKey, "rolling");

  match = selectRollTarget(match, opponent.id, match.placements[1].cell);
  assert.equal(match.priority, player.id);
  assert.match(match.stepLabel, /Confirm rolls/);
  assert.equal(turnProgressSnapshot(match)?.stepKey, "rolling");

  const playerView = redactForPlayer(match, player.id);
  assert.equal(playerView.targets[opponent.id], undefined);
  assert.equal(allRollTargetsSelected(playerView), true);
  assert.equal(playerCanConfirmRoll(playerView, player.id), true);

  match = confirmRoll(match, player.id);
  assert.equal(match.priority, opponent.id);
  assert.match(match.stepLabel, /Waiting for all players to roll/);
  assert.equal(turnProgressSnapshot(match)?.stepKey, "rolling");

  const opponentView = redactForPlayer(match, opponent.id);
  assert.equal(opponentView.targets[player.id], undefined);
  assert.equal(allRollTargetsSelected(opponentView), true);
  assert.equal(playerCanConfirmRoll(opponentView, opponent.id), true);

  match = confirmRoll(match, opponent.id);
  assert.equal(match.phase, "power");
  assert.equal(turnProgressSnapshot(match)?.stepKey, "power");
});

test("Rolling Step deadlines advance the player who still needs to act", () => {
  let match = enterRollingStep();
  const player = match.players[0];
  const opponent = match.players[1];

  match = selectRollTarget(match, player.id, match.placements[0].cell);
  assert.equal(match.priority, opponent.id);

  match = resolveExpiredDeadline(match, Number.POSITIVE_INFINITY);
  assert.equal(match.phase, "target");
  assert.equal(allRollTargetsSelected(match), true);
  assert.equal(match.priority, player.id);

  match = resolveExpiredDeadline(match, Number.POSITIVE_INFINITY);
  assert.equal(match.phase, "target");
  assert.equal(match.priority, opponent.id);

  match = resolveExpiredDeadline(match, Number.POSITIVE_INFINITY);
  assert.equal(match.phase, "power");
});


test("the side-mounted Brawl scoreboard remains within the gameplay viewport", async () => {
  const css=await readFile(new URL("../components/game-screen-v2/BrawlScoreboard.module.css",import.meta.url),"utf8");
  assert.match(css,/max-width:calc\(100vw - 12px\)/);
  assert.match(css,/max-height:100%/);
  assert.doesNotMatch(css,/clip-path|gold/);
});
