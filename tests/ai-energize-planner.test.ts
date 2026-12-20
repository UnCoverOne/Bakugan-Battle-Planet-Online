import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, CORES } from "../lib/data";
import {
  createMatch,
  energizeCard,
  type Bakugan,
  type Faction,
  type GameCard,
  type PlayerState,
} from "../lib/game";
import {
  advanceOpponentAi,
  estimateFutureRerollValue,
  evoSelectionAccessibilityFactor,
  planOpponentEnergize,
} from "../lib/opponentAiBase";
import { decideOpponentAiWorkerRequest } from "../lib/opponentAiWorkerProtocol";
import { recoverOpponentAiCommand } from "../lib/opponentAiCanAct";

let serial = 0;

function printedCard(number: number, id?: string): GameCard {
  const source = CARDS.find((card) => card.number === number);
  assert.ok(source, `Missing printed card ${number}`);
  serial += 1;
  return { ...source, id: id ?? `ai-plan-${number}-${serial}` };
}

function catalogCard(catalogId: string, id?: string): GameCard {
  const source = CARDS.find((card) => card.catalogId === catalogId);
  assert.ok(source, `Missing catalogue card ${catalogId}`);
  serial += 1;
  return { ...source, id: id ?? `ai-plan-${catalogId}-${serial}` };
}

function bakugan(id: string, faction: Faction): Bakugan {
  const character = CARDS.find((card) => (
    card.type === "Character" && card.faction === faction
  ));
  assert.ok(character);
  return {
    id,
    name: id,
    faction,
    bPower: character.bPower ?? 500,
    damage: character.damage ?? 5,
    rollAccuracy: 90,
    doubleCoreChance: 5,
    art: "",
    character: { ...character, id: `${id}-character` },
    open: false,
    heldCoreCells: [],
    evoStack: [],
  };
}

function player(
  id: string,
  hand: GameCard[],
  deckCards: GameCard[] = [],
): PlayerState {
  return {
    id,
    name: id,
    bakugan: [bakugan(`${id}-bakugan`, id === "ai" ? "Aquos" : "Pyrus")],
    cores: [],
    deck: deckCards.length,
    deckCards,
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
  owner.energyZone = Array.from({ length: amount }, (_, index) => (
    printedCard(10, `${owner.id}-energy-${index}`)
  ));
}

function energizeMatch(ai: PlayerState, human = player("human", [])) {
  const match = createMatch("AIENERGIZE", "bo1", [ai, human]);
  match.turn = 3;
  match.phase = "energize";
  match.priority = ai.id;
  match.startingPlayer = ai.id;
  match.initialStartingPlayer = ai.id;
  match.stepLabel = "Energize Step";
  return match;
}

test("a stranded Flip has zero hand value but does not force Energize", () => {
  const flip = printedCard(144, "dead-flip");
  const early = printedCard(17, "early-action");
  const ai = player("ai", [flip, early]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, false);
  assert.equal(plan.reason, "no-energy-goal");
});

test("a Flip is naturally the least costly card when a reachable hand goal exists", () => {
  const flip = printedCard(144, "goal-flip");
  const early = printedCard(17, "goal-early");
  const goal = printedCard(35, "four-cost-goal");
  const ai = player("ai", [flip, early, goal]);
  addEnergy(ai, 2);
  const match = energizeMatch(ai);
  const plan = planOpponentEnergize(match, ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, flip.id);
  assert.equal(plan.goalSource, "hand-card");

  const next = advanceOpponentAi(match, ai.id);
  assert.ok(next);
  const nextAi = next.players.find((candidate) => candidate.id === ai.id)!;
  assert.ok(nextAi.energyZone.some((card) => card.id === flip.id));
  assert.equal(nextAi.hand.some((card) => card.id === flip.id), false);
});

test("the AI protects its sole affordable card and skips without expendable fodder", () => {
  const early = printedCard(17, "sole-playable");
  const goal = printedCard(35, "sole-goal");
  const ai = player("ai", [early, goal]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, false);
  assert.equal(plan.reason, "no-expendable-card");
  assert.equal(plan.goalSource, "hand-card");
});

test("the AI recognizes a reachable two-card sequence as Energy demand", () => {
  const first = printedCard(2, "combo-first");
  const second = printedCard(22, "combo-second");
  const flip = printedCard(144, "combo-flip");
  const ai = player("ai", [first, second, flip]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, flip.id);
  assert.equal(plan.goalSource, "hand-combo");
  assert.deepEqual(new Set(plan.goalCardIds), new Set([first.id, second.id]));
});

test("replaceable late-game cards are energized before early playable cards", () => {
  const earlyA = printedCard(17, "early-a");
  const earlyB = printedCard(26, "early-b");
  const late = printedCard(97, "late-fodder");
  const goal = printedCard(35, "late-goal");
  const deckCopies = [
    printedCard(97, "late-copy-1"),
    printedCard(97, "late-copy-2"),
  ];
  const ai = player("ai", [earlyA, earlyB, late, goal], deckCopies);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, late.id);
  assert.equal(plan.goalSource, "hand-card");
});

