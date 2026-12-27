import test from "node:test";
import assert from "node:assert/strict";
import { CARDS } from "../lib/data";
import { activePendingDraw, drawPendingCard } from "../lib/drawQueue";
import {
  CENTER_CELL,
  createMatch,
  flipStopsDamage,
  nextTurn,
  resolveStructuredEffect,
  totalPower,
  type Bakugan,
  type Core,
  type Faction,
  type GameCard,
  type MatchState,
  type PlayerState,
  type RollOutcome,
} from "../lib/game";
import { advanceOpponentAi } from "../lib/opponentAi";
import { advanceOpponentAi as advanceBaseOpponentAi } from "../lib/opponentAiBase";
import { buildChoiceSchema } from "../lib/rules/choices";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";
import { cardCostBreakdown } from "../lib/rules/costs";
import { createRuleObject } from "../lib/rules/objects";
import { conditionFor } from "../lib/rules/catalogue-primitives";
import { evaluateBakuganCharacteristics, ruleConditionActive } from "../lib/rules/modifiers";
import { extraTurnDrawsForPlayer, turnDrawCountForPlayer } from "../lib/rules/turn-draw";
import { apiActionToCommand } from "../lib/engine/commands";
import { dispatchRulesCommand } from "../lib/rules/runtime";

let serial = 0;

function catalogueCard(catalogId: string, id = `test-${catalogId}-${++serial}`) {
  const source = CARDS.find((card) => card.catalogId === catalogId);
  assert.ok(source, `Missing catalogue card ${catalogId}`);
  return { ...source, id };
}

function characterFor(faction: Faction, id: string) {
  const source = CARDS.find((card) => (
    card.type === "Character"
    && card.faction === faction
    && !/\bReroll\b/i.test(card.effect)
  ));
  assert.ok(source, `Missing ordinary ${faction} Character`);
  return { ...source, id };
}

function bakugan(id: string, faction: Faction, extra: Partial<Bakugan> = {}): Bakugan {
  const character = characterFor(faction, `${id}-character`);
  return {
    id,
    name: character.displayName,
    faction,
    bPower: character.bPower ?? 500,
    damage: character.damage ?? 5,
    rollAccuracy: 90,
    doubleCoreChance: 5,
    art: character.art,
    character,
    open: false,
    heldCoreCells: [],
    evoStack: [],
    ...extra,
  };
}

function core(id: string): Core {
  serial += 1;
  return {
    id,
    catalogId: id,
    number: serial,
    name: id,
    type: "Fist",
    bonus: 0,
    damageBonus: 0,
    art: "",
  };
}

function player(
  id: string,
  team: Bakugan[],
  hand: GameCard[] = [],
): PlayerState {
  return {
    id,
    name: id,
    bakugan: team,
    cores: [],
    deck: 0,
    deckCards: [],
    hand,
    discard: [],
    energyZone: [],
    heroes: [],
    energy: 0,
    ready: true,
    connected: true,
    lastSeen: Date.now(),
    energizedThisTurn: false,
    cardsPlayedThisTurn: 0,
  };
}

function addEnergy(owner: PlayerState, amount: number) {
  owner.energyZone = Array.from({ length: amount }, (_, index) => ({
    ...catalogueCard("bb-10", `${owner.id}-energy-${index}`),
  }));
}

function matchWith(
  ai: PlayerState,
  human: PlayerState,
  phase: MatchState["phase"],
) {
  const match = createMatch("REPORTED", "bo1", [ai, human]);
  match.turn = 2;
  match.phase = phase;
  match.priority = ai.id;
  match.startingPlayer = ai.id;
  match.initialStartingPlayer = ai.id;
  match.stepLabel = phase;
  const fieldCore = core("field-core");
  match.placements = [{
    playerId: human.id,
    core: fieldCore,
    cell: CENTER_CELL,
    order: 1,
  }];
  match.selected[ai.id] = ai.bakugan[0].id;
  match.selected[human.id] = human.bakugan[0].id;
  return match;
}

function roll(
  playerId: string,
  bakuganId: string,
  result: RollOutcome["result"],
): RollOutcome {
  return {
    playerId,
    bakuganId,
    target: CENTER_CELL,
    resolvedTarget: CENTER_CELL,
    result,
    cores: [],
    accuracyRoll: result === "miss-closed" ? 100 : 1,
    deviationRoll: 1,
    doubleRoll: 100,
    secondCoreRoll: 1,
    doubleCore: false,
    path: [],
    note: result,
    simulationProfileId: "test",
    attempt: 1,
    collisionDecisions: [],
  };
}

function establishSingleMiss(match: MatchState, ai: PlayerState, human: PlayerState) {
  ai.bakugan[0].open = false;
  human.bakugan[0].open = true;
  match.rolls[ai.id] = roll(ai.id, ai.bakugan[0].id, "miss-closed");
  match.rolls[human.id] = roll(human.id, human.bakugan[0].id, "open-no-core");
}

function establishPendingDeepDiveReroll(match: MatchState, ai: PlayerState, deepDive: GameCard) {
  const sourceText = deepDive.effect.split(/(?<=\.)\s+/)
    .find((clause) => /may Reroll/i.test(clause));
  assert.ok(sourceText, "Deep Dive Reroll clause missing");
  const effectId = `${deepDive.id}-effect`;
  match.batch = [{
    id: effectId,
    controllerId: ai.id,
    card: deepDive,
    choices: {},
    kind: "card",
    effect: deepDive.effect,
    instructionIndex: 1,
  }];
  match.pendingChoice = {
    id: `${effectId}-choice`,
    kind: "resolution",
    controllerId: ai.id,
    cardId: deepDive.id,
    schema: buildChoiceSchema(match, ai.id, deepDive, sourceText, {}, "resolve"),
    answers: {},
    createdVersion: match.version,
    pendingEffectId: effectId,
    instructionIndex: 1,
  };
}

