import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { apiActionToCommand, isMatchApiAction } from "../lib/engine/commands";
import { reduceMatch } from "../lib/engine/reducer";
import { parseMatchCommandFrame } from "../lib/match-realtime-protocol";
import { characterCardFaces, resolveCharacterCardPreview } from "../components/gameplay/gameScreenState";
import { BAKUGAN, CARDS, CORES, makePlayer, STARTER_DECKS } from "../lib/data";
import {
  activateFusion,
  createMatch,
  collectTriggersForEvent,
  fusionActivationRequirements,
  passPriority,
  type Bakugan,
  type MatchState,
} from "../lib/game";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";

function fusionState(catalogId: string, energy = 0): { state: MatchState; bakugan: Bakugan } {
  const first = makePlayer("first", "First", STARTER_DECKS[0]);
  const second = makePlayer("second", "Second", STARTER_DECKS[1]);
  const character = CARDS.find((card) => card.catalogId === catalogId);
  assert.ok(character?.fusionPairId);
  const template = BAKUGAN.find((candidate) => candidate.character.id === character.id);
  assert.ok(template);
  const bakugan: Bakugan = {
    ...structuredClone(template),
    id: "fusion-target",
    character,
    fusionCharacter: CARDS.find((card) => card.fusionPairId === character.fusionPairId && card.fusionFace === "b"),
    fused: false,
    evoStack: [],
    heldCoreCells: [],
    bakuGear: [],
  };
  first.bakugan = [bakugan];
  first.energy = energy;
  const state = createMatch("FUSION", "bo1", [first, second]);
  state.turn = 2;
  state.phase = "power";
  state.priority = first.id;
  return { state, bakugan };
}

test("Fusion requirements work while closed and require the printed payment", () => {
  const { state } = fusionState("ff-203a", 8);
  const requirements = fusionActivationRequirements(state, "first", "fusion-target");
  assert.deepEqual(requirements.map(({ id, energyCost, legal }) => ({ id, energyCost, legal })), [
    { id: "energy:8", energyCost: 8, legal: true },
  ]);
  assert.equal(state.players[0].bakugan[0].open, false);
});

test("Fusion payment enters the batch and flips only on resolution", () => {
  const { state } = fusionState("ff-203a", 8);
  let afterActivation = activateFusion(state, "first", "fusion-target");
  assert.equal(afterActivation.players[0].energy, 0);
  assert.equal(afterActivation.players[0].bakugan[0].fused, false);
  afterActivation = passPriority(afterActivation, "first");
  afterActivation = passPriority(afterActivation, "second");
  assert.equal(afterActivation.players[0].bakugan[0].fused, true);
  assert.equal(afterActivation.players[0].bakugan[0].fusionCharacter?.catalogId, "ff-203b");
});

test("Fusion Core requirements accept a held matching Core and reject an Evo", () => {
  const { state } = fusionState("sv-216a", 0);
  const bakugan = state.players[0].bakugan[0];
  bakugan.heldCoreCells = ["core-cell"];
  state.placements.push({
    playerId: "first",
    core: { ...CORES.find((core) => core.type === "Shield")!, id: "held-shield" },
    cell: "core-cell",
    order: 1,
    attachedTo: bakugan.id,
  });
  const requirements = fusionActivationRequirements(state, "first", bakugan.id);
  assert.equal(requirements.length, 2);
  assert.ok(requirements.some((requirement) => requirement.id === "core:Shield" && requirement.legal));
  assert.ok(requirements.some((requirement) => requirement.id === "core:Fist" && !requirement.legal));

  bakugan.evoStack = [CARDS.find((card) => card.type === "Evo")!];
  assert.ok(fusionActivationRequirements(state, "first", bakugan.id).every((requirement) => !requirement.legal));
});

test("Fusion-triggered self effects use the triggering Fusion Bakugan", () => {
  const source = CARDS.find((card) => card.catalogId === "sv-260a")!;
  const ability = ruleDefinitionForCard(source).abilities.find((candidate) => candidate.kind === "triggered");
  assert.equal(ability?.trigger?.event, "FUSION_COMPLETED");
  assert.equal(ability?.instructions[0]?.choices.length, 0);
  assert.deepEqual(ability?.instructions[0]?.actions.find((action) => action.kind === "fusion"), {
    kind: "fusion",
    operation: "fuse",
    targetChoiceId: "sourceBakuganId",
  });
});

test("restored SV-224b draws when fused, rather than waiting for its next opening", () => {
  const { state } = fusionState("sv-224a", 2);
  let next = activateFusion(state, "first", "fusion-target");
  next = passPriority(next, "first");
  next = passPriority(next, "second");
  assert.equal(next.players[0].bakugan[0].fused, true);
  assert.equal(next.batch.filter(effect => effect.card.catalogId === "sv-224b" && effect.kind === "trigger").length, 1);
  next = passPriority(next, next.priority);
  next = passPriority(next, next.priority);
  const queued = next as MatchState & { pendingDrawQueue?: Array<{ remaining: number; playerId: string }> };
  assert.equal(queued.pendingDrawQueue?.[0]?.remaining, 1);
  assert.equal(queued.pendingDrawQueue?.[0]?.playerId, "first");
});

