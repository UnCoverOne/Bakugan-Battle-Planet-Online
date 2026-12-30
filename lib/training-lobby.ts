import { AI_IDENTITY } from "./ai-identity";
import {
  BAKUGAN,
  CARDS,
  STARTER_DECKS,
  makePlayer,
  validateDeck,
  type DeckRecord,
} from "./data";
import { selectAiDeckForMeta } from "./ai-meta-selection";
import { createMatch, type MatchState } from "./game";
import {
  applyLobbyConfig,
  lobbyConfig,
  requiredDeckFormat,
  tagLobbyPlayerDeck,
  type LobbyDeckFormat,
} from "./lobby-config";
import { DEFAULT_META, metaAllowsCatalogId, type LobbyMeta, type MetaSetCode } from "./meta-formats";
import { replaceLobbyDeck, seriesMatchOptionsLocked, setLobbyReady } from "./lobby";
import type { GameCommand } from "./engine/types";

function cloneDeck(deck: DeckRecord): DeckRecord {
  return {
    ...deck,
    factions: [...deck.factions],
    bakuganIds: [...deck.bakuganIds],
    coreIds: [...deck.coreIds],
    cardIds: [...deck.cardIds],
    tags: [...(deck.tags ?? [])],
  };
}

function singletonTrainingDeck(base: DeckRecord, meta: LobbyMeta, enabledSets?: readonly MetaSetCode[], restrictions: readonly import("./deck-validation").DeckRestriction[] = []): DeckRecord {
  const teamFactions = new Set(
    base.bakuganIds
      .map((id) => BAKUGAN.find((bakugan) => bakugan.id === id)?.faction)
      .filter((value): value is NonNullable<typeof value> => Boolean(value)),
  );
  const identities = new Set<string>();
  const cardIds: string[] = [];
  for (const card of CARDS) {
    if (card.type === "Character" || !metaAllowsCatalogId(meta, card.catalogId, enabledSets)) continue;
    const factions = card.factions?.length ? card.factions : [card.faction];
    if (!factions.some((faction) => teamFactions.has(faction))) continue;
    const constructionIdentity = (card as typeof card & { constructionIdentity?: string }).constructionIdentity
      ?? `${card.name}|${card.effect}`;
    if (identities.has(constructionIdentity) || (meta==="competitive" && restrictions.some(r=>r.constructionIdentity===constructionIdentity&&r.limit===0))) continue;
    identities.add(constructionIdentity);
    cardIds.push(card.catalogId);
    if (cardIds.length === 40) break;
  }
  const deck: DeckRecord = {
    ...cloneDeck(base),
    id: `${base.id}-singleton-training`,
    name: `${base.name} • Singleton Training`,
    cardIds,
    format: "singleton",
    visibility: "Private",
    updatedAt: new Date().toISOString(),
  };
  const report = validateDeck(deck);
  if (!report.isLegal) throw new Error(`Training AI could not build a Singleton deck. ${report.issues.map((issue) => issue.message).join(" ")}`);
  return deck;
}

export function trainingOpponentDeck(
  format: LobbyDeckFormat,
  selectedDeck: DeckRecord = STARTER_DECKS[1],
  meta: LobbyMeta = DEFAULT_META,
  enabledSets?: readonly MetaSetCode[],
  restrictions?: readonly import("./deck-validation").DeckRestriction[],
) {
  if (format === "singleton") {
    if (selectedDeck.format === "singleton" && validateDeck(selectedDeck).isLegal) return cloneDeck(selectedDeck);
    return singletonTrainingDeck(selectedDeck, meta, enabledSets, restrictions);
  }
  return cloneDeck(selectedDeck);
}

function availableTrainingAiDecks(input: MatchState) {
  const configured = input;
  const pool = configured.trainingAiDeckPool?.length
    ? configured.trainingAiDeckPool
    : configured.trainingAiDeckRecord
      ? [configured.trainingAiDeckRecord]
      : [STARTER_DECKS[1]];
  return pool.map(cloneDeck);
}