function establishWinningDoubleCore(match: MatchState, ai: PlayerState, human: PlayerState) {
  ai.bakugan[0].open = true;
  human.bakugan[0].open = true;
  match.placements = [];
  match.rolls[ai.id] = roll(ai.id, ai.bakugan[0].id, "intended-core");
  match.rolls[human.id] = roll(human.id, human.bakugan[0].id, "intended-core");
  const baseGap = totalPower(match, ai.id) - totalPower(match, human.id);
  const aiCoreA = { ...core("ai-double-a"), bonus: 400 };
  const aiCoreB = { ...core("ai-double-b"), bonus: 400 };
  const humanCore = { ...core("human-held"), bonus: baseGap + 400 };
  const fieldA = { ...core("reroll-field-a"), bonus: 0 };
  const fieldB = { ...core("reroll-field-b"), bonus: 0 };
  const aiCells = [CENTER_CELL, "h4-3"];
  ai.bakugan[0].heldCoreCells = [...aiCells];
  human.bakugan[0].heldCoreCells = ["h2-3"];
  match.placements = [
    { playerId: ai.id, core: aiCoreA, cell: aiCells[0], order: 1, attachedTo: ai.bakugan[0].id },
    { playerId: ai.id, core: aiCoreB, cell: aiCells[1], order: 2, attachedTo: ai.bakugan[0].id },
    { playerId: human.id, core: humanCore, cell: "h2-3", order: 3, attachedTo: human.bakugan[0].id },
    { playerId: human.id, core: fieldA, cell: "h3-4", order: 4 },
    { playerId: human.id, core: fieldB, cell: "h3-2", order: 5 },
  ];
  match.rolls[ai.id].cores = [...aiCells];
  match.rolls[ai.id].doubleCore = true;
  match.rolls[human.id].cores = ["h2-3"];
  assert.equal(totalPower(match, ai.id) - totalPower(match, human.id), 400);
}

test("Maximus Mantonoid Ultra auto-selects its sole legal Evo recipient and proceeds to payment", () => {
  const maximus = catalogueCard("br-128", "maximus-six-heroes");
  const character = CARDS.find((card) => (
    card.type === "Character"
    && card.faction === "Haos"
    && [card.name, card.displayName].includes(maximus.evolvesFrom ?? "")
  ));
  assert.ok(character, "Missing Haos Mantonoid Ultra Character");
  const target = bakugan("maximus-target", "Haos", {
    name: character.displayName || character.name,
    bPower: character.bPower ?? 0,
    damage: character.damage ?? 0,
    character: { ...character, id: "maximus-target-character" },
  });
  const opponent = player("maximus-opponent", [bakugan("maximus-opponent-b", "Aquos")]);
  const controller = player("maximus-controller", [target], [maximus]);
  controller.heroes = CARDS.filter((card) => card.type === "Hero").slice(0, 6)
    .map((card, index) => ({ ...card, id: `maximus-hero-${index}` }));
  addEnergy(controller, 3);
  const state = matchWith(controller, opponent, "power");
  target.open = true;

  const command = apiActionToCommand("prepare-play", {
    cardId: maximus.id,
    choices: {},
  });
  assert.equal(command.type, "PREPARE_CARD_PLAY");
  if (command.type !== "PREPARE_CARD_PLAY") assert.fail("Expected a prepared card-play command.");
  assert.equal(command.choices.targetBakuganId, undefined);

  const next = dispatchRulesCommand(state, controller.id, command);
  const pending = next.pendingChoice;
  assert.ok(pending);
  assert.equal(pending.playRequest?.choices.targetBakuganId, target.id);
  assert.equal(
    pending.schema.fields.some((field) => field.id === "targetBakuganId"),
    false,
    "a sole legal Evo recipient should be filled automatically",
  );
  const payment = pending.schema.fields.find((field) => field.id === "paymentMode");
  assert.ok(payment, "Maximus should proceed directly to its payment-mode choice");
  const free = payment.options.find((option) => option.id === "br-128:self-free");
  assert.ok(free);
  assert.equal(free.disabled, false);
  assert.match(free.description ?? "", /^0 Energy/);
});

test("an Evo with multiple legal recipients stages the recipient choice after Play Card", () => {
  const maximus = catalogueCard("br-128", "maximus-multiple-targets");
  const character = CARDS.find((card) => (
    card.type === "Character"
    && card.faction === "Haos"
    && [card.name, card.displayName].includes(maximus.evolvesFrom ?? "")
  ));
  assert.ok(character, "Missing Haos Mantonoid Ultra Character");
  const firstTarget = bakugan("maximus-target-a", "Haos", {
    name: character.displayName || character.name,
    bPower: character.bPower ?? 0,
    damage: character.damage ?? 0,
    character: { ...character, id: "maximus-target-character-a" },
  });
  const secondTarget = bakugan("maximus-target-b", "Haos", {
    name: character.displayName || character.name,
    bPower: character.bPower ?? 0,
    damage: character.damage ?? 0,
    character: { ...character, id: "maximus-target-character-b" },
  });
  const opponent = player("maximus-multiple-opponent", [bakugan("maximus-multiple-opponent-b", "Aquos")]);
  const controller = player("maximus-multiple-controller", [firstTarget, secondTarget], [maximus]);
  addEnergy(controller, 6);
  const state = matchWith(controller, opponent, "power");

  const command = apiActionToCommand("prepare-play", { cardId: maximus.id, choices: {} });
  assert.equal(command.type, "PREPARE_CARD_PLAY");
  if (command.type !== "PREPARE_CARD_PLAY") assert.fail("Expected a prepared card-play command.");

  const next = dispatchRulesCommand(state, controller.id, command);
  const pending = next.pendingChoice;
  assert.ok(pending);
  assert.equal(pending.kind, "card-play");
  assert.equal(pending.cancellable, true);
  assert.equal(pending.playRequest?.choices.targetBakuganId, undefined);
  const recipient = pending.schema.fields.find((field) => field.id === "targetBakuganId");
  assert.ok(recipient, "multiple legal Evo recipients should remain a player choice");
  assert.equal(recipient.kind, "bakugan");
  assert.deepEqual(
    new Set(recipient.options.map((option) => option.id)),
    new Set([firstTarget.id, secondTarget.id]),
  );
  assert.equal(recipient.minimum, 1);
  assert.equal(recipient.maximum, 1);
});

test("AI holds Greater Water Boost until the initial roll establishes a Brawl", () => {
  const boost = catalogueCard("bb-10", "greater-water-boost-pre-roll");
  const ai = player("boost-ai", [bakugan("boost-ai-b", "Aquos")], [boost]);
  const human = player("boost-human", [bakugan("boost-human-b", "Pyrus")]);
  const preRoll = matchWith(ai, human, "preRoll");

  const next = advanceOpponentAi(preRoll, ai.id);

  assert.ok(next);
  assert.equal(next.phase, "preRoll");
  assert.equal(next.batch.some((effect) => effect.card.id === boost.id), false);
  assert.equal(next.players[0].hand.some((card) => card.id === boost.id), true);
  assert.equal(next.priority, human.id);
});

