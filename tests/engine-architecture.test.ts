import assert from "node:assert/strict";
import test from "node:test";
import { CARDS } from "../lib/data";
import { assertValidPhaseTransition } from "../lib/engine/phase-machine";
import type { Bakugan, Core, GameCard, PlayerState } from "../lib/game";
import { applyLobbyConfig } from "../lib/lobby-config";
import {
  ENGINE_METADATA_KEY,
  EngineCommandError,
  canonicalJson,
  findCommandReceipt,
  initializeMatch,
  projectEventsForPlayer,
  projectMatchForPlayer,
  reduceMatch,
  structuredPhaseFor,
  type CommandEnvelope,
  type EngineBackedMatchState,
} from "../lib/engine";

function card(id: string, type: GameCard["type"] = "Action"): GameCard {
  return {
    id,
    catalogId: `catalog-${id}`,
    number: 1,
    name: id,
    displayName: id,
    faction: "Aquos",
    factions: ["Aquos"],
    type,
    cost: 0,
    rarity: "Common",
    effect: "",
    mechanics: [],
    bPower: type === "Character" ? 500 : null,
    damage: type === "Character" ? 5 : null,
    coreTypes: type === "Character" ? ["Fist", "Fist"] : [],
    evolvesFrom: null,
    art: "",
  };
}

function player(id: string): PlayerState {
  const bakugan: Bakugan[] = Array.from({ length: 3 }, (_, index) => ({
    id: `${id}-bakugan-${index}`,
    name: `Bakugan ${index}`,
    faction: "Aquos",
    bPower: 500,
    damage: 5,
    rollAccuracy: 90,
    doubleCoreChance: 5,
    art: "",
    character: card(`${id}-character-${index}`, "Character"),
    open: false,
    heldCoreCells: [],
    evoStack: [],
  }));
  const cores: Core[] = Array.from({ length: 6 }, (_, index) => ({
    id: `${id}-core-${index}`,
    catalogId: `core-${index}`,
    number: index,
    name: `Core ${index}`,
    type: "Fist",
    bonus: 100,
    damageBonus: 0,
    art: "",
  }));
  return {
    id,
    name: id.toUpperCase(),
    bakugan,
    cores,
    deck: 35,
    deckCards: Array.from({ length: 35 }, (_, index) => card(`${id}-deck-${index}`)),
    hand: Array.from({ length: 5 }, (_, index) => card(`${id}-hand-${index}`)),
    discard: [],
    energyZone: [],
    heroes: [],
    energy: 0,
    ready: false,
    connected: true,
    lastSeen: 0,
    energizedThisTurn: false,
    cardsPlayedThisTurn: 0,
  };
}

function envelope(
  state: EngineBackedMatchState,
  values: Partial<CommandEnvelope> & Pick<CommandEnvelope, "commandId" | "actorId" | "command">,
): CommandEnvelope {
  return {
    commandId: values.commandId,
    gameId: values.gameId ?? state.id,
    actorId: values.actorId,
    expectedVersion: values.expectedVersion ?? state.version,
    issuedAt: values.issuedAt ?? 1_800_000_000_000,
    randomSeed: values.randomSeed ?? "test-seed",
    requestHash: values.requestHash ?? canonicalJson(values.command),
    command: values.command,
  };
}

function initialState() {
  const result = initializeMatch("ABCDEF", "bo1", [player("p1"), player("p2")], {
    commandId: "create-test-match",
    actorId: "p1",
    issuedAt: 1_800_000_000_000,
    randomSeed: "create-seed",
    requestHash: "create-request",
  });
  // Synthetic catalogue IDs are valid for reducer determinism tests, but
  // intentionally do not belong to any restricted printed-card meta.
  return applyLobbyConfig(result.state, { mode: "casual", rulesFormat: "standard", meta: "unlimited" });
}

test("canonicalJson is stable across object key order", () => {
  assert.equal(canonicalJson({ b: 2, a: { d: 4, c: 3 } }), canonicalJson({ a: { c: 3, d: 4 }, b: 2 }));
});

