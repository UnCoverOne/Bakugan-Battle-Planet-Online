import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import { evoCanTarget } from "../lib/evo";
import { createMatch } from "../lib/game";
import {
  drawStepIsPending,
  drawTurnCard,
  playerCanDrawTurnCard,
  type TurnStartMatchState,
} from "../lib/turnStart";
import { AUTOMATIC_PASS_DELAY_MS } from "../components/game-screen-v2/GameplayClient";
import {
  cardRequiresSelection,
  compactMatchHudSlots,
  defaultCardChoices,
  handCardIsActionable,
  handChoiceActionLabel,
  matchRoundTarget,
  playableHandCards,
  playerHasLegalPriorityAction,
  resolvedHandActionMode,
  resolveHudPlayers,
  shouldAutomaticallyPass,
  visibleMatchHudActions,
  type MatchHudActions,
} from "../components/game-screen-v2/matchHudState";

function actionState(overrides: Partial<MatchHudActions> = {}): MatchHudActions {
  return {
    exit: false,
    "draw-card": false,
    "flip-damage": false,
    "flip-tie-break": false,
    "activate-reroll": false,
    fuse: false,
    discard: false,
    "play-card": false,
    "energize-card": false,
    "skip-energize": false,
    "pass-turn": false,
    "play-flip": false,
    "skip-flip": false,
    select: false,
    ...overrides,
  };
}

test("player HUD details resolve from the local player perspective", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("HUD123", "bo3", [player, opponent]);

  assert.equal(resolveHudPlayers(match, player.id).player?.id, player.id);
  assert.equal(resolveHudPlayers(match, player.id).opponent?.id, opponent.id);
  assert.equal(resolveHudPlayers(match, opponent.id).player?.id, opponent.id);
  assert.equal(matchRoundTarget(match), 2);
  assert.equal(matchRoundTarget({ format: "bo1" }), 1);
});

test("first-turn Fusion Brawler free payment is treated as a pre-play choice", () => {
  const player = makePlayer("mcq-player", "Player", STARTER_DECKS[0]);
  const opponent = makePlayer("mcq-opponent", "Opponent", STARTER_DECKS[1]);
  const source = CARDS.find((card) => card.catalogId === "sv-100");
  assert.ok(source);
  player.hand = [{ ...source, id: "mcq-fusion-brawler" }];
  player.energy = 0;
  player.energyZone = [];

  const match = createMatch("HUDMCQ", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.priority = player.id;

  assert.equal(cardRequiresSelection(match, player.id, "mcq-fusion-brawler"), true);

  match.turn = 2;
  assert.equal(cardRequiresSelection(match, player.id, "mcq-fusion-brawler"), false);
});

test("priority immediately enables legal hand cards before Play Card is pressed", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const actionCard = CARDS.find((card) => card.catalogId === "bb-10");
  assert.ok(actionCard);
  player.hand = [{ ...actionCard, id: "playable-action" }];
  player.energy = 3;
  const match = createMatch("HUD456", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.priority = player.id;

  assert.equal(resolvedHandActionMode(match, player.id, null), "play");
  assert.equal(handCardIsActionable(match, player.id, player.hand[0], "play"), true);
  assert.deepEqual(playableHandCards(match, player.id).map((card) => card.id), ["playable-action"]);
  assert.deepEqual(
    visibleMatchHudActions({
      match,
      playerId: player.id,
      mode: "play",
      selectedCardId: "",
      selectionPending: false,
    }),
    actionState({ "play-card": true, "pass-turn": true }),
  );
  assert.equal(shouldAutomaticallyPass(match, player.id), false);

  match.priority = opponent.id;
  assert.equal(resolvedHandActionMode(match, player.id, null), null);
  assert.deepEqual(
    visibleMatchHudActions({
      match,
      playerId: player.id,
      mode: null,
      selectedCardId: "",
      selectionPending: false,
    }),
    actionState(),
  );
});

test("otherwise legal cards remain selectable even before enough Energy is generated", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const expensive = CARDS.find((card) => card.catalogId === "bb-16");
  assert.ok(expensive);
  player.hand = [{ ...expensive, id: "expensive-action" }];
  player.energy = 0;
  player.energyZone = [];
  const match = createMatch("HUDPAY", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.priority = player.id;

  assert.deepEqual(playableHandCards(match, player.id).map((card) => card.id), ["expensive-action"]);
  assert.equal(handCardIsActionable(match, player.id, player.hand[0], "play"), true);
  assert.equal(playerHasLegalPriorityAction(match, player.id), false);
  assert.equal(shouldAutomaticallyPass(match, player.id), true);
});

test("Automatic Pass uses a 1.5 second presentation delay", () => {
  assert.equal(AUTOMATIC_PASS_DELAY_MS, 1_500);
});

test("Automatic Pass is disabled during Victor and post-damage priority", () => {
  const player = makePlayer("auto-pass-excluded-player", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("auto-pass-excluded-opponent", "Magnus", STARTER_DECKS[1]);
  player.hand = [];
  const match = createMatch("HUDAUTX", "bo1", [player, opponent]);
  match.turn = 1;
  match.priority = player.id;

  match.phase = "victor";
  assert.equal(visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: null,
    selectedCardId: "",
    selectionPending: false,
  })["pass-turn"], true);
  assert.equal(shouldAutomaticallyPass(match, player.id), false);

  match.phase = "postDamage";
  assert.equal(visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: null,
    selectedCardId: "",
    selectionPending: false,
  })["pass-turn"], true);
  assert.equal(shouldAutomaticallyPass(match, player.id), false);

  match.phase = "power";
  assert.equal(shouldAutomaticallyPass(match, player.id), true);
});