test("AI reserves Deep Dive until the Brawl can make its optional Reroll relevant", () => {
  const deepDive = catalogueCard("br-6", "deep-dive-pre-roll");
  const ai = player("ai", [bakugan("ai-b", "Aquos")], [deepDive]);
  const human = player("human", [bakugan("human-b", "Pyrus")]);
  addEnergy(ai, 1);
  const preRoll = matchWith(ai, human, "preRoll");

  const held = advanceOpponentAi(preRoll, ai.id);
  assert.ok(held);
  assert.equal(held.phase, "preRoll");
  assert.equal(held.batch.length, 0);
  assert.equal(held.players[0].hand.some((card) => card.id === deepDive.id), true);
  assert.equal(held.priority, human.id);

  const powerDeepDive = { ...deepDive, id: "deep-dive-power" };
  const powerAi = player("power-ai", [bakugan("power-ai-b", "Aquos")], [powerDeepDive]);
  const powerHuman = player("power-human", [bakugan("power-human-b", "Pyrus")]);
  addEnergy(powerAi, 1);
  const power = matchWith(powerAi, powerHuman, "power");
  establishSingleMiss(power, powerAi, powerHuman);

  const played = advanceOpponentAi(power, powerAi.id);
  assert.ok(played);
  assert.equal(played.batch.at(-1)?.card.catalogId, "br-6");
  assert.equal(played.players[0].hand.some((card) => card.id === powerDeepDive.id), false);
});

test("a lone miss never gives the AI an unbacked Reroll", () => {
  const ai = player("ai", [bakugan("ai-b", "Aquos")]);
  const human = player("human", [bakugan("human-b", "Pyrus")]);
  const match = matchWith(ai, human, "power");
  establishSingleMiss(match, ai, human);

  const next = advanceOpponentAi(match, ai.id);
  assert.ok(next);
  assert.equal(next.phase, "power");
  assert.equal(next.pendingReroll, undefined);
  assert.equal(next.rerollSequence, 0);
  assert.equal(next.priority, human.id);
});

test("incidental Reroll wording cannot masquerade as a printed intrinsic ability", () => {
  const active = bakugan("ai-b", "Aquos");
  active.character = {
    ...active.character,
    effect: "When you miss a Roll, you may Reroll an Action card from your hand.",
    mechanics: ["Reroll"],
  };
  const ai = player("ai", [active]);
  const human = player("human", [bakugan("human-b", "Pyrus")]);
  const match = matchWith(ai, human, "power");
  establishSingleMiss(match, ai, human);

  const next = advanceOpponentAi(match, ai.id);
  assert.ok(next);
  assert.equal(next.phase, "power");
  assert.equal(next.pendingReroll, undefined);
  assert.equal(next.priority, human.id);
});

test("Titan Dragonoid bb-270 gets its Dan Kouzo conditional power bonus", () => {
  const titan = catalogueCard("bb-270", "titan-dragonoid-dan-bonus");
  const dan = catalogueCard("bb-207", "dan-kouzo-titan-support");
  const titanBakugan = bakugan("titan-dragonoid", "Pyrus", {
    evoStack: [titan],
  });
  const controller = player("titan-controller", [titanBakugan]);
  const opponent = player("titan-opponent", [bakugan("titan-opponent-b", "Aquos")]);
  const match = matchWith(controller, opponent, "power");

  assert.deepEqual(
    conditionFor("If you control Dan Kouzo, +2000 [B]."),
    { kind: "controls-named-cards", names: ["Dan Kouzo"] },
  );

  const basePower = titan.bPower ?? titanBakugan.bPower;
  assert.equal(evaluateBakuganCharacteristics(match, titanBakugan, controller).power, basePower);

  controller.heroes = [dan];
  const active = evaluateBakuganCharacteristics(match, titanBakugan, controller);
  assert.equal(active.power, basePower + 2000);
  assert.equal(active.doubleStrike, true);

  controller.heroes = [];
  assert.equal(evaluateBakuganCharacteristics(match, titanBakugan, controller).power, basePower);
});

test("Shun Kazami br-77 asks whether to use its optional open-trigger draw", () => {
  const shun = catalogueCard("br-77", "shun-kazami-optional-draw");
  assert.equal(shun.effect, "When you open a Bakugan, you may draw a card.");

  const openedTrigger = ruleDefinitionForCard(shun).abilities.find((ability) => (
    ability.kind === "triggered" && ability.trigger?.event === "BAKUGAN_OPENED"
  ));
  assert.ok(openedTrigger, "Shun's optional draw belongs to the Bakugan-opened trigger");
  const instruction = openedTrigger.instructions.find((candidate) => (
    candidate.effects.some((effect) => effect.kind === "draw")
  ));
  assert.ok(instruction);
  assert.match(instruction.sourceText, /when you open a Bakugan/i);

  const controller = player("shun-controller", [bakugan("shun-b", "Aquos")]);
  const opponent = player("shun-opponent", [bakugan("shun-opponent-b", "Pyrus")]);
  const match = matchWith(controller, opponent, "power");
  const schema = buildChoiceSchema(match, controller.id, shun, instruction.sourceText, {}, "resolve");
  const confirmation = schema.fields.find((field) => field.id === "confirmed");

  assert.ok(confirmation);
  assert.deepEqual(confirmation.options.map((option) => option.id), ["yes", "no"]);
});