test("remaining deck composition creates lower-weight probabilistic Energy demand", () => {
  const flip = printedCard(144, "deck-flip");
  const early = printedCard(17, "deck-early");
  const filler = Array.from({ length: 7 }, (_, index) => (
    printedCard(26, `deck-filler-${index}`)
  ));
  const futureCopies = [
    printedCard(35, "deck-goal-1"),
    printedCard(35, "deck-goal-2"),
    printedCard(35, "deck-goal-3"),
  ];
  const ai = player("ai", [flip, early], [...filler, ...futureCopies]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, flip.id);
  assert.equal(plan.goalSource, "deck");
  assert.equal(plan.reason, "probable-deck-card");
});

test("a remote low-probability deck card is not enough to justify Energize", () => {
  const flip = printedCard(144, "remote-flip");
  const early = printedCard(17, "remote-early");
  const remote = printedCard(131, "remote-goal");
  const filler = Array.from({ length: 29 }, (_, index) => (
    printedCard(26, `remote-filler-${index}`)
  ));
  const ai = player("ai", [flip, early], [remote, ...filler]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, false);
  assert.equal(plan.reason, "no-energy-goal");
});

test("hand-limit discard treats a drawn Flip as zero retention value", () => {
  const flip = printedCard(144, "discard-flip");
  const playable = Array.from({ length: 7 }, (_, index) => (
    printedCard(17, `discard-playable-${index}`)
  ));
  const ai = player("ai", [flip, ...playable]);
  const match = energizeMatch(ai);
  match.phase = "handLimit";
  match.priority = ai.id;
  const next = advanceOpponentAi(match, ai.id);
  assert.ok(next);
  const nextAi = next.players.find((candidate) => candidate.id === ai.id)!;
  assert.ok(nextAi.discard.some((card) => card.id === flip.id));
  assert.equal(nextAi.hand.some((card) => card.id === flip.id), false);
});


test("zero-likelihood Flips are energized before Shun Kazami at zero Energy", () => {
  const rockRiser = catalogCard("br-74", "zero-energy-rock-riser");
  const confuse = catalogCard("br-67", "zero-energy-confuse");
  const shun = catalogCard("br-77", "zero-energy-shun");
  const goal = catalogCard("bb-17", "zero-energy-goal");
  const ai = player("ai", [rockRiser, confuse, shun, goal]);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.ok([rockRiser.id, confuse.id].includes(plan.cardId ?? ""));
  assert.notEqual(plan.cardId, shun.id);
});