test("the deterministic reducer produces identical state and events", () => {
  const firstInitial = initialState();
  const secondInitial = initialState();

  const readyOne = envelope(firstInitial, {
    commandId: "ready-player-one",
    actorId: "p1",
    command: { type: "SET_READY" },
    randomSeed: "ready-one",
  });
  const firstAfterOne = reduceMatch(firstInitial, readyOne).state;
  const secondAfterOne = reduceMatch(secondInitial, readyOne).state;

  const readyTwo = envelope(firstAfterOne, {
    commandId: "ready-player-two",
    actorId: "p2",
    command: { type: "SET_READY" },
    randomSeed: "ready-two",
    issuedAt: 1_800_000_001_000,
  });
  const firstBothReady = reduceMatch(firstAfterOne, readyTwo);
  const secondBothReady = reduceMatch(secondAfterOne, readyTwo);

  assert.deepEqual(firstBothReady.state, secondBothReady.state);
  assert.deepEqual(firstBothReady.events, secondBothReady.events);
  assert.equal(firstBothReady.state.phase, "lobby");
  assert.equal(firstBothReady.state.players.every((candidate) => candidate.ready), true);
  assert.equal(firstBothReady.state[ENGINE_METADATA_KEY]?.phase.area, "lobby");

  const start = envelope(firstBothReady.state, {
    commandId: "owner-start-match",
    actorId: "p1",
    command: { type: "SET_READY" },
    randomSeed: "starting-player-seed",
    issuedAt: 1_800_000_002_000,
  });
  const first = reduceMatch(firstBothReady.state, start);
  const second = reduceMatch(secondBothReady.state, start);

  assert.deepEqual(first.state, second.state);
  assert.deepEqual(first.events, second.events);
  assert.equal(first.state.phase, "startingPlayer");
  assert.equal(first.state[ENGINE_METADATA_KEY]?.phase.area, "setup");
});

test("replaying the same command ID is idempotent", () => {
  const state = initialState();
  const command = envelope(state, {
    commandId: "chat-idempotency-test",
    actorId: "p1",
    command: { type: "CHAT", message: "Hello brawlers" },
  });
  const first = reduceMatch(state, command);
  const second = reduceMatch(first.state, command);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.changed, false);
  assert.equal(second.state.version, first.state.version);
  assert.equal(findCommandReceipt(second.state, command.commandId)?.resultVersion, first.state.version);
});

test("a command ID cannot be reused for a different request", () => {
  const state = initialState();
  const first = reduceMatch(state, envelope(state, {
    commandId: "shared-command-id",
    actorId: "p1",
    command: { type: "CHAT", message: "First" },
    requestHash: "first-hash",
  }));
  assert.throws(() => reduceMatch(first.state, envelope(first.state, {
    commandId: "shared-command-id",
    actorId: "p1",
    command: { type: "CHAT", message: "Second" },
    requestHash: "second-hash",
  })), (error: unknown) => error instanceof EngineCommandError && error.code === "COMMAND_ID_REUSED");
});

test("phase-specific commands are rejected by the state machine", () => {
  const state = initialState();
  assert.throws(() => reduceMatch(state, envelope(state, {
    commandId: "invalid-placement",
    actorId: "p1",
    command: { type: "PLACE_CORE", coreId: "p1-core-0", cell: "h3-3" },
  })), (error: unknown) => error instanceof EngineCommandError && error.code === "COMMAND_NOT_ALLOWED_IN_PHASE");
});

test("private engine metadata and server events are not projected to clients", () => {
  const created = initializeMatch("ABCDEF", "bo1", [player("p1")], {
    commandId: "projection-create",
    actorId: "p1",
    issuedAt: 1_800_000_000_000,
    randomSeed: "projection-seed",
    requestHash: "projection-request",
  });
  const projected = projectMatchForPlayer(created.state, "p1") as EngineBackedMatchState;
  assert.equal(projected[ENGINE_METADATA_KEY], undefined);
  assert.equal(projectEventsForPlayer(created.events, "p1").some((event) => event.type === "COMMAND_ACCEPTED"), false);
  assert.equal(projectEventsForPlayer(created.events, "p1").some((event) => event.type === "MATCH_CREATED"), true);
});

test("legacy phases have a structured modern projection", () => {
  assert.deepEqual(structuredPhaseFor("target"), {
    area: "roll",
    step: "targeting-and-rolling",
    phase: "target",
  });
  assert.deepEqual(structuredPhaseFor("charge"), {
    area: "end",
    step: "charge",
    phase: "charge",
  });
  assert.deepEqual(structuredPhaseFor("reset"), {
    area: "end",
    step: "reset",
    phase: "reset",
  });
  assert.deepEqual(structuredPhaseFor("handLimit"), {
    area: "end",
    step: "hand-limit",
    phase: "handLimit",
  });
});

test("internal series forfeiture ends BO3 from gameplay or intermission without advancing game number", () => {
  const playing = initializeMatch("ABC234","bo3",[player("p1"),player("p2")], {
    commandId:"create-forfeit", actorId:"p1", issuedAt:1_800_000_000_000, randomSeed:"forfeit-seed",requestHash:"create",
  }).state;
  const command = {type:"FORFEIT_SERIES",playerId:"p1",reason:"left",preserveScore:true} as const;
  assert.throws(() => reduceMatch(playing,envelope(playing,{commandId:"unauthorized-forfeit",actorId:"p1",command})), /server authority/);
  const early = reduceMatch(playing,envelope(playing,{commandId:"series-forfeit",actorId:"system",command})).state;
  assert.equal(early.phase,"result");
  assert.equal(early.winner,"p2");
  assert.equal(early.series.p2,0);
  assert.equal(early.seriesEnd?.winnerId,"p2");
  assert.equal(early.gameNumber,1);
  const intermission = structuredClone(playing);
  intermission.phase="result";
  intermission.winner="p1";
  intermission.series.p1=1;
  intermission.resultReason="Game complete";
  const late = reduceMatch(intermission,envelope(intermission,{commandId:"intermission-forfeit",actorId:"system",command})).state;
  assert.equal(late.phase,"result");
  assert.deepEqual(late.series,{p1:1,p2:0});
  assert.equal(late.seriesEnd?.winnerId,"p2");
  assert.equal(late.gameNumber,intermission.gameNumber);
  assert.equal(late.winner,"p2");
});