test("Bakugan Resurgence Strata does not inherit Battle Brawlers Strata's draw effect", () => {
  const advanceToDraw = (initial: ReturnType<typeof matchWith>) => {
    let state = initial;
    for (let step = 0; step < 4 && state.phase !== "draw"; step += 1) {
      state = nextTurn(state);
    }
    assert.equal(state.phase, "draw");
    return state;
  };
  const ai = player("ai", [bakugan("ai-b", "Aquos")]);
  const human = player("human", [bakugan("human-b", "Pyrus")]);
  const match = matchWith(ai, human, "draw");
  const resurgenceStrata = catalogueCard("br-80", "resurgence-strata");
  const battleBrawlersStrata = catalogueCard("bb-192", "battle-brawlers-strata");

  match.players[0].heroes = [resurgenceStrata];
  assert.equal(extraTurnDrawsForPlayer(match,match.players[0].id), 0);
  assert.equal(turnDrawCountForPlayer(match,match.players[0].id), 1);

  match.players[0].heroes = [battleBrawlersStrata];
  assert.equal(extraTurnDrawsForPlayer(match,match.players[0].id), 1);
  assert.equal(turnDrawCountForPlayer(match,match.players[0].id), 2);

  match.players[0].heroes = [resurgenceStrata, battleBrawlersStrata];
  assert.equal(extraTurnDrawsForPlayer(match,match.players[0].id), 1);
  assert.equal(turnDrawCountForPlayer(match,match.players[0].id), 2);

  const resurgenceTurn = matchWith(
    player("resurgence", [bakugan("resurgence-b", "Aquos")]),
    player("opponent", [bakugan("opponent-b", "Pyrus")]),
    "endPlay",
  );
  resurgenceTurn.players[0].heroes = [resurgenceStrata];
  const nextResurgenceTurn = advanceToDraw(resurgenceTurn);
  assert.equal(nextResurgenceTurn.drawRemainingByPlayer?.resurgence, 1);
  assert.equal(nextResurgenceTurn.drawRemainingByPlayer?.opponent, 1);

  const battleBrawlersTurn = matchWith(
    player("battle-brawlers", [bakugan("battle-brawlers-b", "Aquos")]),
    player("other", [bakugan("other-b", "Pyrus")]),
    "endPlay",
  );
  battleBrawlersTurn.players[0].heroes = [battleBrawlersStrata];
  const nextBattleBrawlersTurn = advanceToDraw(battleBrawlersTurn);
  assert.equal(nextBattleBrawlersTurn.drawRemainingByPlayer?.["battle-brawlers"], 2);
  assert.equal(nextBattleBrawlersTurn.drawRemainingByPlayer?.other, 2);
});


test("AI declines Deep Dive's optional Reroll when a Double Core already wins by 400 B", () => {
  for (const reverseDeck of [false, true]) {
    const deepDive = catalogueCard("br-6", `winning-deep-dive-${reverseDeck}`);
    const standTogether = catalogueCard("bb-165", `stand-together-${reverseDeck}`);
    const filler = catalogueCard("bb-10", `deck-filler-${reverseDeck}`);
    const ai = player(`ai-${reverseDeck}`, [bakugan(`ai-b-${reverseDeck}`, "Aquos")]);
    const human = player(`human-${reverseDeck}`, [bakugan(`human-b-${reverseDeck}`, "Pyrus")]);
    addEnergy(ai, 4);
    ai.deckCards = reverseDeck ? [filler, standTogether] : [standTogether, filler];
    ai.deck = ai.deckCards.length;
    const match = matchWith(ai, human, "power");
    establishWinningDoubleCore(match, ai, human);
    establishPendingDeepDiveReroll(match, ai, deepDive);
    const next = advanceBaseOpponentAi(match, ai.id);
    assert.ok(next);
    assert.equal(next.pendingReroll, undefined);
    assert.equal(next.rerollSequence, 0);
    assert.equal(
      next.players.find((candidate) => candidate.id === ai.id)!.bakugan[0].heldCoreCells.length,
      2,
    );
  }
});

test("AI accepts Deep Dive's optional Reroll when it missed and the Reroll can recover", () => {
  const deepDive = catalogueCard("br-6", "losing-deep-dive-choice");
  const ai = player("choice-ai", [bakugan("choice-ai-b", "Aquos")]);
  const human = player("choice-human", [bakugan("choice-human-b", "Pyrus")]);
  const match = matchWith(ai, human, "power");
  establishSingleMiss(match, ai, human);
  match.placements.push({
    playerId: human.id,
    core: { ...core("choice-recovery-core"), bonus: 800 },
    cell: "h4-3",
    order: 2,
  });
  establishPendingDeepDiveReroll(match, ai, deepDive);
  const next = advanceBaseOpponentAi(match, ai.id);
  assert.ok(next);
  assert.ok(next.pendingReroll || next.phase === "reroll");
});

test("AI conserves Deep Dive while already winning a Double-Core Brawl", () => {
  const deepDive = catalogueCard("br-6", "conserve-deep-dive");
  const ai = player("conserve-ai", [bakugan("conserve-ai-b", "Aquos")], [deepDive]);
  const human = player("conserve-human", [bakugan("conserve-human-b", "Pyrus")]);
  addEnergy(ai, 1);
  const match = matchWith(ai, human, "power");
  establishWinningDoubleCore(match, ai, human);
  const next = advanceOpponentAi(match, ai.id);
  assert.ok(next);
  const nextAi = next.players.find((candidate) => candidate.id === ai.id)!;
  assert.equal(nextAi.hand.some((card) => card.id === deepDive.id), true);
  assert.equal(next.batch.some((effect) => effect.card.id === deepDive.id), false);
  assert.equal(nextAi.bakugan[0].heldCoreCells.length, 2);
});


test("free Empower effects reduce the payable Empower cost to zero", () => {
  const controller = player("empower-controller", [bakugan("empower-b", "Haos")]);
  const opponent = player("empower-opponent", [bakugan("empower-opponent-b", "Pyrus")]);
  const match = matchWith(controller, opponent, "power");
  // Poison Sting has a printed two-Energy cost and an additional
  // three-Energy Empower cost; use its canonical typed definition.
  const empowerCard = catalogueCard("sv-61", "free-empower-card");

  assert.equal(
    cardCostBreakdown(match, controller.id, empowerCard, { empower: "yes" }).empowerCost,
    3,
  );

  match.nextCardEmpowerFree[controller.id] = true;

  assert.equal(
    cardCostBreakdown(match, controller.id, empowerCard, { empower: "yes" }).empowerCost,
    0,
  );
});