test("future Reroll value is bounded and increases with repeatable on-open Heroes", () => {
  const darkWaters = catalogCard("br-5", "reroll-dark-waters");
  const ai = player("ai", [darkWaters]);
  const match = energizeMatch(ai);
  match.placements = [
    { playerId: ai.id, core: { ...CORES[22], id: "reroll-core-1" }, cell: "h3-3", order: 1 },
    { playerId: ai.id, core: { ...CORES[37], id: "reroll-core-2" }, cell: "h4-3", order: 2 },
    { playerId: "human", core: { ...CORES[26], id: "reroll-core-3" }, cell: "h2-3", order: 3 },
    { playerId: "human", core: { ...CORES[42], id: "reroll-core-4" }, cell: "h3-4", order: 4 },
  ];
  const base = estimateFutureRerollValue(match, ai.id, darkWaters);
  assert.ok(base > 0, `Expected positive future Reroll value, got ${base}`);
  assert.ok(base <= 6, `Expected bounded future Reroll value, got ${base}`);

  match.players.find((candidate) => candidate.id === ai.id)!.heroes = [
    catalogCard("br-77", "reroll-shun"),
  ];
  const withShun = estimateFutureRerollValue(match, ai.id, darkWaters);
  assert.ok(withShun > base, `Expected Shun to increase ${base}, got ${withShun}`);
  assert.ok(withShun <= 6, `Expected bounded Shun Reroll value, got ${withShun}`);
});


test("Energize protects a nested Flow combat response when expendable fodder exists", () => {
  const tides = catalogCard("bb-24", "energize-protected-tides");
  const flip = printedCard(144, "energize-tides-fodder");
  const goal = printedCard(35, "energize-tides-goal");
  const ai = player("ai", [tides, flip, goal]);
  addEnergy(ai, 2);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, flip.id);
  assert.notEqual(plan.cardId, tides.id);
});

test("Fierce Charge is energized before the reactive Action Blinding Ink", () => {
  const fierceCharge = catalogCard("aa-54", "stranded-fierce-charge");
  const blindingInk = catalogCard("br-3", "retained-blinding-ink");
  assert.equal(fierceCharge.displayName || fierceCharge.name, "Fierce Charge");
  assert.equal(blindingInk.displayName || blindingInk.name, "Blinding Ink");
  const ai = player("ai", [blindingInk, fierceCharge]);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);

  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.cardId, fierceCharge.id);
  const flipDiagnostic = plan.candidates?.find((candidate) => (
    candidate.cardId === fierceCharge.id
  ));
  const negateDiagnostic = plan.candidates?.find((candidate) => (
    candidate.cardId === blindingInk.id
  ));
  assert.equal(flipDiagnostic?.tier, 0);
  assert.equal(negateDiagnostic?.tier, 3);
  assert.ok(
    (negateDiagnostic?.opportunityCost ?? 0) > (flipDiagnostic?.opportunityCost ?? 0),
  );
});

test("zero-Energy first-round planning develops toward multiple low-cost Actions", () => {
  const blindingInk = catalogCard("br-3", "development-blinding-ink");
  const lowCostOne = catalogCard("bb-17", "development-action-one");
  const lowCostTwo = catalogCard("bb-26", "development-action-two");
  const ai = player("ai", [blindingInk, lowCostOne, lowCostTwo]);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);

  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.goalSource, "development");
  assert.equal(plan.reason, "early-energy-development");
  assert.ok(plan.cardId);
  assert.ok(ai.hand.some((card) => card.id === plan.cardId));
  assert.ok((plan.goalScore ?? 0) > 0);
  assert.ok((plan.protectedCardIds?.length ?? 0) > 0);
});


test("serialized Training Worker planning develops Energy instead of returning an empty Energize", () => {
  const titan = catalogCard("bb-257", "worker-titan-nillious");
  const tides = catalogCard("bb-24", "worker-tides");
  const blindingInk = catalogCard("br-3", "worker-blinding-ink");
  const deepDive = catalogCard("br-6", "worker-deep-dive");
  const ai = player("training-bot", [titan, tides, blindingInk, deepDive]);
  const match = energizeMatch(ai);
  match.turn = 1;
  const serialized = JSON.parse(JSON.stringify(match)) as typeof match;
  const response = decideOpponentAiWorkerRequest({
    type: "decide",
    requestId: 824282,
    match: serialized,
    playerId: ai.id,
  });

  assert.equal(response.error, undefined);
  assert.equal(response.command?.type, "ENERGIZE");
  if (response.command?.type === "ENERGIZE") {
    const { cardId } = response.command;
    assert.ok(cardId);
    assert.ok(ai.hand.some((card) => card.id === cardId));
  }
});

