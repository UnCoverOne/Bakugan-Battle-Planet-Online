import test from "node:test";
import assert from "node:assert/strict";
import { CARD_BY_ID, CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import {
  createMatch, flipStopsDamage, passPriority, playCard,
  resolveStructuredEffect, submitCardChoice, type GameCard, type MatchState,
} from "../lib/game";
import { chooseChoicesFromSchema } from "../lib/opponentAiBase";
import { ruleDefinitionForCard, validateCardAgainstRules } from "../lib/rules/catalogue";
import { parseAtomicEffects } from "../lib/rules/catalogue-primitives";

function card(id: string, instance = id): GameCard {
  const original = CARD_BY_ID.get(id);
  assert.ok(original, "Missing " + id);
  return { ...structuredClone(original), id: instance };
}

function fixture(energy = 3) {
  const state = createMatch("ENERGY-CHARGE", "bo1", [
    makePlayer("human", "Human", STARTER_DECKS[0]),
    makePlayer("bot", "Cubbo BOT", STARTER_DECKS[1]),
  ]);
  state.phase = "power";
  state.turn = 7;
  state.priority = state.startingPlayer = "human";
  state.passes = [];
  state.batch = [];
  state.pendingChoice = undefined;
  const [human, bot] = state.players;
  const charge = card("sv-59", "energy-charge");
  human.energyZone = Array.from({ length: 4 }, (_, i) => card("bb-10", "human-energy-" + i));
  bot.energyZone = Array.from({ length: energy }, (_, i) => card("bb-10", "bot-energy-" + i));
  bot.deckCards = Array.from({ length: 15 }, (_, i) => card("bb-17", "bot-deck-" + i));
  bot.deck = bot.deckCards.length;
  return { state, human, bot, charge };
}

function startAlreadyPaid(state: MatchState, charge: GameCard) {
  return resolveStructuredEffect(state, {
    id: "charge-batch",
    kind: "card",
    controllerId: "human",
    card: charge,
    choices: {},
    effect: charge.effect,
  });
}

function decisionPrompt(state: MatchState) {
  const field = state.pendingChoice?.schema.fields.find((field) => field.id === "mode");
  assert.ok(field, "Energy Charge must stage its opponent decision");
  assert.equal(field.chooserId, "bot");
  assert.equal(field.required, true);
  assert.deepEqual(field.options.map((option) => option.id), ["accept-attack", "destroy-energy"]);
  return field;
}

test("Energy Charge compiles mandatory exclusive outcomes, not a silent sequence", () => {
  const charge = card("sv-59");
  assert.equal(validateCardAgainstRules(charge), true);
  const instructions = ruleDefinitionForCard(charge).abilities.flatMap((ability) => ability.instructions);
  assert.equal(instructions.length, 3);
  assert.equal(instructions[0].choices[0].chooser, "opponent");
  assert.deepEqual(
    instructions.slice(1).map((instruction) => (
      instruction.condition.kind === "mode-selected" ? instruction.condition.mode : null
    )),
    ["accept-attack", "destroy-energy"],
  );
  const attack = instructions[1].actions.find((action) => action.kind === "attack");
  assert.deepEqual(attack, {
    kind: "attack", amount: 4, faction: "Darkus", factions: ["Darkus", "Pyrus"],
  });
  assert.deepEqual(
    instructions[2].actions.find((action) => action.kind === "move" && action.object === "energy"),
    { kind: "move", object: "energy", verb: "destroy", amount: 2, playerScope: "opponent" },
  );
  assert.equal(instructions[2].choices[0].chooser, "opponent");
  assert.equal(instructions[2].choices[0].minimum, 2);
});

test("accepting Energy Charge creates a four-damage multifaction attack", () => {
  const { state, charge } = fixture(2);
  const started = startAlreadyPaid(state, charge);
  decisionPrompt(started);
  const accepted = submitCardChoice(started, "bot", { mode: "accept-attack" });
  assert.equal(accepted.phase, "damage");
  assert.equal(accepted.pendingLoser, "bot");
  assert.equal(accepted.pendingDamage, 4);
  assert.deepEqual(accepted.damageFactions, ["Darkus", "Pyrus"]);
  assert.equal(accepted.players[1].energyZone.length, 2);
  assert.ok(accepted.batch.some((pending) => pending.card.catalogId === "sv-59"));
  // A separate effect attack is not the selected Bakugan's attack.
  const pyrusStop = CARDS.find((candidate) => (
    candidate.type === "Flip"
    && /\[Stop\]/i.test(candidate.effect)
    && /\[Pyrus\]/i.test(candidate.effect)
  ));
  if (pyrusStop) {
    const stop = { ...pyrusStop, id: "stop-pyrus" };
    assert.equal(flipStopsDamage(accepted, stop), true);
  }
});

test("declining Energy Charge requires the opponent to destroy exactly two cards", () => {
  const { state, charge } = fixture(3);
  const started = startAlreadyPaid(state, charge);
  decisionPrompt(started);
  const rejected = submitCardChoice(started, "bot", { mode: "destroy-energy" });
  const selected = rejected.pendingChoice?.schema.fields.find((field) => field.id === "targetEnergyIds");
  assert.ok(selected);
  assert.equal(selected.chooserId, "bot");
  assert.equal(selected.minimum, 2);
  assert.equal(selected.maximum, 2);
  assert.deepEqual(selected.options.map((option) => option.ownerId), ["bot", "bot", "bot"]);
  assert.throws(() => submitCardChoice(rejected, "human", {
    targetEnergyIds: selected.options.slice(0, 2).map((option) => option.id),
  }), /another player|belongs to another/i);
  const result = submitCardChoice(rejected, "bot", {
    targetEnergyIds: selected.options.slice(0, 2).map((option) => option.id),
  });
  assert.equal(result.players[1].energyZone.length, 1);
  assert.equal(result.players[1].discard.filter((c) => c.id.startsWith("bot-energy-")).length, 2);
  assert.equal(result.players[0].energyZone.length, 4);
  assert.notEqual(result.phase, "damage");
  assert.equal(result.pendingDamage, 0);
  assert.ok(!result.batch.some((pending) => pending.card.catalogId === "sv-59"));
});

test("a mandatory two-Energy destruction uses every available card when fewer exist", () => {
  for (const available of [0, 1, 2]) {
    const { state, charge } = fixture(available);
    const started = startAlreadyPaid(state, charge);
    const rejected = submitCardChoice(started, "bot", { mode: "destroy-energy" });
    if (available === 0) {
      assert.equal(rejected.pendingChoice, undefined);
      assert.equal(rejected.players[1].energyZone.length, 0);
      assert.equal(rejected.pendingDamage, 0);
      continue;
    }
    const field = rejected.pendingChoice?.schema.fields.find((choice) => choice.id === "targetEnergyIds");
    assert.ok(field);
    assert.equal(field.minimum, available);
    assert.equal(field.maximum, available);
    const finished = submitCardChoice(rejected, "bot", {
      targetEnergyIds: field.options.map((option) => option.id),
    });
    assert.equal(finished.players[1].energyZone.length, 0);
    assert.equal(finished.players[1].discard.filter((c) => c.id.startsWith("bot-energy-")).length, available);
    assert.equal(finished.pendingDamage, 0);
  }
});

test("printed numerals and words compile to the same Energy destruction quantity", () => {
  const sample = card("sv-59");
  for (const [wording, amount] of [
    ["Destroy an Energy card", 1],
    ["Destroy 1 Energy card", 1],
    ["Destroy two Energy cards", 2],
    ["Destroy 2 Energy cards", 2],
    ["Destroy three Energy cards", 3],
    ["Destroy 3 Energy cards", 3],
  ] as const) {
    const actions = parseAtomicEffects(sample, wording);
    const destruction = actions.find((action) => action.kind === "move" && action.object === "energy");
    assert.ok(destruction && destruction.kind === "move");
    assert.equal(destruction.amount, amount);
  }
});

test("normal paid Energy Charge and a Dan-style already-paid play use the same resolution", () => {
  const { state, charge } = fixture(2);
  state.players[0].hand = [charge];
  const played = playCard(state, "human", charge.id);
  assert.ok(played.batch.some((pending) => pending.card.id === charge.id));
  const firstPass = passPriority(played, played.priority);
  const secondPass = passPriority(firstPass, firstPass.priority);
  decisionPrompt(secondPass);
});

test("Training AI prefers damage to losing its final Energy, but avoids lethal deck damage", () => {
  const { state, charge } = fixture(2);
  const started = startAlreadyPaid(state, charge);
  const prompt = started.pendingChoice!.schema;
  const choose = (match: MatchState) => chooseChoicesFromSchema(
    match, "human", charge, prompt, "bot", "Opponent chooses an attack or Energy destruction.",
  );
  assert.equal(choose(started).mode, "accept-attack");
  const scarce = structuredClone(started);
  scarce.players[1].deckCards = scarce.players[1].deckCards.slice(0, 2);
  assert.equal(choose(scarce).mode, "destroy-energy");
  const noEnergy = structuredClone(started);
  noEnergy.players[1].energyZone = [];
  assert.equal(choose(noEnergy).mode, "destroy-energy");
});

test("ordinary single-faction attacks retain their original typed contract", () => {
  const sample = card("sv-59");
  assert.deepEqual(parseAtomicEffects(sample, "This makes a [Darkus] attack for 4 [Damage]")
    .find((action) => action.kind === "attack"),
  { kind: "attack", amount: 4, faction: "Darkus" });
});