test("Automatic Pass waits for engine decisions and passes only with no legal priority action", () => {
  const player = makePlayer("auto-pass-player", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("auto-pass-opponent", "Magnus", STARTER_DECKS[1]);
  player.hand = [];
  const match = createMatch("HUDAUTO", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.priority = player.id;

  assert.equal(playerHasLegalPriorityAction(match, player.id), false);
  assert.equal(shouldAutomaticallyPass(match, player.id), true);

  match.pendingChoice = {
    id: "auto-pass-choice",
    kind: "resolution",
    controllerId: player.id,
    cardId: "choice-source",
    schema: {
      id: "auto-pass-choice-schema",
      sourceId: "choice-source",
      sourceName: "Pending choice",
      controllerId: player.id,
      timing: "resolve",
      simultaneous: false,
      fields: [{
        id: "confirmed",
        kind: "confirm",
        label: "Use the effect?",
        chooserId: player.id,
        visibility: "public",
        timing: "resolve",
        minimum: 1,
        maximum: 1,
        required: true,
        options: [
          { id: "yes", label: "Yes" },
          { id: "no", label: "No" },
        ],
      }],
    },
    answers: {},
    createdVersion: match.version,
  };
  assert.equal(playerHasLegalPriorityAction(match, player.id), true);
  assert.equal(shouldAutomaticallyPass(match, player.id), false);

  match.pendingChoice = undefined;
  match.triggerOrders = [{
    id: "auto-pass-trigger-order",
    event: "TEST_EVENT",
    controllerId: player.id,
    triggerIds: ["trigger-a", "trigger-b"],
    triggers: [],
  }];
  assert.equal(playerHasLegalPriorityAction(match, player.id), true);
  assert.equal(shouldAutomaticallyPass(match, player.id), false);
});

test("the Action HUD keeps Pass in the left slot and primary actions on the right", () => {
  assert.deepEqual(compactMatchHudSlots(actionState({
    "play-card": true,
    "pass-turn": true,
  })), ["pass-turn", "play-card"]);

  assert.deepEqual(compactMatchHudSlots(actionState({
    "play-card": true,
    "activate-reroll": true,
    "pass-turn": true,
  })), ["pass-turn", "play-card"]);

  assert.deepEqual(compactMatchHudSlots(actionState({
    "play-card": true,
    "pass-turn": true,
    select: true,
  })), ["pass-turn", "select"]);

  assert.deepEqual(compactMatchHudSlots(actionState({
    "draw-card": true,
  })), [null, "draw-card"]);

  assert.deepEqual(compactMatchHudSlots(actionState({
    "energize-card": true,
    "skip-energize": true,
  })), ["skip-energize", "energize-card"]);

  assert.deepEqual(compactMatchHudSlots(actionState({
    "pass-turn": true,
  })), ["pass-turn", null]);

  assert.deepEqual(compactMatchHudSlots(actionState()), [null, null]);
});

test("a revealed Flip replaces the Action HUD with Play and Skip", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const flip = CARDS.find((card) => card.type === "Flip");
  assert.ok(flip);
  const match = createMatch("HUDFLP", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "damage";
  match.pendingLoser = player.id;
  match.pendingDamage = 2;
  // Use a payable, condition-independent Flip fixture rather than relying
  // on the catalogue's first printing and an empty Energy Zone.
  match.revealedFlip = { ...flip, id: "revealed-flip", cost:0, effect:"" };
  match.players[0].energy=40;

  const actions = visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: null,
    selectedCardId: "",
    selectionPending: false,
  });
  assert.equal(actions["play-flip"], true);
  assert.equal(actions["skip-flip"], true);
  assert.deepEqual(compactMatchHudSlots(actions), ["skip-flip", "play-flip"]);
});

