import {
  BAKUGAN,
  CARDS,
  STARTER_DECKS,
  makePlayer,
  validateDeck,
  deckIsLegalForFormat,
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
import { DEFAULT_META, deckAllowedInMeta, metaAllowsCatalogId, type LobbyMeta } from "./meta-formats";
import { replaceLobbyDeck, seriesMatchOptionsLocked, setLobbyReady } from "./lobby";
import type { GameCommand } from "./engine/types";

type TrainingMatchState = MatchState & {
  trainingAiDeck?: DeckRecord;
  trainingAiDeckPool?: DeckRecord[];
  trainingPlayerDeck?: DeckRecord;
};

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

/** Choose a usable local player loadout without writing to the saved deck collection. */
export function selectTrainingPlayerDeck(
  preferred: DeckRecord | null | undefined,
  saved: readonly DeckRecord[],
  opponent: DeckRecord,
): DeckRecord {
  const legal = (deck: DeckRecord | null | undefined): deck is DeckRecord =>
    Boolean(deck && deckIsLegalForFormat(deck, "standard"));
  if (legal(preferred)) return preferred;
  const savedDeck = saved.find(legal);
  if (savedDeck) return savedDeck;
  const practice = STARTER_DECKS.find((deck) => legal(deck) && deckAllowedInMeta(DEFAULT_META, deck))
    ?? (legal(opponent) && deckAllowedInMeta(DEFAULT_META, opponent) ? opponent : undefined);
  if (!practice) throw new Error("No legal local practice deck is available.");
  return {
    ...cloneDeck(practice),
    id: `training-practice:${practice.id}`,
    name: `${practice.name} (Practice)`,
    format: "standard",
    visibility: "Private",
    creator: undefined,
    publishedAt: undefined,
  };
}

/** A temporary practice deck travels with its lobby, not the player's account or collection. */
export function trainingPlayerDeckForLobby(state: MatchState | null | undefined): DeckRecord | undefined {
  if (!state || lobbyConfig(state).mode !== "training") return undefined;
  const deck = (state as TrainingMatchState).trainingPlayerDeck;
  return deck ? cloneDeck(deck) : undefined;
}

function singletonTrainingDeck(base: DeckRecord, meta: LobbyMeta): DeckRecord {
  const teamFactions = new Set(
    base.bakuganIds
      .map((id) => BAKUGAN.find((bakugan) => bakugan.id === id)?.faction)
      .filter((value): value is NonNullable<typeof value> => Boolean(value)),
  );
  const identities = new Set<string>();
  const cardIds: string[] = [];
  for (const card of CARDS) {
    if (card.type === "Character" || !metaAllowsCatalogId(meta, card.catalogId)) continue;
    const factions = card.factions?.length ? card.factions : [card.faction];
    if (!factions.some((faction) => teamFactions.has(faction))) continue;
    const constructionIdentity = (card as typeof card & { constructionIdentity?: string }).constructionIdentity
      ?? `${card.name}|${card.effect}`;
    if (identities.has(constructionIdentity)) continue;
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
) {
  if (format === "singleton") {
    if (selectedDeck.format === "singleton" && validateDeck(selectedDeck).isLegal) return cloneDeck(selectedDeck);
    return singletonTrainingDeck(selectedDeck, meta);
  }
  return cloneDeck(selectedDeck);
}

function availableTrainingAiDecks(input: MatchState) {
  const configured = input as TrainingMatchState;
  const pool = configured.trainingAiDeckPool?.length
    ? configured.trainingAiDeckPool
    : configured.trainingAiDeck
      ? [configured.trainingAiDeck]
      : [STARTER_DECKS[1]];
  return pool.map(cloneDeck);
}

function chooseTrainingAiDeck(input: MatchState) {
  const meta = lobbyConfig(input).meta;
  return selectAiDeckForMeta(availableTrainingAiDecks(input), meta)
    ?? (input as TrainingMatchState).trainingAiDeck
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
  const human = tagLobbyPlayerDeck(makePlayer(playerId, playerName, normalizedDeck), normalizedDeck);
  const trainingAiDeck = cloneDeck(selectedAiDeck);
  const aiDeck = trainingOpponentDeck(initialRulesFormat, trainingAiDeck, DEFAULT_META);
  const bot = tagLobbyPlayerDeck(makePlayer("training-bot", "Mira Nova • Training AI", aiDeck), aiDeck);
  bot.ready = true;
  const state = createMatch(code, structure, [human, bot]);
  const trainingState = state as TrainingMatchState;
  trainingState.trainingPlayerDeck = cloneDeck(normalizedDeck);
  trainingState.trainingAiDeck = trainingAiDeck;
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
  const configured = state as TrainingMatchState;
  configured.trainingAiDeck = cloneDeck(selectedAiDeck);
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
  (input as TrainingMatchState).trainingAiDeck = cloneDeck(selectedAiDeck);
  const deck = trainingOpponentDeck(requiredDeckFormat(config.rulesFormat), selectedAiDeck, config.meta);
  const replacement = tagLobbyPlayerDeck(makePlayer(bot.id, bot.name, deck), deck);
  return [
    { type: "UPDATE_LOBBY_DECK", player: replacement },
    { type: "SET_LOBBY_READY", ready: true },
  ];
}
