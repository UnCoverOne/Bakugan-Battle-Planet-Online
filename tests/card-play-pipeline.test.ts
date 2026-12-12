import { setTurnAdjustment } from "../lib/rules/temporary";
import { isRuleObject } from "../lib/rules/state";
import assert from "node:assert/strict";
import {permissionsGrantedByAbility} from "../lib/rules/permissions";
import test from "node:test";
import { CARD_BY_ID, CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch, passPriority, playCard, redactForPlayer, resolveStructuredEffect, submitCardChoice } from "../lib/game";
import { resolveManualDamage } from "../lib/manualDamage";
import { cardCostBreakdown, cardPaymentModes } from "../lib/rules/costs";
import { createRuleObject } from "../lib/rules/objects";
import { buildChoiceSchemaFromSpecs } from "../lib/rules/choices";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";
import { compileCardEffect } from "../lib/rules/effects";
import { evaluateBakuganCharacteristics } from "../lib/rules/modifiers";
import type { RuleAction } from "../lib/rules/model";

function card(id: string, instance: string) {
  const template = CARD_BY_ID.get(id);
  assert.ok(template, `Missing ${id}`);
  return { ...structuredClone(template), id: instance };
}

function baseMatch(code = "PLAYPIPE") {
  const first = makePlayer("first", "First", STARTER_DECKS[0]);
  const second = makePlayer("second", "Second", STARTER_DECKS[1]);
  const state = createMatch(code, "bo1", [first, second]);
  state.turn = 3;
  state.phase = "power";
  state.priority = first.id;
  state.startingPlayer = first.id;
  return { state, first, second };
}

test("Maximus Mantonoid Ultra exposes its free payment route with three Heroes in play", () => {
  const { state, first } = baseMatch("MAXIMUS-FREE");
  const maximus = card("br-128", "maximus-mantonoid-free");
  first.hand = [maximus];
  first.energy = 0;
  first.energyZone = [];

  first.heroes = [
    card("aa-68", "maximus-hero-one"),
    card("aa-70", "maximus-hero-two"),
  ];
  assert.equal(
    cardPaymentModes(state, first.id, maximus).some((mode) => mode.id.endsWith(":self-free")),
    false,
  );

  first.heroes.push(card("aa-71", "maximus-hero-three"));
  const free = cardPaymentModes(state, first.id, maximus)
    .find((mode) => mode.id.endsWith(":self-free"));
  assert.ok(free);
  assert.equal(free.legal, true);
  assert.equal(free.freeBase, true);
  assert.equal(free.energyCost, 0);
});

test("Magnus, Ultimate Rival grants no bonus before three copies are in play", () => {
  const { state, first } = baseMatch("MAGNUS-COUNT");
  const bakugan = first.bakugan[0];
  const base = evaluateBakuganCharacteristics(state, bakugan, first);
  const copies = [
    card("aa-69", "magnus-copy-one"),
    card("aa-69", "magnus-copy-two"),
    card("aa-69", "magnus-copy-three"),
  ];

  first.heroes = copies.slice(0, 1);
  let evaluated = evaluateBakuganCharacteristics(state, bakugan, first);
  assert.equal(evaluated.power, base.power);
  assert.equal(evaluated.damage, base.damage);

  first.heroes = copies.slice(0, 2);
  evaluated = evaluateBakuganCharacteristics(state, bakugan, first);
  assert.equal(evaluated.power, base.power);
  assert.equal(evaluated.damage, base.damage);

  first.heroes = copies;
  evaluated = evaluateBakuganCharacteristics(state, bakugan, first);
  assert.equal(evaluated.power, base.power + 900);
  assert.equal(evaluated.damage, base.damage + 9);
});

