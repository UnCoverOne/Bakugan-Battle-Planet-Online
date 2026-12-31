import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { STARTER_DECKS, makePlayer, type DeckRecord } from "../lib/data";
import { playerHasChosenLobbyDeck, tagLobbyPlayerDeck } from "../lib/lobby-config";
import { createTrainingLobbyState, syncTrainingBotForLobby } from "../lib/training-lobby";
import { archiveReplayRecording, compactReplayCommand, createReplayRecording, replayStateHash } from "../lib/engine/replay-codec";
import { buildReplayFrames } from "../lib/engine/replay-playback";
import { buildDisplayableReplayArchive } from "../lib/replay-finalization";
import { reduceMatch } from "../lib/engine/reducer";
import type { CommandEnvelope, GameCommand } from "../lib/engine/types";
import {
  opponentAiWorkerReadyResponse,
  serializeOpponentAiWorkerError,
} from "../lib/opponentAiWorkerProtocol";
import { createOpponentAiWorkerAsync } from "../lib/opponentAiWorkerTransport";

test("Training lobby uses the administrator-selected AI deck instead of the built-in fallback", () => {
  const selectedAiDeck: DeckRecord = {
    ...STARTER_DECKS[0],
    id: "admin-selected-training-ai",
    name: "Administrator Selected AI",
    factions: [...STARTER_DECKS[0].factions],
    bakuganIds: [...STARTER_DECKS[0].bakuganIds],
    coreIds: [...STARTER_DECKS[0].coreIds],
    cardIds: [...STARTER_DECKS[0].cardIds],
    tags: [...(STARTER_DECKS[0].tags ?? [])],
  };
  const state = createTrainingLobbyState(
    "TRAIN2",
    "bo1",
    "player-1",
    "Player 1",
    STARTER_DECKS[1],
    selectedAiDeck,
  );
  const bot = state.players.find((player) => player.id === "training-bot");
  assert.ok(bot);
  assert.deepEqual(
    bot.bakugan.map((bakugan) => bakugan.character.catalogId),
    selectedAiDeck.bakuganIds,
  );
  assert.equal(state.trainingAiDeckRecord?.id, selectedAiDeck.id);
});

test("Training lobby keeps its selected AI source deck when the bot is resynchronised", () => {
  const selectedAiDeck: DeckRecord = {
    ...STARTER_DECKS[0],
    id: "admin-selected-training-ai",
    name: "Administrator Selected AI",
    factions: [...STARTER_DECKS[0].factions],
    bakuganIds: [...STARTER_DECKS[0].bakuganIds],
    coreIds: [...STARTER_DECKS[0].coreIds],
    cardIds: [...STARTER_DECKS[0].cardIds],
    tags: [...(STARTER_DECKS[0].tags ?? [])],
  };
  let state = createTrainingLobbyState("TRAIN3", "bo1", "player-1", "Player 1", STARTER_DECKS[1], selectedAiDeck);
  state.trainingAiDeck = { resourceId: "admin-resource", configurationRevision: 7 };
  state = syncTrainingBotForLobby(state);
  assert.deepEqual(state.trainingAiDeck, { resourceId: "admin-resource", configurationRevision: 7 });
  assert.equal(state.trainingAiDeckRecord?.id, selectedAiDeck.id);
  const bot = state.players.find((player) => player.id === "training-bot");
  assert.ok(bot);
  assert.deepEqual(
    bot.bakugan.map((bakugan) => bakugan.character.catalogId),
    selectedAiDeck.bakuganIds,
  );
});

test("the current Training lobby path starts a reconstructable replay when gameplay begins", () => {
  let state = createTrainingLobbyState(
    "REPLAY",
    "bo1",
    "player-1",
    "Player 1",
    STARTER_DECKS[0],
    STARTER_DECKS[1],
  );
  const recording = createReplayRecording(state);
  const apply = (actorId: string, command: GameCommand, index: number) => {
    const envelope: CommandEnvelope = {
      commandId: `training-replay-${index}`,
      gameId: state.id,
      actorId,
      expectedVersion: state.version,
      issuedAt: 1_900_000_000_000 + index,
      randomSeed: `training-seed-${index}`,
      requestHash: `training-request-${index}`,
      command,
    };
    recording.commands.push(compactReplayCommand(envelope));
    state = reduceMatch(state, envelope).state;
  };
  const deck={...STARTER_DECKS[0],format:"standard" as const};
  const chosen=tagLobbyPlayerDeck(makePlayer("player-1","Player 1",deck),deck);
  apply("player-1", { type: "UPDATE_LOBBY_DECK", player:chosen }, 1);
  apply("player-1", { type: "SET_LOBBY_READY", ready: true }, 2);
  apply("player-1", { type: "START_MATCH" }, 3);

  const metadata = (state as typeof state & { __engine?: Record<string, unknown> }).__engine;
  assert.equal("replay" in (metadata ?? {}), false);
  const archive = archiveReplayRecording(recording, state, 1_900_000_010_000);
  const playback = buildReplayFrames(archive);
  assert.equal(playback.frames.length, 4);
  assert.equal(playerHasChosenLobbyDeck(playback.frames[0].state.players[0]),false);
  assert.equal(playerHasChosenLobbyDeck(playback.frames[1].state.players[0]),true);
  assert.equal(replayStateHash(playback.frames.at(-1)!.state), archive.finalStateHash);
  const frozen=buildDisplayableReplayArchive(recording,state,1_900_000_010_000);
  assert.equal(frozen.recording.commands.length,3,"a valid journal must not fall back to a single final frame");
  assert.equal(buildReplayFrames(frozen).frames.length,4);
});