test("Aquos Bubble replaces its base bonus without targeting the enemy team", () => {
  const bubble = catalogueCard("av-5");
  const spell = ruleDefinitionForCard(bubble).abilities.find((ability) => ability.kind === "spell");
  assert.ok(spell);
  assert.equal(spell.instructions.length, 1);
  const instruction = spell.instructions[0];
  assert.equal(instruction.condition.kind, "always");
  assert.equal(instruction.effects.length, 1);
  const effect = instruction.effects[0];
  assert.ok(effect.kind === "conditional" && effect.replacement);
  assert.deepEqual(effect.condition, { kind: "same-faction-team", owner: "opponent" });
  for (const [branch, amount] of [[effect.whenTrue, 1500], [effect.whenFalse, 500]] as const) {
    assert.equal(branch?.length, 1);
    const modifier = branch?.[0];
    assert.ok(modifier?.kind === "modify-stat");
    assert.equal(modifier.stat, "power");
    assert.equal(modifier.amount, amount);
    assert.equal(modifier.scope, "target");
  }

  const scenarios: { factions: Faction[]; bonus: number }[] = [
    { factions: ["Aquos", "Aquos", "Aquos"], bonus: 1500 },
    { factions: ["Pyrus", "Pyrus", "Pyrus"], bonus: 1500 },
    { factions: ["Aquos", "Aquos", "Pyrus"], bonus: 500 },
    { factions: ["Aquos", "Pyrus", "Darkus"], bonus: 500 },
  ];
  for (const { factions, bonus } of scenarios) {
    for (const reverse of [false, true]) {
      const controller = player("bubble-controller", [
        bakugan("bubble-active", "Aquos", { open: true }),
        bakugan("bubble-reserve", "Darkus"),
      ]);
      const opponent = player("bubble-opponent", factions.map((faction, index) =>
        bakugan(`bubble-enemy-${index}`, faction, { open: index === 0 }),
      ));
      const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
      const before = new Map(state.players.flatMap((owner) => owner.bakugan.map((member) =>
        [member.id, evaluateBakuganCharacteristics(state, member, owner).power] as const,
      )));
      const resolved = resolveStructuredEffect(state, createRuleObject({
        controllerId: controller.id,
        cardOwnerId: controller.id,
        card: bubble,
        ability: spell,
        kind: "card",
      }));
      assert.equal(resolved.batch.length, 0);
      for (const owner of resolved.players) {
        for (const member of owner.bakugan) {
          assert.equal(
            evaluateBakuganCharacteristics(resolved, member, owner).power,
            before.get(member.id)! + (member.id === "bubble-active" ? bonus : 0),
            `${factions.join(",")} / reverse=${reverse} / ${member.id}`,
          );
        }
      }
    }
  }
});

test("Fusion-target Actions preserve base effects and gate only their Fusion payoff", () => {
  for (const [id, bonus, payoff] of [["sv-4", 500, "draw"], ["sv-25", 600, "reroll"]] as const) {
    const spell = ruleDefinitionForCard(catalogueCard(id)).abilities.find((ability) => ability.kind === "spell");
    assert.ok(spell);
    assert.equal(spell.instructions.length, 2, id);
    const [base, conditional] = spell.instructions;
    assert.equal(base.condition.kind, "always");
    const modifier = base.effects.find((effect) => effect.kind === "modify-stat");
    assert.ok(modifier?.kind === "modify-stat");
    assert.equal(modifier.amount, bonus);
    assert.deepEqual(conditional.condition, { kind: "fusion", subject: "target" });
    assert.ok(conditional.effects.some((effect) => effect.kind === payoff), id);
  }
  for (const [id, normal, fused] of [["sv-12", -2, -8], ["sv-31", 2, 5]] as const) {
    const spell = ruleDefinitionForCard(catalogueCard(id)).abilities.find((ability) => ability.kind === "spell");
    assert.ok(spell);
    assert.equal(spell.instructions.length, 1, id);
    const effect = spell.instructions[0].effects[0];
    assert.ok(effect.kind === "conditional" && effect.replacement);
    assert.deepEqual(effect.condition, { kind: "fusion", subject: "target" });
    for (const [branch, amount] of [[effect.whenTrue, fused], [effect.whenFalse, normal]] as const) {
      assert.equal(branch?.length, 1);
      const modifier = branch?.[0];
      assert.ok(modifier?.kind === "modify-stat");
      assert.equal(modifier.stat, "damage");
      assert.equal(modifier.amount, amount);
    }
  }
});

test("Bakufusion Power draws only for its fused recipient", () => {
  for (const fused of [false, true]) {
    for (const reverse of [false, true]) {
      const card = catalogueCard("sv-4");
      const controller = player("fusion-controller", [
        bakugan("fusion-active", "Aquos", { open: true, fused }),
        bakugan("fusion-reserve", "Darkus", { fused: true }),
      ]);
      const opponent = player("fusion-opponent", [
        bakugan("fusion-enemy", "Pyrus", { open: true, fused: true }),
      ]);
      controller.deckCards = [catalogueCard("sv-6")];
      controller.deck = 1;
      const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
      const before = totalPower(state, controller.id);
      const enemyBefore = totalPower(state, opponent.id);
      const spell = ruleDefinitionForCard(card).abilities.find((ability) => ability.kind === "spell");
      assert.ok(spell);
      let resolved = resolveStructuredEffect(state, createRuleObject({
        controllerId: controller.id,
        cardOwnerId: controller.id,
        card,
        ability: spell,
        kind: "card",
      }));
      assert.equal(totalPower(resolved, controller.id), before + 500);
      assert.equal(totalPower(resolved, opponent.id), enemyBefore);
      assert.equal(activePendingDraw(resolved)?.playerId, fused ? controller.id : undefined);
      if (fused) resolved = drawPendingCard(resolved, controller.id);
      assert.equal(activePendingDraw(resolved), null);
      assert.equal(resolved.players.find((owner) => owner.id === controller.id)!.hand.length, fused ? 1 : 0);
    }
  }
});