test("Pact of Darkness exposes an unaffordable Sacrifice route instead of allowing a late failed discard", () => {
  const { state, first, second } = baseMatch("PACTFROST");
  state.phase = "damage";
  state.pendingLoser = first.id;
  state.pendingDamage = 2;
  state.priority = first.id;
  const pact = card("bb-152", "pact-frost");
  const fodder = card("bb-1", "pact-fodder");
  first.hand = [fodder];
  first.discard = [pact];
  first.energy = 0;
  first.energyZone = [card("bb-1", "energy-a"), card("bb-1", "energy-b")];
  const attacker = second.bakugan[0];
  attacker.open = true;
  state.damageOrigin = attacker.id;
  setTurnAdjustment(state, attacker.id, "FrostStrike", 3);
  state.revealedFlip = pact;

  const next = resolveManualDamage(state, first.id, pact.id);
  const payment = next.pendingChoice?.schema.fields.find((field) => field.id === "paymentMode");
  assert.ok(payment);
  const sacrifice = payment.options.find((option) => option.id.endsWith(":discard-for-free"));
  assert.equal(sacrifice?.disabled, true);
  assert.match(sacrifice?.description ?? "", /Not enough Energy.*3 required.*2 available/i);
  assert.throws(() => submitCardChoice(next, first.id, { paymentMode: sacrifice!.id }), /illegal selection/i);
  assert.equal(next.players[0].hand.some((candidate) => candidate.id === fodder.id), true);
});

test("Pact of Darkness Sacrifice is a generic atomic alternative cost and free base still pays FrostStrike", () => {
  const { state, first, second } = baseMatch("PACTLEGAL");
  state.phase = "damage";
  state.pendingLoser = first.id;
  state.pendingDamage = 2;
  state.priority = first.id;
  const pact = card("bb-152", "pact-legal");
  const fodder = card("bb-1", "pact-fodder-legal");
  first.hand = [fodder];
  first.discard = [pact];
  first.energy = 0;
  first.energyZone = [card("bb-1", "pe-a"), card("bb-1", "pe-b"), card("bb-1", "pe-c")];
  const attacker = second.bakugan[0];
  attacker.open = true;
  state.damageOrigin = attacker.id;
  setTurnAdjustment(state, attacker.id, "FrostStrike", 3);
  state.revealedFlip = pact;

  let next = resolveManualDamage(state, first.id, pact.id);
  const payment = next.pendingChoice!.schema.fields.find((field) => field.id === "paymentMode")!;
  const sacrifice = payment.options.find((option) => option.id.endsWith(":discard-for-free"))!;
  assert.equal(sacrifice.disabled, false);
  next = submitCardChoice(next, first.id, { paymentMode: sacrifice.id });
  assert.equal(next.pendingChoice?.schema.fields[0]?.id, "discardCardIds");
  next = submitCardChoice(next, first.id, { discardCardIds: [fodder.id] });
  assert.equal(next.pendingChoice, undefined);
  assert.equal(next.players[0].energy, 0);
  assert.equal(next.players[0].hand.some((candidate) => candidate.id === fodder.id), false);
  assert.equal(next.players[0].discard.some((candidate) => candidate.id === fodder.id), true);
  assert.equal(next.batch.some((object) => object.card.id === pact.id && isRuleObject(object)), true);
  assert.equal(next.revealedFlip, undefined);
});

test("conditional self-free cards expose normal and free payment routes", () => {
  const { state, first } = baseMatch("SELF_FREE");
  const fangzor = card("br-102", "fangzor-free");
  first.hand = [fangzor];
  first.discard = Array.from({ length: 20 }, (_, index) => card("bb-1", `discard-${index}`));
  const modes = cardPaymentModes(state, first.id, fangzor);
  const normal = modes.find((mode) => mode.id === "normal");
  const free = modes.find((mode) => mode.id === "br-102:self-free");
  assert.ok(normal && free);
  assert.equal(normal.freeBase, false);
  assert.equal(free.freeBase, true);
  assert.equal(free.energyCost, 0);
  const selected = cardCostBreakdown(state, first.id, fangzor, { paymentMode: free.id }, { selectedAlternativeId: free.id });
  assert.equal(selected.freeBase, true);
  assert.equal(selected.total, 0);
});