test("the Draw Step is created explicitly before mutation, waits three seconds, and requires each player to draw", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("HUDDRAW", "bo1", [player, opponent]);
  const prepared = match as TurnStartMatchState;
  prepared.turn = 1;
  prepared.phase = "draw";
  prepared.stepLabel = "Turn 1 • Draw Step begins in 3 seconds";
  prepared.drawPreparedTurn = 1;
  prepared.drawReadyAt = 4_000;
  prepared.drawDeadline = 39_000;
  prepared.drawnPlayerIds = [];
  prepared.drawRemainingByPlayer = { [player.id]: 1, [opponent.id]: 1 };
  assert.equal(drawStepIsPending(prepared), true);
  assert.equal(playerCanDrawTurnCard(prepared, player.id, 3_999), false);
  assert.equal(playerCanDrawTurnCard(prepared, player.id, 4_000), true);
  assert.throws(() => drawTurnCard(prepared, player.id, 3_999), /has not begun/i);

  const afterPlayer = drawTurnCard(prepared, player.id, 4_000);
  assert.equal(afterPlayer.phase, "draw");
  assert.equal(playerCanDrawTurnCard(afterPlayer, player.id, 4_000), false);
  const afterBoth = drawTurnCard(afterPlayer, opponent.id, 4_000);
  assert.equal(afterBoth.phase, "energize");
  assert.match(afterBoth.stepLabel, /Energize Step/);
});

test("Energize and card-selection states make only eligible hand cards actionable", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("HUD789", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "energize";
  const card = player.hand[0];
  assert.ok(card);

  assert.equal(resolvedHandActionMode(match, player.id, null), "energize");
  assert.equal(handCardIsActionable(match, player.id, card, "energize"), true);
  const energizeActions = visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: "energize",
    selectedCardId: card.id,
    selectionPending: false,
  });
  assert.equal(energizeActions["energize-card"], true);
  assert.equal(energizeActions["skip-energize"], true);
  assert.equal(energizeActions["play-card"], false);

  player.energizedThisTurn = true;
  assert.equal(resolvedHandActionMode(match, player.id, null), null);
  assert.equal(handCardIsActionable(match, player.id, card, "energize"), false);
});

test("legal Evos receive a matching Character default and still expose Select when requested", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const targetedCard = CARDS.find((card) => (
    card.type === "Evo"
    && player.bakugan.some((bakugan) => evoCanTarget(card, bakugan))
  ));
  assert.ok(targetedCard, "starter team should have at least one compatible Evo");
  const legalTarget = player.bakugan.find((bakugan) => evoCanTarget(targetedCard, bakugan));
  assert.ok(legalTarget);
  player.hand = [{ ...targetedCard, id: "targeted-evo" }];
  player.energy = 20;
  const match = createMatch("HUDSEL", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.priority = player.id;
  match.selected[player.id] = player.bakugan[0].id;
  match.selected[opponent.id] = opponent.bakugan[0].id;

  const actions = visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: "play",
    selectedCardId: "targeted-evo",
    selectionPending: true,
  });
  assert.equal(actions.select, true);

  const choices = defaultCardChoices(match, player.id, player.hand[0]);
  assert.equal(choices.targetBakuganId, legalTarget.id);
});

test("hand-choice action labels distinguish optional Energize from genuine discards", () => {
  const selection = { minimum: 0, maximum: 1, optionIds: ["card-a"], source: "energize-choice" as const };
  assert.equal(handChoiceActionLabel(selection, 0), "Energize 0/1");
  assert.equal(handChoiceActionLabel(selection, 1), "Energize 1/1");
  assert.equal(handChoiceActionLabel({ ...selection, source: "choice" }, 1), "Discard 1/1");
  assert.equal(handChoiceActionLabel({ ...selection, source: "hand-limit", minimum: 2, maximum: 2 }, 2), "Discard 2/2");
  assert.equal(handChoiceActionLabel(null, 0), "Discard");
});