test("serialized Training Worker develops Energy over successive turns", () => {
  const cards = [
    catalogCard("bb-257", "worker-growth-titan-a"),
    catalogCard("bb-257", "worker-growth-titan-b"),
    catalogCard("bb-210", "worker-growth-mac"),
    catalogCard("bb-104", "worker-growth-might"),
    catalogCard("bb-24", "worker-growth-tides"),
    catalogCard("br-3", "worker-growth-blinding-ink"),
    catalogCard("br-6", "worker-growth-deep-dive"),
  ];
  const ai = player("training-bot", cards);
  let match = energizeMatch(ai);

  let developedTurns = 0;
  for (let turn = 1; turn <= 3; turn += 1) {
    match.turn = turn;
    match.phase = "energize";
    match.priority = ai.id;
    const bot = match.players.find((candidate) => candidate.id === ai.id)!;
    bot.energizedThisTurn = false;
    const serialized = JSON.parse(JSON.stringify(match)) as typeof match;
    const response = decideOpponentAiWorkerRequest({
      type: "decide",
      requestId: 824282 + turn,
      match: serialized,
      playerId: ai.id,
    });
    assert.equal(response.error, undefined);
    assert.equal(response.command?.type, "ENERGIZE");
    if (response.command?.type !== "ENERGIZE" || !response.command.cardId) continue;
    match = energizeCard(match, ai.id, response.command.cardId);
    developedTurns += 1;
  }

  assert.ok(developedTurns >= 2);
  assert.ok(
    match.players.find((candidate) => candidate.id === ai.id)!.energyZone.length >= 2,
  );
});

test("unaffordable Evos contribute no phantom Bakugan-selection value", () => {
  const titan = catalogCard("bb-257", "selection-titan-nillious");
  const ai = player("ai", [titan]);
  const match = energizeMatch(ai);

  assert.equal(evoSelectionAccessibilityFactor(match, ai.id, titan), 0);
  addEnergy(match.players.find((candidate) => candidate.id === ai.id)!, 4);
  assert.equal(evoSelectionAccessibilityFactor(match, ai.id, titan), 1);
});

test("one Energy with several two- and three-cost Actions develops instead of plateauing", () => {
  const actions = CARDS
    .filter((card) => card.type === "Action" && (card.cost === 2 || card.cost === 3))
    .slice(0, 4)
    .map((card, index) => ({ ...card, id: `one-energy-action-${index}` }));
  assert.equal(actions.length, 4);
  const ai = player("ai", actions);
  addEnergy(ai, 1);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);

  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.goalSource, "development");
  assert.equal(plan.currentCapacity, 1);
  assert.ok((plan.targetCapacity ?? 0) >= 2);
  assert.ok((plan.developmentBenefit ?? 0) > (plan.skipValue ?? 0));
  assert.ok(plan.cardId && actions.some((card) => card.id === plan.cardId));
});

test("low-Energy development weighs future capacity against sacrificed-card value", () => {
  const actions = CARDS
    .filter((card) => card.type === "Action" && (card.cost === 2 || card.cost === 3))
    .slice(4, 8)
    .map((card, index) => ({ ...card, id: `progression-action-${index}` }));
  assert.equal(actions.length, 4);
  const ai = player("ai", actions);
  addEnergy(ai, 1);
  let match = energizeMatch(ai);
  const first = advanceOpponentAi(match, ai.id);
  assert.ok(first);
  const developed = first.players.find((candidate) => candidate.id === ai.id)!;
  assert.equal(developed.energyZone.length, 2);

  developed.energizedThisTurn = false;
  developed.energy = 0;
  match = { ...first, turn: first.turn + 1, phase: "energize", priority: ai.id };
  const second = planOpponentEnergize(match, ai.id);
  const hasThreeCostDemand = developed.hand.some((card) => card.cost === 3);
  if (hasThreeCostDemand && developed.hand.length >= 3) {
    assert.equal(second.goalSource, "development");
    const bestCandidate = second.candidates
      ?.filter((candidate) => !candidate.protected)
      .sort((left, right) => left.opportunityCost - right.opportunityCost)[0];
    assert.ok(bestCandidate);
    const worthwhile = bestCandidate.opportunityCost <= (second.developmentBenefit ?? 0) + 1;
    assert.equal(second.shouldEnergize, worthwhile);
    if (!worthwhile) assert.equal(second.reason, "no-expendable-card");
  }
});