test("Sneak Attack stores a turn-scoped free Evo permission for both players", () => {
  const { state, first, second } = baseMatch("SNEAK_FREE");
  const sneak = card("br-10", "sneak-effect");
  const definition = ruleDefinitionForCard(sneak);
  const ability = definition.abilities.find((candidate) => candidate.kind !== "triggered");
  assert.ok(ability);
  state.batch = [createRuleObject({ controllerId: first.id, card: sneak, ability, kind: "card" })];
  let next = passPriority(state, first.id);
  next = passPriority(next, second.id);
  const firstEvo = card("br-102", "first-evo");
  const secondEvo = card("br-128", "second-evo");
  first.hand = [firstEvo];
  second.hand = [secondEvo];
  const liveFirst = next.players.find((player) => player.id === first.id)!;
  const liveSecond = next.players.find((player) => player.id === second.id)!;
  liveFirst.hand = [firstEvo];
  liveSecond.hand = [secondEvo];
  assert.equal(cardCostBreakdown(next, first.id, firstEvo).freeBase, true);
  assert.equal(cardCostBreakdown(next, second.id, secondEvo).freeBase, true);
});


function containsFreePlayPrimitive(actions: RuleAction[]): boolean {
  return actions.some((action) => {
    if (action.kind === "play") return action.free;
    if (action.kind === "cost") return action.operation === "free";
    if (action.kind === "sequence") return containsFreePlayPrimitive(action.effects);
    if (action.kind === "conditional") return containsFreePlayPrimitive(action.whenTrue) || containsFreePlayPrimitive(action.whenFalse ?? []);
    if (action.kind === "replacement") return containsFreePlayPrimitive(action.replaceWith);
    return false;
  });
}

test("every printed free-play card maps to the shared play or payment primitives", () => {
  const printed = CARDS.filter((candidate) => /for free|this is free/i.test(candidate.effect));
  assert.ok(printed.length > 0);
  for (const candidate of printed) {
    const definition = ruleDefinitionForCard(candidate);
    const paymentPrimitive = definition.play.costModifiers.some((modifier) => (
      modifier.kind === "cost-free" || modifier.kind === "cost-alternative"
    ));
    const programPrimitive = compileCardEffect(candidate).instructions.some((instruction) => containsFreePlayPrimitive(instruction.effects));
    const staticEmpower = definition.abilities.some(ability => permissionsGrantedByAbility(ability).includes("empower-free"));
    const freeFusion = /<Fusion> a Bakugan for free/i.test(candidate.effect) && definition.abilities.some(ability =>
      ability.instructions.some(instruction => instruction.effects.some(effect => effect.kind === "fusion" && effect.operation === "fuse")));
    assert.ok(paymentPrimitive || programPrimitive || staticEmpower || freeFusion, `${candidate.catalogId} ${candidate.name} is missing a generalized free-play primitive`);
  }
});

