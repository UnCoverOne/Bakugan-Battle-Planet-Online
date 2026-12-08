import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STARTER_DECKS, makePlayer } from "../lib/data";
import {
  CHAT_MESSAGE_LIMIT,
  addChatMessage,
  cardEventLogEntries,
  cardTimelineEntries,
  chatEntries,
  eventLogEntries,
  matchTimeLabel,
  normalizeChatMessage,
} from "../lib/chat";
import { createMatch } from "../lib/game";

const layer = readFileSync(
  new URL("../components/game-screen-v2/MatchCommunicationLayer.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(
  new URL("../components/game-screen-v2/MatchCommunicationLayer.module.css", import.meta.url),
  "utf8",
);
const route = readFileSync(
  new URL("../app/api/game/route.ts", import.meta.url),
  "utf8",
);
const game = readFileSync(new URL("../lib/game.ts", import.meta.url), "utf8");

test("chat messages are sanitized, attributed, synchronized, and excluded from the Event Log", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CHAT01", "bo1", [player, opponent]);
  const originalVersion = match.version;
  const originalLogLength = match.log.length;

  const next = addChatMessage(match, player.id, "  Hello\n\tBrawlers!  ", 1234);
  assert.equal(match.version, originalVersion, "the source state remains immutable");
  assert.equal(match.log.length, originalLogLength);
  assert.equal(next.version, originalVersion + 1);
  assert.equal(chatEntries(next).length, 1);
  assert.deepEqual(chatEntries(next)[0], {
    id: chatEntries(next)[0].id,
    at: 1234,
    kind: "chat",
    message: "Hello Brawlers!",
    playerId: player.id,
    author: player.name,
  });
  assert.equal(eventLogEntries(next).length, originalLogLength);
});

test("chat validation rejects empty messages and caps the payload", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CHAT02", "bo1", [player, opponent]);

  assert.throws(() => addChatMessage(match, player.id, " \n\t "), /Enter a chat message/);
  assert.equal(normalizeChatMessage("x".repeat(CHAT_MESSAGE_LIMIT + 20)).length, CHAT_MESSAGE_LIMIT);
});

test("communication uses independent anchored utility windows and the shared card timeline", () => {
  assert.ok(layer.includes('title="Event Log" side="left"'));
  assert.ok(layer.includes('title="Chat" side="right"'));
  assert.ok(layer.includes('narrow&&eventOpen&&chatOpen'));
  assert.ok(layer.includes('cardTimelineEntries(communication.match)'));
  assert.ok(layer.includes('<CardToken card={entry.card}/>'));
  assert.ok(layer.includes('positions.current[view]'));
  assert.ok(layer.includes('aria-pressed={view===mode}'));
  assert.doesNotMatch(layer, /EVENT_FILTERS|styles\.eventDock|cardEventActor|matchTimeLabel/);
  assert.ok(css.includes('background:#3295ed;left:0'));
  assert.ok(css.includes('background:#ed414f;left:auto;right:0'));
  assert.ok(css.includes('80%,transparent'));
  assert.ok(css.includes('@media(max-width:760px)'));
  const panel = readFileSync("components/application/LobbyChatPanel.jsx", "utf8");
  assert.ok(panel.includes('aria-label="Chat message"'));
  assert.ok(panel.includes('maxLength={240}'));
  assert.doesNotMatch(panel, /System messages only/);
  const window = readFileSync("components/game-screen-v2/GameplayUtilityWindow.tsx", "utf8");
  assert.ok(window.includes('setPointerCapture'));
  assert.ok(window.includes('localStorage'));
});

test("Event Log timestamps use elapsed match time instead of local or server wall time", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CLOCK01", "bo1", [player, opponent]);
  match.log[0].at = 1_000_000;
  assert.equal(matchTimeLabel(match, 1_000_000), "00:00");
  assert.equal(matchTimeLabel(match, 1_065_000), "01:05");
  assert.equal(matchTimeLabel(match, 4_661_000), "1:01:01");
  assert.equal(matchTimeLabel(match, 500_000), "00:00", "clock-domain skew cannot create negative match time");
});