test("context-dependent two- or three-cost Actions still create Energy demand", () => {
  const contextual = CARDS.find((card) => (
    card.type === "Action"
    && (card.cost === 2 || card.cost === 3)
    && /\b(?:Victor|Domination|Fury|Turbo|Flow|if)\b/i.test(card.effect)
  ));
  const ordinary = CARDS.filter((card) => (
    card.type === "Action" && (card.cost === 2 || card.cost === 3)
  )).slice(8, 11);
  assert.ok(contextual);
  assert.equal(ordinary.length, 3);
  const ai = player("ai", [
    { ...contextual, id: "contextual-development" },
    ...ordinary.map((card, index) => ({ ...card, id: `contextual-filler-${index}` })),
  ]);
  addEnergy(ai, 1);
  const plan = planOpponentEnergize(energizeMatch(ai), ai.id);
  assert.equal(plan.shouldEnergize, true);
  assert.equal(plan.goalSource, "development");
});


test("match 9BMX22: Energy destruction triggers recovery on turns 7, 8 and 9", () => {
  // Card IDs and hand composition are taken from the archived match's
  // Energize checkpoints (versions 255, 315 and 359). No deck order is used.
  const scenarios = [
    {
      turn: 7, energy: 2,
      cards: ["aa-47", "ff-78", "ff-9"],
    },
    {
      turn: 8, energy: 2,
      cards: ["aa-47", "ff-78", "ff-45", "bb-120"],
    },
    {
      turn: 9, energy: 1,
      cards: ["ff-78", "ff-45", "bb-120", "av-155", "aa-9"],
    },
  ] as const;
  for (const scenario of scenarios) {
    const hand = scenario.cards.map((catalogId, index) => (
      catalogCard(catalogId, `match-9bmx22-t${scenario.turn}-${index}`)
    ));
    const flip = hand.find((card) => card.catalogId === "ff-78");
    assert.ok(flip);
    const ai = player("training-bot", hand);
    addEnergy(ai, scenario.energy);
    const match = energizeMatch(ai);
    match.turn = scenario.turn;
    const plan = planOpponentEnergize(match, ai.id);
    assert.equal(plan.shouldEnergize, true, `turn ${scenario.turn}: ${JSON.stringify(plan)}`);
    assert.equal(plan.goalSource, "recovery");
    assert.equal(plan.reason, "energy-recovery");
    assert.equal(plan.cardId, flip.id);
    assert.ok((plan.targetCapacity ?? 0) > scenario.energy);

    const serialized = JSON.parse(JSON.stringify(match)) as typeof match;
    const response = decideOpponentAiWorkerRequest({
      type: "decide",
      requestId: 900000 + scenario.turn,
      match: serialized,
      playerId: ai.id,
    });
    assert.equal(response.error, undefined);
    assert.deepEqual(response.command, { type: "ENERGIZE", cardId: flip.id });
    assert.equal(response.plannerMetrics?.energizePlan?.reason, "energy-recovery");
    assert.equal(response.plannerMetrics?.energizePlan?.cardId, flip.id);
    assert.ok((response.plannerMetrics?.energizePlan?.candidates?.length ?? 0) > 0);
  }
});

test("development can grow past three Energy toward realistic expensive Actions", () => {
  for (const capacity of [3, 4]) {
    const flip = catalogCard("ff-78", `high-capacity-flip-${capacity}`);
    const expensive = catalogCard("ff-45", `high-capacity-action-${capacity}`);
    const ai = player("ai", [flip, expensive]);
    addEnergy(ai, capacity);
    const match = energizeMatch(ai);
    match.turn = 5 + capacity;
    const plan = planOpponentEnergize(match, ai.id);
    assert.equal(plan.shouldEnergize, true, `capacity ${capacity}: ${JSON.stringify(plan)}`);
    assert.equal(plan.cardId, flip.id);
    assert.ok((plan.targetCapacity ?? 0) >= 5);
  }
});