test("Luck Aura's free play becomes a normal typed card play without paying the printed base cost", () => {
  const { state, first } = baseMatch("LUCK_AURA");
  const luck = card("bb-163", "luck-aura-effect");
  const playableTemplate = CARDS.find((candidate) => (
    candidate.type === "Action"
    && candidate.cost !== "X"
    && candidate.cost > 0
    && ruleDefinitionForCard(candidate).play.choices.every((choice) => !["announce", "pay"].includes(choice.timing))
    && !/must Reroll/i.test(candidate.effect)
  ));
  assert.ok(playableTemplate);
  const played = { ...structuredClone(playableTemplate), id: "luck-aura-free-card" };
  first.hand = [played];
  first.energy = 0;
  first.energyZone = [];
  const definition = ruleDefinitionForCard(luck);
  const ability = definition.abilities.find((candidate) => candidate.kind !== "triggered");
  assert.ok(ability);

  let next = resolveStructuredEffect(state, createRuleObject({ controllerId: first.id, card: luck, ability, kind: "card" }));
  assert.equal(next.pendingChoice, undefined);
  assert.equal(next.pendingEffectPlay?.controllerId, first.id);
  assert.equal(next.pendingEffectPlay?.free, true);
  assert.equal(next.pendingEffectPlay?.maximumCost, undefined);
  next = playCard(next, first.id, played.id);
  assert.equal(next.players[0].hand.some((candidate) => candidate.id === played.id), false);
  const object = next.batch.find((candidate) => candidate.card.id === played.id);
  assert.ok(isRuleObject(object));
  assert.equal(object.rulesObjectVersion, 3);
  assert.equal(object.controllerId, first.id);
  assert.equal(next.players[0].cardsPlayedThisTurn, 1);
  assert.ok(next.log.some((entry) => entry.cardInstanceId === played.id && entry.cardEvent === "played"));
});

test("Haotic Flare installs its deferred free-Empower permission without a resolution popup", () => {
  const { state, first } = baseMatch("HAOTIC-FLARE");
  const flare = card("av-52", "haotic-flare");
  const ability = ruleDefinitionForCard(flare).abilities.find((candidate) => candidate.kind === "spell");
  assert.ok(ability);
  const next = resolveStructuredEffect(state, createRuleObject({ controllerId: first.id, card: flare, ability, kind: "card" }));
  assert.equal(next.pendingChoice, undefined);
  assert.equal(next.nextCardEmpowerFree[first.id], true);
});

test("Empowered Spirit Speed delegates two independent free plays to the Hand HUD", () => {
  const { state, first } = baseMatch("SPIRIT-SPEED");
  const spirit = card("av-50", "spirit-speed");
  const candidates = CARDS.filter((candidate) => (
    candidate.type !== "Flip"
    && candidate.type !== "Flip Hero"
    && candidate.type !== "Character"
    && candidate.cost !== "X"
    && candidate.cost <= 5
    && candidate.catalogId !== spirit.catalogId
    && ruleDefinitionForCard(candidate).play.choices.every((choice) => !["announce", "pay"].includes(choice.timing))
  )).slice(0, 2);
  assert.equal(candidates.length, 2);
  const firstFree = { ...structuredClone(candidates[0]), id: "spirit-first-free" };
  const secondFree = { ...structuredClone(candidates[1]), id: "spirit-second-free" };
  first.hand = [firstFree, secondFree];
  first.energy = 0;
  first.energyZone = [];
  const ability = ruleDefinitionForCard(spirit).abilities.find((candidate) => candidate.kind === "spell");
  assert.ok(ability);

  let next = resolveStructuredEffect(state, createRuleObject({
    controllerId: first.id,
    card: spirit,
    ability,
    kind: "card",
    choices: { empower: "yes" },
  }));
  assert.equal(next.pendingChoice, undefined);
  assert.equal(next.pendingEffectPlay?.optional, false);
  assert.equal(next.pendingEffectPlay?.maximumCost, 5);

  next = playCard(next, first.id, firstFree.id);
  assert.equal(next.pendingChoice, undefined);
  assert.equal(next.pendingEffectPlay?.optional, true);
  assert.equal(next.players[0].hand.some((candidate) => candidate.id === firstFree.id), false);

  next = playCard(next, first.id, secondFree.id);
  assert.equal(next.pendingEffectPlay, undefined);
  assert.equal(next.players[0].hand.some((candidate) => candidate.id === secondFree.id), false);
  const playedIds = new Set(next.batch.map((object) => object.card.id));
  assert.equal(playedIds.has(firstFree.id), true);
  assert.equal(playedIds.has(secondFree.id), true);
  assert.equal(next.batch.find((object) => object.card.id === firstFree.id)?.card.playedForFreeTurn, state.turn);
  assert.equal(next.batch.find((object) => object.card.id === secondFree.id)?.card.playedForFreeTurn, state.turn);
});