test("discard choices stay on the hand and Action HUD instead of the modal queue", () => {
  const hud = readFileSync(new URL("../components/game-screen-v2/MatchHudLayer.tsx", import.meta.url), "utf8");
  const hand = readFileSync(new URL("../components/game-screen-v2/CardHandLayer.tsx", import.meta.url), "utf8");
  const decisionState = readFileSync(new URL("../components/game-screen-v2/decisionSessionState.ts", import.meta.url), "utf8");
  const runtime = readFileSync(new URL("../components/game-screen-v2/GameplayRuntime.tsx", import.meta.url), "utf8");
  assert.match(hud, /handChoiceActionLabel\(discardRequirement, selectedDiscardCardIds.length\)/);
  assert.match(hand, /actionMode === "discard"[\s\S]*onDiscardCardSelect/);
  assert.match(decisionState, /independentHandField/);
  assert.match(decisionState, /own\.filter\(f=>f!==native\)/);
  assert.doesNotMatch(runtime, /MatchDecisionLayer/);
});

test("the card timeline keeps structured card plays and effects in chronological log order", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CARD01", "bo1", [player, opponent]);
  const card = player.hand[0];
  match.log = [
    { id: "noise", at: 10, kind: "game", message: "Dan passed priority." },
    { id: "play", at: 20, kind: "game", message: "played", cardCatalogId: card.catalogId, cardInstanceId: card.id, cardEvent: "played", playerId: player.id },
    { id: "effect", at: 30, kind: "game", message: "resolved", cardCatalogId: card.catalogId, cardInstanceId: card.id, cardEvent: "effect", playerId: player.id },
  ];

  const entries = cardEventLogEntries(match);
  assert.deepEqual(entries.map((entry) => [entry.id, entry.card.id, entry.cardEvent, entry.playerId]), [
    ["play", card.id, "played", player.id],
    ["effect", card.id, "effect", player.id],
  ]);
});

test("saved legacy matches derive card plays and resolutions without showing unrelated events", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("CARD02", "bo1", [player, opponent]);
  const card = player.hand[0];
  match.log = [
    { id: "play", at: 10, kind: "game", message: `${player.name} added ${card.name} to the batch for 2 Energy.` },
    { id: "pass", at: 20, kind: "game", message: `${opponent.name} passed priority.` },
    { id: "effect", at: 30, kind: "game", message: `${card.name} finished resolving its typed rule program.` },
  ];

  const entries = cardEventLogEntries(match);
  assert.deepEqual(entries.map((entry) => entry.cardEvent), ["played", "effect"]);
  assert.ok(entries.every((entry) => entry.playerId === player.id));
});

test("paid, free, revealed, and Flip plays record structured card identities", () => {
  assert.match(game, /function commitCardPlayMutable/);
  assert.ok(game.includes('played, "played", request.controllerId, effectInteraction(state,batchObject,"pending")'));
  assert.match(game, /type: "card-play"[\s\S]*sourceCards: \[played\]/);
  assert.match(game, /finished resolving its typed rule program[\s\S]*pending\.card, "effect", pending\.controllerId/);
  assert.match(game, /request\.origin === "damage"/);
});

test("match chat uses lobby history outside the game command stream", () => {
  const communication = readFileSync("components/game-screen-v2/MatchCommunicationLayer.tsx", "utf8");
  assert.ok(communication.includes('<LobbyChatPanel training={training}'));
  assert.doesNotMatch(communication, /"\/api\/game"/);
});

test("closed gameplay chat stays hidden until its drawer opens", () => {
  const source = readFileSync("components/game-screen-v2/MatchCommunicationLayer.tsx", "utf8");
  assert.ok(source.includes("{chatOpen&&<GameplayUtilityWindow"));
  assert.ok(source.includes("{eventOpen&&<GameplayUtilityWindow"));
  assert.doesNotMatch(source, /chatHandle|eventToggle/);
});

test("replaying the same card creates separate historical effect instances", () => {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("HIST01", "bo1", [player, opponent]);
  const card = player.hand[0];
  const base = { kind: "game" as const, message: "Played", playerId: player.id, cardCatalogId: card.catalogId, cardInstanceId: card.id };
  match.log = [
    { ...base, id: "play-1", at: 10, cardEvent: "played", interaction: { effectId: "fx-1", source: card, targets: [], status: "pending" } },
    { ...base, id: "play-2", at: 20, cardEvent: "played", interaction: { effectId: "fx-2", source: card, targets: [], status: "pending" } },
    { ...base, id: "resolved-1", at: 30, cardEvent: "effect", interaction: { effectId: "fx-1", source: card, targets: [], status: "resolved" } },
  ];
  const entries = cardTimelineEntries(match);
  assert.deepEqual(entries.map(e=>[e.id,e.interaction?.effectId,e.interaction?.status]), [["play-1","fx-1","resolved"],["play-2","fx-2","pending"]]);
});