test("Training AI gateway journals Worker failures and falls straight back to deterministic recovery", async () => {
  const client = await readFile(new URL("../components/gameplay/GameplayClient.tsx", import.meta.url), "utf8");
  const worker = await readFile(new URL("../components/gameplay/opponentAi.worker.ts", import.meta.url), "utf8");
  const protocol = await readFile(new URL("../lib/opponentAiWorkerProtocol.ts", import.meta.url), "utf8");

  assert.match(client, /withOpponentAiRecoveryDiagnostic/);
  assert.match(client, /worker-preflight/);
  assert.match(client, /worker-timeout/);
  assert.match(client, /trainingWorkerPlacementId/);
  assert.match(client, /storedState\.match\?\.phase === "placement"/);
  assert.match(client, /\|\| match\.phase === "startingPlayer"/);
  assert.doesNotMatch(client, /requestOpponentAiDecision\(latest, "training-bot", true\)/);
  assert.doesNotMatch(client, /fresh-worker-recovered/);
  assert.doesNotMatch(client, /worker-main-thread-retry|main-thread-recovered|main-thread-null/);
  assert.equal((client.match(/await import\("\.\.\/\.\.\/lib\/opponentAi"\)/g) ?? []).length, 1);
  assert.match(client, /decision \? `strategic:\$\{command\.type\}` : `primitive:\$\{command\.type\}`/);
  assert.match(client, /const command = decision \?\? recoverOpponentAiCommand\(latest, "training-bot"\)/);
  assert.match(worker, /event\.data\.type === "ping"/);
  assert.match(worker, /opponentAiWorkerReadyResponse\(event\.data\.requestId\)/);
  assert.match(worker, /decideOpponentAiWorkerRequest\(event\.data\)/);
  assert.match(protocol, /stack\?: string/);
  assert.match(protocol, /matchVersion: match\.version/);
});

test("Training AI falls back to a journaled legal command after the planner dispatch is rejected", async () => {
  const client = await readFile(new URL("../components/gameplay/GameplayClient.tsx", import.meta.url), "utf8");
  const rejection = client.indexOf('reason: "rejected-planner-command"');
  assert.ok(rejection > 0, "Rejected planner commands should be diagnosed");
  const recovery = client.slice(rejection - 700, rejection + 900);
  assert.match(recovery, /recoverOpponentAiCommand\(recoveryMatch, "training-bot"\)/);
  assert.match(recovery, /withOpponentAiRecoveryDiagnostic\(recoveryMatch/);
  assert.match(recovery, /projected\s*=>\s*\{\s*events\s*=\s*projected;\s*\}/);
  assert.match(recovery, /publishMatch\(recovered,\s*events\)/);
  assert.doesNotMatch(recovery, /throw cause/);
});

test("Training AI Worker protocol exposes READY and structured failure diagnostics", () => {
  assert.deepEqual(opponentAiWorkerReadyResponse(17), {
    requestId: 17,
    ready: true,
  });

  const cause = new TypeError("forecast exploded");
  const failure = serializeOpponentAiWorkerError(cause, {
    stage: "decision",
    matchId: "MATCH-17",
    matchVersion: 42,
    phase: "selection",
    playerId: "training-bot",
  });
  assert.equal(failure.name, "TypeError");
  assert.equal(failure.message, "forecast exploded");
  assert.match(failure.stack ?? "", /TypeError: forecast exploded/);
  assert.deepEqual(failure.context, {
    stage: "decision",
    matchId: "MATCH-17",
    matchVersion: 42,
    phase: "selection",
    playerId: "training-bot",
  });
});


test("Training AI Worker construction failures reject instead of escaping startup", async () => {
  await assert.rejects(
    createOpponentAiWorkerAsync(() => {
      throw new DOMException("Worker construction blocked", "SecurityError");
    }),
    (cause: unknown) => (
      cause instanceof DOMException
      && cause.name === "SecurityError"
      && cause.message === "Worker construction blocked"
    ),
  );
});

test("Training startup remains independent from Worker preflight and READY timeout", async () => {
  const client = await readFile(new URL("../components/gameplay/GameplayClient.tsx", import.meta.url), "utf8");

  const coinLayer = await readFile(new URL("../components/gameplay/CoinFlipLayer.tsx", import.meta.url), "utf8");

  const beginPlacement = client.slice(
    client.indexOf("const beginPlacement ="),
    client.indexOf("const undo ="),
  );
  assert.match(beginPlacement, /await submitMatchAction\("begin-placement"/);
  assert.doesNotMatch(beginPlacement, /[Ww]orker/);
  assert.match(coinLayer, /onComplete=\{onBeginPlacement\}/);
  assert.match(client, /onBeginPlacement=\{beginPlacement\}/);
  assert.match(client, /storedState\.match\?\.phase === "placement"/);
  assert.match(client, /\|\| match\.phase === "startingPlayer"/);
  assert.match(client, /OPPONENT_AI_WORKER_READY_TIMEOUT_MS/);
  assert.match(client, /WorkerReadyTimeout/);
});