test("free-play compiler preserves Mind Control source and physical destination ownership", () => {
  const mind = card("br-19", "mind-control-model");
  const actions = compileCardEffect(mind).instructions.flatMap((instruction) => instruction.effects);
  const play = actions.find((action): action is Extract<RuleAction, { kind: "play" }> => action.kind === "play");
  assert.ok(play);
  assert.equal(play.free, true);
  assert.equal(play.source, "hand");
  assert.equal(play.sourceOwner, "opponent");
  assert.equal(play.destinationOwner, "opponent");
});

test("Mind Control temporarily reveals the whole opponent hand while selecting only Actions", () => {
  const { state, first, second } = baseMatch("MIND-VIEW");
  const mind = card("br-19", "mind-control-view");
  const action = card("br-1", "opponent-action");
  const heroTemplate = CARDS.find((candidate) => candidate.type === "Hero")!;
  const hero = { ...heroTemplate, id: "opponent-hero" };
  second.hand = [action, hero];
  const ability = ruleDefinitionForCard(mind).abilities.find((candidate) => candidate.kind === "spell")!;
  const next = resolveStructuredEffect(state, createRuleObject({ controllerId: first.id, card: mind, ability, kind: "card" }));
  const viewer = next.pendingChoice?.schema.fields.find((field) => field.id === "orderedCardIds");
  const selection = next.pendingChoice?.schema.fields.find((field) => field.id === "handCardIds");
  assert.deepEqual(new Set(viewer?.options.map((option) => option.id)), new Set([action.id, hero.id]));
  assert.deepEqual(selection?.options.map((option) => option.id), [action.id]);
  assert.equal(redactForPlayer(next, second.id).pendingChoice?.schema.fields.find((field) => field.id === "orderedCardIds")?.options.length, 0);
});

test("Cubbo Gaze offers only controller Heroes with printed cost 6 or less and pays normally", () => {
  const { state, first } = baseMatch("CUBBO-GAZE");
  const cubbo = card("aa-59", "cubbo-gaze-model");
  const legalTemplate = CARDS.find((candidate) => candidate.type === "Hero" && candidate.cost !== "X" && candidate.cost <= 6)!;
  const expensiveTemplate = CARDS.find((candidate) => candidate.type === "Hero" && candidate.cost !== "X" && candidate.cost > 6)!;
  const legal = { ...legalTemplate, id: "legal-hero" };
  const expensive = { ...expensiveTemplate, id: "expensive-hero" };
  const action = card("br-1", "wrong-type-action");
  first.hand = [legal, expensive, action];
  const instruction = ruleDefinitionForCard(cubbo).abilities.flatMap((ability) => ability.instructions)
    .find((candidate) => candidate.effects.some((effect) => effect.kind === "play" && !effect.free))!;
  const schema = buildChoiceSchemaFromSpecs(state, first.id, cubbo, instruction.choices, "resolve");
  assert.deepEqual(schema.fields.find((field) => field.id === "handCardIds")?.options.map((option) => option.id), [legal.id]);
  const play = instruction.effects.find((effect): effect is Extract<RuleAction, { kind: "play" }> => effect.kind === "play")!;
  assert.equal(play.free, false);
  assert.equal(play.cardType, "Hero");
  assert.equal(play.maximumCost, 6);
});