test("separate attacks may suspend and restore priority phases without opening arbitrary transitions", () => {
  const command = { type: "PASS_PRIORITY" } as const;
  for (const phase of ["preRoll", "postDamage", "endPlay", "reset"] as const) {
    const before = initialState();
    before.phase = phase;
    before.batch = [{ id: "attack-effect", controllerId: "p1", card: card("attack"), choices: {}, kind: "card" }];
    const damage = structuredClone(before);
    damage.phase = "damage";
    damage.pendingEffectDamageResume = {
      sourceEffectId: "attack-effect", phase, priority: "p1", deadline: 0, stepLabel: "test",
    };
    assert.doesNotThrow(() => assertValidPhaseTransition(before, damage, command));
    const restored = structuredClone(before);
    restored.batch = [];
    assert.doesNotThrow(() => assertValidPhaseTransition(damage, restored, command));
    const missing = structuredClone(damage);
    delete missing.pendingEffectDamageResume;
    assert.throws(() => assertValidPhaseTransition(before, missing, command), /invalid phase transition/);
    const wrong = structuredClone(damage);
    wrong.pendingEffectDamageResume!.sourceEffectId = "missing-effect";
    assert.throws(() => assertValidPhaseTransition(before, wrong, command), /invalid phase transition/);
    wrong.pendingEffectDamageResume!.sourceEffectId = "attack-effect";
    wrong.pendingEffectDamageResume!.phase = "lobby";
    assert.throws(() => assertValidPhaseTransition(before, wrong, command), /invalid phase transition/);
  }
  const ordinary = initialState();
  ordinary.phase = "damage";
  const postDamage = structuredClone(ordinary);
  postDamage.phase = "postDamage";
  assert.doesNotThrow(() => assertValidPhaseTransition(ordinary, postDamage, command));
  const result = structuredClone(ordinary);
  result.phase = "result";
  assert.doesNotThrow(() => assertValidPhaseTransition(ordinary, result, command));
});

test("Block and Bite resumes incoming damage through the authoritative reducer", () => {
  let state = initialState();
  const printed = CARDS.find(candidate => candidate.catalogId === "ff-69");
  assert.ok(printed);
  const flip = { ...printed, id: "block-and-bite-test" };
  const action = CARDS.find(candidate => candidate.catalogId === "bb-10")!;
  const character = CARDS.find(candidate => candidate.catalogId === "bb-283")!;
  // This integration test executes printed rules; unlike the reducer-only
  // fixtures, every card it can inspect must have a reviewed definition.
  for (const owner of state.players) {
    owner.hand = owner.hand.map(instance => ({ ...action, id: instance.id }));
    owner.deckCards = owner.deckCards.map(instance => ({ ...action, id: instance.id }));
    for (const bakugan of owner.bakugan) {
      bakugan.character = { ...character, id: bakugan.character.id };
    }
  }
  state.phase = "damage";
  state.turn = 1;
  state.pendingLoser = "p1";
  state.pendingDamage = 3;
  state.priority = "p1";
  state.players[0].deckCards = [flip, { ...action, id: "remaining-damage" }];
  state.players[0].deck = 2;
  state.players[0].energyZone = [{ ...action, id: "payment-energy" }];
  state.players[0].energy = 0;
  let index = 0;
  const run = (actorId: string, command: CommandEnvelope["command"]) => {
    state = reduceMatch(state, envelope(state, { actorId, command, commandId: "block-bite-" + ++index })).state;
  };
  run("p1", { type: "REVEAL_DAMAGE_FLIP" });
  run("p1", { type: "PLAY_DAMAGE_FLIP", cardId: flip.id, choices: {} });
  assert.equal(state.phase, "postDamage");
  run("p1", { type: "PASS_PRIORITY" });
  run("p2", { type: "PASS_PRIORITY" });
  assert.equal(state.phase, "damage");
  assert.equal(state.pendingDamage, 2);
  assert.equal(state.priority, "p1");
  assert.equal(state.rules?.damageResume, undefined);
  assert.ok(state.rules?.costModifiers.some(modifier => modifier.kind === "free" && modifier.cardType === "Flip" && modifier.duration === "next-card"));
});