test("Haos Hyper Garganoid Ultra requires three controlled Heroes for both fixed bonuses", () => {
  const evo = catalogueCard("bb-251");
  const expected = {
    kind: "expression",
    expression: {
      kind: "compare-number",
      left: { kind: "count", source: "hero", owner: "controller" },
      operator: ">=",
      right: 3,
    },
  };
  for (const wording of ["Heroes", "Hero cards", "Hero\n cards"]) {
    assert.deepEqual(conditionFor(`If you have three or more ${wording} in play, +500 [B].`), expected);
  }
  const instructions = ruleDefinitionForCard(evo).abilities.flatMap(ability => ability.instructions);
  const bonus = instructions.find(instruction => instruction.effects.some(effect => effect.kind === "modify-stat"));
  assert.ok(bonus);
  assert.deepEqual(bonus.condition, expected);
  assert.deepEqual(bonus.effects.filter(effect => effect.kind === "modify-stat").map(effect => [effect.stat, effect.amount]), [["power", 500], ["damage", 5]]);

  const character = CARDS.find(card => card.type === "Character" && card.faction === "Haos" && [card.name, card.displayName].includes(evo.evolvesFrom ?? ""));
  assert.ok(character, "Missing Haos Garganoid Ultra Character");
  // Use inert Hero fixtures to isolate the Evo from unrelated Hero abilities.
  const inertHeroes = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => ({
    ...catalogueCard("bb-191", `${prefix}-${index}`),
  }));
  for (const reverse of [false, true]) {
    const target = bakugan("garganoid", "Haos", {
      character: { ...character, id: "garganoid-character" },
      evoStack: [evo], open: true,
    });
    const controller = player("garganoid-controller", [target, bakugan("garganoid-ally", "Aquos")]);
    const opponent = player("garganoid-opponent", [bakugan("garganoid-enemy", "Pyrus", { open: true })]);
    const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
    const owner = state.players.find(candidate => candidate.id === controller.id)!;
    const enemy = state.players.find(candidate => candidate.id === opponent.id)!;
    const evolved = owner.bakugan[0];
    const ally = owner.bakugan[1];
    const beforeAlly = evaluateBakuganCharacteristics(state, ally, owner);
    enemy.heroes = inertHeroes("enemy-hero", 3);
    owner.hand = inertHeroes("hand-hero", 3);
    owner.discard = inertHeroes("discard-hero", 3);
    for (const count of [0, 1, 2, 3, 4, 2, 3, 0]) {
      owner.heroes = inertHeroes("friendly-hero", count);
      const stats = evaluateBakuganCharacteristics(state, evolved, owner);
      assert.equal(stats.power, evo.bPower! + (count >= 3 ? 500 : 0), `power: ${count} Heroes`);
      assert.equal(stats.damage, evo.damage! + (count >= 3 ? 5 : 0), `damage: ${count} Heroes`);
      const allyStats = evaluateBakuganCharacteristics(state, ally, owner);
      assert.equal(allyStats.power, beforeAlly.power);
      assert.equal(allyStats.damage, beforeAlly.damage);
    }
  }
});

test("Fusion-team Evo bonuses and cost reductions require an actually fused friendly Bakugan", () => {
  const expected = {
    kind: "expression",
    expression: {
      kind: "compare-number",
      left: { kind: "count", source: "fusion-bakugan", owner: "controller" },
      operator: ">=",
      right: 1,
    },
  };
  const pegatrix = catalogueCard("sv-143");
  const reduction = ruleDefinitionForCard(pegatrix).play.costModifiers.find(modifier => modifier.kind === "cost-reduce");
  assert.ok(reduction);
  assert.deepEqual(reduction.condition, expected);
  for (const id of ["sv-132", "sv-134", "sv-137", "sv-141"]) {
    const evo = catalogueCard(id);
    const instruction = ruleDefinitionForCard(evo).abilities.flatMap(ability => ability.instructions)
      .find(candidate => candidate.effects.some(effect => effect.kind === "modify-stat" || effect.kind === "grant-keyword"));
    assert.ok(instruction, id);
    assert.deepEqual(instruction.condition, expected, id);
    for (const reverse of [false, true]) {
      const target = bakugan("fusion-evo", evo.faction, { evoStack: [evo], open: true });
      const teammate = bakugan("fusion-teammate", "Aquos", { fused: false });
      const reserve = bakugan("fusion-reserve", "Darkus", { fused: false });
      const controller = player("fusion-team-controller", [target, teammate, reserve]);
      const opponent = player("fusion-team-opponent", [bakugan("fusion-team-enemy", "Pyrus", { fused: true, open: true })]);
      const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
      const owner = state.players.find(candidate => candidate.id === controller.id)!;
      const [evolved, ally, other] = owner.bakugan;
      // A Fusion-capable teammate is not enough until its fused flag is set.
      ally.fusionCharacter = { ...ally.character };
      for (const [first, second, open] of [
        [false, false, false], [true, false, false], [true, false, true],
        [true, true, true], [false, true, false], [false, false, false],
      ]) {
        ally.fused = first;
        other.fused = second;
        ally.open = open;
        const active = first || second;
        const stats = evaluateBakuganCharacteristics(state, evolved, owner);
        assert.equal(stats.power, evo.bPower! + (active && id === "sv-137" ? 600 : 0), id);
        assert.equal(stats.damage, evo.damage! + (active && id === "sv-134" ? 10 : 0), id);
        assert.equal(stats.frostStrike, active && id === "sv-132" ? 3 : 0, id);
        assert.equal(stats.shadowStrike, active && id === "sv-141", id);
        assert.equal(cardCostBreakdown(state, owner.id, pegatrix).total, active ? 2 : 5, id);
      }
    }
  }
});

test("Shun Flowstate separates the conditional team bonus from its once-per-turn draw", () => {
  const shun = catalogueCard("ps1-17");
  const definition = ruleDefinitionForCard(shun);
  const condition = conditionFor("If you play three or more cards in the same turn");
  assert.deepEqual(condition, {
    kind: "expression", expression: {
      kind: "compare-number", left: { kind: "count", source: "cards-played", owner: "controller" },
      operator: ">=", right: 3,
    },
  });
  const ongoing = definition.abilities.find(ability => ability.kind === "static");
  const triggered = definition.abilities.find(ability => ability.kind === "triggered");
  assert.ok(ongoing);
  assert.ok(triggered);
  assert.deepEqual(ongoing.instructions[0].condition, condition);
  assert.ok(ongoing.instructions[0].effects.some(effect => effect.kind === "modify-stat" && effect.amount === 600 && effect.duration === "while-source-active"));
  assert.ok(!ongoing.instructions.some(instruction => instruction.effects.some(effect => effect.kind === "draw")));
  assert.equal(triggered.trigger?.event, "CARD_PLAYED");
  assert.equal(triggered.trigger?.relationship, "controller");
  assert.deepEqual(triggered.trigger?.interveningCondition, condition);
  assert.equal(triggered.trigger?.limit?.kind, "once-per-turn");
  assert.ok(triggered.instructions.some(instruction => instruction.effects.some(effect => effect.kind === "draw")));
  assert.ok(!triggered.instructions.some(instruction => instruction.effects.some(effect => effect.kind === "modify-stat")));
  const controller = player("flowstate-controller", [bakugan("flowstate-a", "Aquos", { open: true }), bakugan("flowstate-b", "Haos")]);
  const opponent = player("flowstate-opponent", [bakugan("flowstate-enemy", "Pyrus", { open: true })]);
  const state = matchWith(controller, opponent, "power");
  const owner = state.players.find(candidate => candidate.id === controller.id)!;
  const enemy = state.players.find(candidate => candidate.id === opponent.id)!;
  const baseline = owner.bakugan.map(member => evaluateBakuganCharacteristics(state, member, owner).power);
  const enemyBaseline = evaluateBakuganCharacteristics(state, enemy.bakugan[0], enemy).power;
  owner.heroes = [shun];
  enemy.cardsPlayedThisTurn = 3;
  for (const count of [0, 1, 2, 3, 4, 6, 0, 3]) {
    owner.cardsPlayedThisTurn = count;
    owner.bakugan.forEach((member, index) => assert.equal(evaluateBakuganCharacteristics(state, member, owner).power, baseline[index] + (count >= 3 ? 600 : 0)));
    assert.equal(evaluateBakuganCharacteristics(state, enemy.bakugan[0], enemy).power, enemyBaseline);
  }
  owner.heroes = [];
  owner.bakugan.forEach((member, index) => assert.equal(evaluateBakuganCharacteristics(state, member, owner).power, baseline[index]));
});