test("Lia can select and play a Flip Hero from the top three cards", () => {
  const { state, first } = baseMatch("LIA-FLIP-HERO");
  const lia = card("aa-71", "lia-active");
  const flipHero = card("av-73", "lia-flip-hero");
  const fillerA = card("bb-1", "lia-filler-a");
  const fillerB = card("bb-2", "lia-filler-b");
  first.deckCards = [flipHero, fillerA, fillerB, ...first.deckCards];
  first.deck = first.deckCards.length;

  const ability = ruleDefinitionForCard(lia).abilities.find((candidate) => candidate.kind === "triggered");
  assert.ok(ability);
  let next = resolveStructuredEffect(state, createRuleObject({ controllerId: first.id, card: lia, ability, kind: "trigger" }));
  const selection = next.pendingChoice?.schema.fields.find((field) => field.id === "deckCardId");
  assert.ok(selection?.options.some((option) => option.id === flipHero.id), "Flip Hero must satisfy Lia's printed Hero-card selection.");

  next = submitCardChoice(next, first.id, {
    orderedCardIds: [flipHero.id, fillerA.id, fillerB.id],
    deckCardId: flipHero.id,
    confirmed: true,
  });
  assert.equal(next.players[0].deckCards.some((candidate) => candidate.id === flipHero.id), false);
  assert.ok(next.batch.some((object) => object.card.id === flipHero.id), "Lia must create a normal free card play for the selected Flip Hero.");
});

test("Wynton, Prank Master gives +1000 B to both Ventus and Aquos Bakugan only", () => {
  const { state, first } = baseMatch("WYNTON-PRANK-MASTER");
  const [aquos, ventus, other] = first.bakugan;
  assert.ok(aquos && ventus && other);
  aquos.faction = "Aquos";
  aquos.character.faction = "Aquos";
  aquos.character.factions = ["Aquos"];
  ventus.faction = "Ventus";
  ventus.character.faction = "Ventus";
  ventus.character.factions = ["Ventus"];
  other.faction = "Pyrus";
  other.character.faction = "Pyrus";
  other.character.factions = ["Pyrus"];

  first.heroes = [];
  const before = first.bakugan.map((bakugan) => evaluateBakuganCharacteristics(state, bakugan, first).power);
  first.heroes = [card("ff-96", "wynton-prank-master-active")];
  const after = first.bakugan.map((bakugan) => evaluateBakuganCharacteristics(state, bakugan, first).power);

  assert.equal(after[0] - before[0], 1000);
  assert.equal(after[1] - before[1], 1000);
  assert.equal(after[2] - before[2], 0);
  const power = ruleDefinitionForCard(first.heroes[0]).abilities
    .flatMap((ability) => ability.instructions)
    .flatMap((instruction) => instruction.effects)
    .find((effect) => effect.kind === "modify-stat" && effect.stat === "power");
  assert.ok(power?.kind === "modify-stat");
  assert.equal(power.scope, "all-friendly");
  assert.equal(power.duration, "while-source-active");
});

test("Trick Trap's shared free-play selector retains Hero type and printed-cost ceiling", () => {
  const trick = card("br-70", "trick-trap-model");
  const actions = compileCardEffect(trick).instructions.flatMap((instruction) => instruction.effects);
  const play = actions.find((action): action is Extract<RuleAction, { kind: "play" }> => action.kind === "play");
  assert.ok(play);
  assert.equal(play.cardType, "Hero");
  assert.equal(play.maximumCost, 3);
});


test("faction-qualified free plays retain faction and cost restrictions", () => {
  for (const [id, expectedMaximum] of [["bb-222", 4], ["bb-226", undefined]] as const) {
    const source = card(id, `${id}-free-model`);
    const play = compileCardEffect(source).instructions
      .flatMap((instruction) => instruction.effects)
      .find((action): action is Extract<RuleAction, { kind: "play" }> => action.kind === "play");
    assert.ok(play, `${id} should compile a free play`);
    assert.deepEqual(play.factions, ["Aquos"]);
    assert.equal(play.maximumCost, expectedMaximum);
    const choice = ruleDefinitionForCard(source).abilities
      .flatMap((ability) => ability.instructions)
      .flatMap((instruction) => instruction.choices)
      .find((candidate) => candidate.id === "handCardIds");
    assert.deepEqual(choice?.factions, ["Aquos"]);
    assert.equal(choice?.maximumCost, expectedMaximum);
    assert.equal(choice?.playForFree, true);
  }
});