test("Energy recovery is conditional, not a rule to spend every stranded Flip", () => {
  const cases = [
    { cost: "bb-120", capacity: 3, turn: 9 }, // Only affordable Action
    { cost: "ff-45", capacity: 5, turn: 9 }, // Expensive Action already affordable
  ];
  for (const scenario of cases) {
    const flip = catalogCard("ff-78", `unneeded-flip-${scenario.capacity}`);
    const action = catalogCard(scenario.cost, `unneeded-action-${scenario.capacity}`);
    const ai = player("ai", [flip, action]);
    addEnergy(ai, scenario.capacity);
    const match = energizeMatch(ai);
    match.turn = scenario.turn;
    const plan = planOpponentEnergize(match, ai.id);
    assert.equal(plan.shouldEnergize, false, JSON.stringify(plan));
    assert.equal(plan.reason, "no-energy-goal");
  }
});

test("recovering Energy never sacrifices the only useful hand card without fodder", () => {
  const playable = catalogCard("bb-120", "recovery-only-playable");
  const expensive = catalogCard("ff-45", "recovery-protected");
  const ai = player("ai", [playable, expensive]);
  addEnergy(ai, 1);
  const match = energizeMatch(ai);
  match.turn = 9;
  const plan = planOpponentEnergize(match, ai.id);
  assert.equal(plan.shouldEnergize, false, JSON.stringify(plan));
  assert.equal(plan.reason, "no-expendable-card");
});

test("recovery regains capacity over successive turns rather than stopping at three", () => {
  const flips = Array.from({ length: 4 }, (_, index) => (
    catalogCard("ff-78", `rebuild-flip-${index}`)
  ));
  const expensive = catalogCard("ff-45", "rebuild-five-cost");
  const ai = player("training-bot", [...flips, expensive]);
  addEnergy(ai, 1);
  let match = energizeMatch(ai);
  for (let turn = 6; turn <= 9; turn += 1) {
    match.turn = turn;
    match.phase = "energize";
    match.priority = ai.id;
    match.players.find((player) => player.id === ai.id)!.energizedThisTurn = false;
    const plan = planOpponentEnergize(match, ai.id);
    assert.equal(plan.shouldEnergize, true, `turn ${turn}: ${JSON.stringify(plan)}`);
    assert.ok(flips.some((flip) => flip.id === plan.cardId));
    match = energizeCard(match, ai.id, plan.cardId);
  }
  assert.equal(match.players.find((player) => player.id === ai.id)!.energyZone.length, 5);
  const after = match.players.find((player) => player.id === ai.id)!;
  after.energizedThisTurn = false;
  const next = planOpponentEnergize({
    ...match, turn: 10, phase: "energize", priority: ai.id,
  }, ai.id);
  assert.equal(next.shouldEnergize, false);
});


test("worker-failure Energize fallback agrees on Flip recovery and safe skipping", () => {
  const flip = catalogCard("ff-78", "fallback-recovery-flip");
  const expensive = catalogCard("ff-45", "fallback-recovery-expensive");
  const cheap = catalogCard("bb-120", "fallback-recovery-cheap");
  const ai = player("training-bot", [flip, expensive, cheap]);
  addEnergy(ai, 1);
  const match = energizeMatch(ai);
  match.turn = 9;
  assert.deepEqual(recoverOpponentAiCommand(match, ai.id), {
    type: "ENERGIZE", cardId: flip.id,
  });

  // Cheap playable cards and a stranded Flip alone do not justify adding
  // capacity once there are no reachable high-cost hand/deck goals.
  ai.hand = [flip, cheap];
  addEnergy(ai, 3);
  assert.deepEqual(recoverOpponentAiCommand(match, ai.id), {
    type: "ENERGIZE", cardId: undefined,
  });

  // During an established match, a failure must not throw away the only
  // affordable response solely because a distant card exists in hand.
  ai.hand = [expensive, cheap];
  addEnergy(ai, 1);
  assert.deepEqual(recoverOpponentAiCommand(match, ai.id), {
    type: "ENERGIZE", cardId: undefined,
  });
});