function chooseTrainingAiDeck(input: MatchState) {
  const meta = lobbyConfig(input).meta;
  return selectAiDeckForMeta(availableTrainingAiDecks(input), meta)
    ?? (input).trainingAiDeckRecord
    ?? STARTER_DECKS[1];
}

export function createTrainingLobbyState(
  code: string,
  structure: "bo1" | "bo3",
  playerId: string,
  playerName: string,
  playerDeck: DeckRecord,
  selectedAiDeck: DeckRecord = STARTER_DECKS[1],
  availableAiDecks: readonly DeckRecord[] = [selectedAiDeck],
): MatchState {
  // Training uses Standard construction even when a saved deck is marked Competitive.
  const normalizedDeck = { ...playerDeck, format: "standard" as const };
  const initialRulesFormat = "standard";
  // An engine-valid temporary deck occupies the seat; the player must explicitly choose a deck in the lobby.
  const human = tagLobbyPlayerDeck(makePlayer(playerId, playerName, normalizedDeck), normalizedDeck, false);
  const trainingAiDeck = cloneDeck(selectedAiDeck);
  const aiDeck = trainingOpponentDeck(initialRulesFormat, trainingAiDeck, DEFAULT_META);
  const bot = tagLobbyPlayerDeck(makePlayer("training-bot", AI_IDENTITY.name, aiDeck), aiDeck);
  bot.ready = true;
  const state = createMatch(code, structure, [human, bot]);
  const trainingState = state;
  trainingState.trainingAiDeckRecord = trainingAiDeck;
  trainingState.trainingAiDeckPool = availableAiDecks.map(cloneDeck);
  applyLobbyConfig(state, {
    mode: "training",
    rulesFormat: initialRulesFormat,
    meta: DEFAULT_META,
  });
  return state;
}

export function syncTrainingBotForLobby(input: MatchState) {
  const config = lobbyConfig(input);
  if (config.mode !== "training" || input.phase !== "lobby") return input;
  const bot = input.players.find((player) => player.id === "training-bot");
  if (!bot) return input;
  if (seriesMatchOptionsLocked(input)) {
    return bot.ready ? input : setLobbyReady(input, bot.id, true);
  }
  const deckFormat = requiredDeckFormat(config.rulesFormat);
  const selectedAiDeck = chooseTrainingAiDeck(input);
  const deck = trainingOpponentDeck(deckFormat, selectedAiDeck, config.meta);
  const replacement = tagLobbyPlayerDeck(makePlayer(bot.id, bot.name, deck), deck);
  let state = replaceLobbyDeck(input, bot.id, replacement);
  const configured = state;
  configured.trainingAiDeckRecord = cloneDeck(selectedAiDeck);
  configured.trainingAiDeckPool = availableTrainingAiDecks(input);
  state = setLobbyReady(state, bot.id, true);
  return state;
}

/** Commands used by the interactive Training lobby to keep replay deterministic. */
export function trainingBotLobbyCommands(input: MatchState): GameCommand[] {
  const config = lobbyConfig(input);
  if (config.mode !== "training" || input.phase !== "lobby") return [];
  const bot = input.players.find((player) => player.id === "training-bot");
  if (!bot) return [];
  if (seriesMatchOptionsLocked(input)) {
    return bot.ready ? [] : [{ type: "SET_LOBBY_READY", ready: true }];
  }
  const selectedAiDeck = chooseTrainingAiDeck(input);
  (input).trainingAiDeckRecord = cloneDeck(selectedAiDeck);
  const deck = trainingOpponentDeck(requiredDeckFormat(config.rulesFormat), selectedAiDeck, config.meta);
  const replacement = tagLobbyPlayerDeck(makePlayer(bot.id, bot.name, deck), deck);
  return [
    { type: "UPDATE_LOBBY_DECK", player: replacement },
    { type: "SET_LOBBY_READY", ready: true },
  ];
}