test("Ventus Hydorous compiles its reveal comparison as a self-opening trigger only", () => {
  const card = catalogueCard("ff-237");
  const abilities = ruleDefinitionForCard(card).abilities;
  const trigger = abilities.find(ability => ability.kind === "triggered");
  assert.ok(trigger);
  assert.equal(trigger.trigger?.event, "BAKUGAN_OPENED");
  assert.equal(trigger.trigger?.source, "self");
  assert.deepEqual(trigger.instructions.flatMap(instruction => instruction.effects).filter(effect => effect.kind === "compare-revealed-deck-costs"), [
    { kind: "compare-revealed-deck-costs", bonus: 300, damageBonus: 3, targetChoiceId: "sourceBakuganId" },
  ]);
  assert.ok(!abilities.filter(ability => ability.kind !== "triggered").some(ability => ability.instructions.some(instruction => instruction.effects.some(effect => effect.kind === "modify-stat"))));
  for (const reverse of [false, true]) {
    const hydorous = bakugan("hydorous-comparison", "Ventus", { character: card, open: true });
    const controller = player("hydorous-controller", [hydorous, bakugan("hydorous-ally", "Aquos")]);
    const opponent = player("hydorous-opponent", [bakugan("hydorous-enemy", "Pyrus", { open: true })]);
    const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
    const owner = state.players.find(candidate => candidate.id === controller.id)!;
    const source = owner.bakugan[0];
    const baseline = evaluateBakuganCharacteristics(state, source, owner);
    assert.equal(baseline.power, 400);
    assert.equal(baseline.damage, 1);
    for (const [ownCost, enemyCost] of [[5, 3], [3, 5], [4, 4], [0, 0]]) {
      const fresh = structuredClone(state);
      const friendly = fresh.players.find(candidate => candidate.id === controller.id)!;
      const enemy = fresh.players.find(candidate => candidate.id === opponent.id)!;
      friendly.deckCards = [{ ...catalogueCard("sv-4", "hydorous-own-reveal"), cost: ownCost }];
      enemy.deckCards = [{ ...catalogueCard("sv-4", "hydorous-enemy-reveal"), cost: enemyCost }];
      friendly.deck = enemy.deck = 1;
      const resolved = resolveStructuredEffect(fresh, createRuleObject({
        controllerId: friendly.id, cardOwnerId: friendly.id, card, ability: trigger, kind: "trigger",
        choices: { sourceBakuganId: source.id, targetBakuganId: friendly.bakugan[1].id },
      }));
      const resultOwner = resolved.players.find(candidate => candidate.id === friendly.id)!;
      const stats = evaluateBakuganCharacteristics(resolved, resultOwner.bakugan[0], resultOwner);
      assert.equal(stats.power, 400 + (ownCost > enemyCost ? 300 : 0));
      assert.equal(stats.damage, 1 + (ownCost > enemyCost ? 3 : 0));
      assert.deepEqual(resultOwner.deckCards, friendly.deckCards);
      assert.deepEqual(resolved.players.find(candidate => candidate.id === enemy.id)!.deckCards, enemy.deckCards);
    }
  }
});

test("Brutal Barrage checks either player's empty hand once on its own play trigger", () => {
  const gear = catalogueCard("ff-102");
  const condition = conditionFor("If a player has no cards in hand");
  assert.equal(condition.kind, "expression");
  if (condition.kind === "expression") assert.equal(typeof condition.expression === "object" && condition.expression.kind, "or");
  const abilities = ruleDefinitionForCard(gear).abilities;
  const trigger = abilities.find(ability => ability.kind === "triggered");
  assert.ok(trigger);
  assert.equal(trigger.trigger?.event, "CARD_PLAYED");
  assert.equal(trigger.trigger?.source, "self");
  assert.deepEqual(trigger.trigger?.interveningCondition, condition);
  const modifiers = trigger.instructions.flatMap(instruction => instruction.effects.filter(effect => effect.kind === "modify-stat"));
  assert.deepEqual(modifiers.map(effect => [effect.stat, effect.amount]), [["power", 500], ["damage", 5]]);
  assert.ok(trigger.instructions.some(instruction => JSON.stringify(instruction.condition) === JSON.stringify(condition)));
  for (const reverse of [false, true]) {
    const controller = player("barrage-controller", [bakugan("barrage-target", "Darkus", { open: true })]);
    const opponent = player("barrage-opponent", [bakugan("barrage-enemy", "Pyrus", { open: true })]);
    const state = reverse ? matchWith(opponent, controller, "power") : matchWith(controller, opponent, "power");
    const owner = state.players.find(candidate => candidate.id === controller.id)!;
    const enemy = state.players.find(candidate => candidate.id === opponent.id)!;
    for (const [ownCount, enemyCount] of [[1, 1], [0, 1], [1, 0], [0, 0]]) {
      owner.hand = Array.from({ length: ownCount }, () => catalogueCard("sv-4"));
      enemy.hand = Array.from({ length: enemyCount }, () => catalogueCard("sv-4"));
      assert.equal(ruleConditionActive(state, owner, condition, owner.bakugan[0], {}, gear), ownCount === 0 || enemyCount === 0);
    }
  }
});