test("SV-251a only gains its Victor Fusion trigger when the source wins with three Heroes", () => {
  const { state } = fusionState("sv-251a");
  const source = state.players[0].bakugan[0];
  source.open = true;
  const event = { type: "victor" as const, playerId: "first", targetBakuganId: source.id };
  const relevant = (id: string, targetBakuganId = source.id) => collectTriggersForEvent(state, { ...event, targetBakuganId, id }).filter(effect => effect.card.catalogId === "sv-251a");
  state.players[0].heroes = CARDS.filter(card => card.type === "Hero").slice(0, 2);
  assert.equal(relevant("two-heroes").length, 0);
  state.players[0].heroes = CARDS.filter(card => card.type === "Hero").slice(0, 3);
  assert.equal(relevant("other-victor", "another-bakugan").length, 0);
  assert.equal(relevant("three-heroes").length, 1);
});

function submitFusionCommand(state: MatchState, requirement: string) {
  const request = parseMatchCommandFrame(JSON.stringify({
    type: "command", requestId: "fusion-command-" + state.version, action: "fuse",
    expectedVersion: state.version, payload: { bakuganId: "fusion-target", requirement },
  }));
  assert.ok(request?.type === "command");
  assert.ok(isMatchApiAction(request.action));
  const command = apiActionToCommand(request.action, request.payload);
  assert.deepEqual(command, { type: "ACTIVATE_FUSION", bakuganId: "fusion-target", requirement });
  return reduceMatch(state, {
    commandId: request.requestId, gameId: state.id, actorId: "first",
    expectedVersion: request.expectedVersion, issuedAt: 1_800_000_000_000,
    randomSeed: "fusion-regression", requestHash: JSON.stringify(command), command,
  }).state;
}

test("online Fusion passes the shared API guard and resolves through the authoritative reducer", () => {
  const route = readFileSync("app/api/game/route.ts", "utf8");
  assert.match(route, /!isMatchApiAction\(body.action\)/);
  assert.equal(isMatchApiAction("fuse"), true);
  assert.equal(isMatchApiAction("unknown-action"), false);
  assert.equal(isMatchApiAction(null), false);

  const { state } = fusionState("ff-203a", 8);
  let next = submitFusionCommand(state, "energy:8");
  assert.equal(next.players[0].energy, 0);
  assert.equal(next.players[0].bakugan[0].fused, false);
  assert.equal(next.batch.length, 1);
  next = passPriority(next, "first");
  next = passPriority(next, "second");
  assert.equal(next.players[0].bakugan[0].fused, true);
});

test("online Fusion respects held Core requirements, priority and Evolution restrictions", () => {
  const { state } = fusionState("sv-216a");
  const source = state.players[0].bakugan[0];
  assert.throws(() => submitFusionCommand(state, "core:Shield"), /no legal Fusion requirement/);
  source.heldCoreCells = ["core-cell"];
  state.placements.push({
    playerId: "first",
    core: { ...CORES.find((core) => core.type === "Shield")!, id: "held-shield" },
    cell: "core-cell", order: 1, attachedTo: source.id,
  });
  assert.throws(() => submitFusionCommand(state, "core:Fist"), /no legal Fusion requirement/);
  state.priority = "second";
  assert.throws(() => submitFusionCommand(state, "core:Shield"), /priority/);
  state.priority = "first";
  const next = submitFusionCommand(state, "core:Shield");
  assert.equal(next.batch.length, 1);
  assert.equal(next.players[0].energy, 0);
  source.evoStack = [CARDS.find((card) => card.type === "Evo")!];
  assert.throws(() => submitFusionCommand(state, "core:Shield"), /no legal Fusion requirement/);
});

test("Character preview follows the displayed face across fuse, unfuse and Evo transitions", () => {
  const { state } = fusionState("ff-203a", 8);
  const source = state.players[0].bakugan[0];
  const front = source.character;
  const reverse = source.fusionCharacter!;
  const preview = (cardId: string) => resolveCharacterCardPreview(state, "first", "player", source.id, cardId);
  assert.equal(characterCardFaces(source).card, front);
  assert.equal(preview(front.id), front);
  assert.equal(preview(reverse.id), null);
  source.fused = true;
  assert.equal(characterCardFaces(source).baseCard, reverse);
  assert.equal(preview(reverse.id), reverse);
  assert.equal(preview(front.id), null, "stale front-face markup must not show a different face");
  const evo = CARDS.find(card => card.type === "Evo")!;
  source.evoStack = [evo];
  assert.equal(preview(evo.id), evo);
  assert.equal(preview(reverse.id), null);
  source.evoStack = [];
  source.fused = false;
  assert.equal(preview(front.id), front);
  assert.equal(preview(reverse.id), null);
});

test("Character previews are scoped to the correct seat and never resolve concealed faces", () => {
  const { state } = fusionState("ff-203a");
  const own = state.players[0].bakugan[0];
  own.fused = true;
  const other: Bakugan = {
    ...structuredClone(own), id: "opponent-fusion",
    fusionCharacter: { ...own.fusionCharacter!, effect: "Opponent-specific face" },
  };
  state.players[1].bakugan = [other];
  const faceId = own.fusionCharacter!.id;
  assert.equal(resolveCharacterCardPreview(state, "first", "player", own.id, faceId), own.fusionCharacter);
  assert.equal(resolveCharacterCardPreview(state, "first", "opponent", other.id, faceId), other.fusionCharacter);
  assert.equal(resolveCharacterCardPreview(state, "second", "player", other.id, faceId), other.fusionCharacter);
  assert.equal(resolveCharacterCardPreview(state, "first", "player", other.id, faceId), null);
  assert.equal(resolveCharacterCardPreview(state, "first", "opponent", own.id, faceId), null);
  other.fusionCharacter = { ...other.fusionCharacter!, catalogId: "hidden" };
  assert.equal(resolveCharacterCardPreview(state, "first", "opponent", other.id, faceId), null);
});