test("named Underdog free plays compile to an exact-card shared play request", () => {
  for (const id of ["aa-91", "aa-167", "aa-171", "aa-178", "aa-197", "aa-201"] as const) {
    const source = card(id, `${id}-named-free`);
    const play = compileCardEffect(source).instructions
      .flatMap((instruction) => instruction.effects)
      .find((action): action is Extract<RuleAction, { kind: "play" }> => action.kind === "play");
    assert.ok(play?.cardName, `${id} should retain the named card identity`);
    const choice = ruleDefinitionForCard(source).abilities
      .flatMap((ability) => ability.instructions)
      .flatMap((instruction) => instruction.choices)
      .find((candidate) => candidate.id === "handCardIds");
    assert.equal(choice?.cardName, play.cardName);
    assert.equal(choice?.playForFree, true);
  }
});

test("Darkus Titan Hydranoid carries the opponent-owned chosen Action into the shared play request", () => {
  const source = card("aa-118", "hydranoid-chosen-card");
  const definition = ruleDefinitionForCard(source);
  const instructions = definition.abilities.flatMap((ability) => ability.instructions);
  const selection = instructions.flatMap((instruction) => instruction.choices).find((choice) => choice.id === "handCardIds");
  assert.equal(selection?.owner, "opponent");
  assert.equal(selection?.cardType, "Action");
  const play = instructions.flatMap((instruction) => instruction.effects)
    .find((action): action is Extract<RuleAction, { kind: "play" }> => action.kind === "play");
  assert.ok(play);
  assert.equal(play.sourceOwner, "opponent");
  assert.equal(play.free, true);
});

test("Pyrobliterator only gives its printed +700 B-Power", () => {
  const pyro = card("av-51","pyro");
  assert.equal(pyro.effect, "+700 [B]");
  const effects = compileCardEffect(pyro).instructions.flatMap(instruction => instruction.effects);
  assert.equal(effects.length,1);
  assert.ok(effects[0].kind === "modify-stat" && effects[0].stat === "power" && effects[0].amount === 700);
});

test("the turn-long free Gear permission affects only its controller's Gear this turn", () => {
  const {state,first,second} = baseMatch();
  const source = card("ff-24","permission");
  const gear = card("av-87","gear");
  const ability = ruleDefinitionForCard(source).abilities.find(item=>item.kind==="spell")!;
  const next = resolveStructuredEffect(state,createRuleObject({controllerId:first.id,card:source,ability}));
  assert.equal(next.pendingChoice,undefined);
  assert.equal(cardCostBreakdown(next,first.id,gear).freeBase,true);
  assert.equal(cardCostBreakdown(next,second.id,gear).freeBase,false);
  assert.equal(cardCostBreakdown(next,first.id,source).freeBase,false);
  next.turn++;
  assert.equal(cardCostBreakdown(next,first.id,gear).freeBase,false);
});

test("the open trigger plays Gear only on its source Bakugan", () => {
  const {state,first} = baseMatch();
  const source = card("av-139","source");
  const gear = card("av-87","gear");
  first.hand = [gear];
  const recipient = first.bakugan[1];
  recipient.open = true;
  recipient.evoStack = [source];
  const ability = ruleDefinitionForCard(source).abilities.find(item=>item.kind==="triggered")!;
  const next = resolveStructuredEffect(state,createRuleObject({
    controllerId:first.id,card:source,ability,choices:{sourceBakuganId:recipient.id,confirmed:true},
  }));
  assert.equal(next.pendingEffectPlay?.requiredBakuganId,recipient.id);
  const played = playCard(next,first.id,gear.id,{targetBakuganId:first.bakugan[0].id});
  assert.equal(played.batch.find(item=>item.card.id===gear.id)?.choices.targetBakuganId,recipient.id);
});