test("Attack-threshold non-faction Flips require three revealed damage cards", () => {
  for (const [id, excluded] of [["ff-68", "Aquos"], ["ff-70", "Darkus"], ["ff-72", "Haos"], ["ff-74", "Pyrus"], ["ff-76", "Ventus"]] as const) {
    const card = catalogueCard(id);
    const condition = conditionFor(card.effect);
    assert.deepEqual(condition, { kind: "cards-flipped-this-attack", minimum: 3 });
    const defender = player("threshold-defender", [bakugan("threshold-defender-b", "Aquos")]);
    const attacker = player("threshold-attacker", [bakugan("threshold-attacker-b", "Aurelus", { open: true })]);
    const state = matchWith(defender, attacker, "damage");
    state.pendingLoser = defender.id;
    state.damageOrigin = "";
    state.damageFaction = "Aurelus";
    for (const count of [0, 1, 2, 3, 4, 0]) {
      state.cardsFlippedThisAttack = count;
      assert.equal(flipStopsDamage(state, card), count >= 3, id);
      assert.equal(ruleConditionActive(state, state.players.find(p => p.id === defender.id)!, condition), count >= 3, id);
    }
    state.cardsFlippedThisAttack = 3;
    state.damageFaction = excluded;
    assert.equal(flipStopsDamage(state, card), false, id);
  }
});

test("Silent Spears AR has optional unrestricted destruction, unlike its RA printing", () => {
  const ar = ruleDefinitionForCard(catalogueCard("av-92-silent-spears-ar"));
  const ra = ruleDefinitionForCard(catalogueCard("av-92-silent-spears"));
  const trigger = ar.abilities.find(ability => ability.kind === "triggered");
  assert.ok(trigger);
  assert.equal(trigger.trigger?.event, "CARD_PLAYED");
  assert.equal(trigger.trigger?.source, "self");
  assert.ok(trigger.instructions.some(instruction => instruction.effects.some(effect =>
    effect.kind === "move" && effect.verb === "destroy" && effect.object === "card" && effect.amount === 1)));
  assert.ok(!ra.abilities.some(ability => ability.instructions.some(instruction => instruction.effects.some(effect =>
    effect.kind === "move" && effect.verb === "destroy"))));
});

test("Maximus Hydorous grants optional unrestricted free Gear play while Hyper Pharol remains source-only", () => {
  for (const [id, event, sourceOnly] of [
    ["av-126", "CARD_PLAYED", false],
    ["av-139", "BAKUGAN_OPENED", true],
  ] as const) {
    const definition = ruleDefinitionForCard(catalogueCard(id));
    const trigger = definition.abilities.find(ability => ability.kind === "triggered" && ability.trigger?.event === event);
    assert.ok(trigger, id);
    const plays = trigger.instructions.flatMap(instruction => instruction.effects).filter(effect => effect.kind === "play");
    assert.equal(plays.length, 1, id);
    assert.equal(plays[0].source, "hand");
    assert.equal(plays[0].free, true);
    assert.equal(plays[0].cardType, "Baku-Gear");
    assert.equal(Boolean(plays[0].onSourceBakugan), sourceOnly);
    assert.ok(trigger.instructions.some(instruction => /\bmay\b/i.test(instruction.sourceText)));
  }
});

test("Hyper Pegatrix recovers one optional Baku-Gear from its own discard pile", () => {
  const definition = ruleDefinitionForCard(catalogueCard("ff-128"));
  const trigger = definition.abilities.find(ability => ability.kind === "triggered" && ability.trigger?.event === "CARD_PLAYED");
  assert.ok(trigger);
  const instructions = trigger.instructions;
  assert.ok(instructions.some(instruction => instruction.effects.some(effect =>
    effect.kind === "move" && effect.verb === "return" && effect.object === "baku-gear"
    && effect.sourceZone === "discard" && effect.amount === 1)));
  const choices = instructions.flatMap(instruction => instruction.choices);
  const recovery = choices.find(choice => choice.id === "discardCardIds");
  assert.ok(recovery);
  assert.equal(recovery.selector, "discard-card");
  assert.equal(recovery.cardType, "Baku-Gear");
  assert.equal(recovery.owner, "controller");
  assert.equal(recovery.optional, true);
  assert.equal(recovery.minimum, 0);
  assert.equal(recovery.maximum, 1);
  assert.ok(!choices.some(choice => choice.selector === "card-in-play" || choice.id === "confirmed"));
});

test("Haos Pharol compiles a self-opening, controller-only turn Gear discount", () => {
  const definition = ruleDefinitionForCard(catalogueCard("ff-231"));
  const trigger = definition.abilities.find(ability => ability.kind === "triggered" && ability.trigger?.event === "BAKUGAN_OPENED");
  assert.ok(trigger);
  assert.equal(trigger.trigger?.source, "self");
  const costs = trigger.instructions.flatMap(instruction => instruction.effects).filter(effect => effect.kind === "cost");
  assert.equal(costs.length, 1);
  assert.equal(costs[0].operation, "reduce");
  assert.equal(costs[0].amount, 1);
  assert.equal(costs[0].duration, "turn");
  assert.equal(costs[0].cardType, "Baku-Gear");
  assert.equal(costs[0].playerScope, "controller");
});

test("Energy Funnel keeps its power bonus separate from the target-Fusion Reroll", () => {
  const definition = ruleDefinitionForCard(catalogueCard("sv-25"));
  const instructions = definition.abilities.flatMap(ability => ability.instructions);
  const bonus = instructions.find(instruction => instruction.effects.some(effect => effect.kind === "modify-stat" && effect.stat === "power" && effect.amount === 600));
  const reroll = instructions.find(instruction => instruction.effects.some(effect => effect.kind === "reroll"));
  assert.ok(bonus);
  assert.ok(reroll);
  assert.notEqual(bonus.id, reroll.id);
  assert.equal(bonus.condition.kind, "always");
  assert.deepEqual(reroll.condition, { kind: "fusion", subject: "target" });
  assert.ok(reroll.effects.some(effect => effect.kind === "reroll" && !effect.mandatory));
});

test("Heaven and Earth Strike defers the additional Core until a successful Reroll", () => {
  const definition = ruleDefinitionForCard(catalogueCard("av-53"));
  const instructions = definition.abilities.flatMap(ability => ability.instructions);
  const reroll = instructions.findIndex(instruction => instruction.effects.some(effect => effect.kind === "reroll"));
  const attachment = instructions.findIndex(instruction => instruction.effects.some(effect => effect.kind === "move" && effect.verb === "attach" && effect.object === "bakucore"));
  assert.ok(reroll >= 0);
  assert.ok(attachment > reroll);
  assert.equal(instructions[attachment].condition.kind, "reroll-opened");
  assert.ok(!instructions[reroll].choices.some(choice => choice.id === "coreCell"));
  assert.ok(instructions[attachment].choices.some(choice => choice.id === "coreCell" && choice.timing === "resolve"));
  assert.ok(!definition.play.choices.some(choice => choice.id === "coreCell" && choice.timing === "announce"));
});
