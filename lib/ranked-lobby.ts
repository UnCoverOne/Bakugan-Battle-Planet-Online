import {
  CARD_BY_ID,
  canonicalDeckRecord,
  canonicalSelectionForFormat,
  makeCanonicalPlayerWithRestrictions,
  refreshLockedPlayerForRound,
  type CanonicalPlayerSelection,
  type DeckRecord,
} from "./data";
import { deckConstructionIdentity, type DeckRestriction } from "./deck-validation";
import { cloneMatch, prepareNextSeriesGameLobby, type MatchState, type PlayerState } from "./game";
import { applyLobbyConfig, tagLobbyPlayerDeck } from "./lobby-config";
import { deckAllowedInMeta, RANKED_META, type MetaSetCode, type LobbyMeta } from "./meta-formats";
import { RANKED_DEFAULT_DECK_SIZE, rankedCopyLimit, rankedMeta, rankedEnabledSets, type RankedSettlement } from "./ranked";

export type RankedStage = "deck-lock" | "ban" | "select" | "ready" | "playing" | "complete";

export type RankedDeckSnapshot = DeckRecord & {
  submittedAt: number;
  /** Server-side immutable roster; omitted from seat projections. */
  lockedPlayer?: PlayerState;
};

export type RankedPlayerSeries = {
  userId: string;
  displayName: string;
  decks: RankedDeckSnapshot[];
  bannedDeckId?: string;
  selectedDeckId?: string;
  wonDeckIds: string[];
};

export type RankedSeriesState = {
  rulesetVersion: number;
  deckSize: number;
  copyLimit?: number;
  meta?: LobbyMeta;
  enabledSets?: MetaSetCode[];
  restrictions: DeckRestriction[];
  stage: RankedStage;
  players: Record<string, RankedPlayerSeries>;
  currentDeckIds: Record<string, string>;
  settlement?: RankedSettlement;
};

export type RankedMatchState = MatchState & { ranked?: RankedSeriesState };

export function rankedSeries(state: MatchState) {
  return (state as RankedMatchState).ranked;
}

function cleanSubmission(selection: CanonicalPlayerSelection, restrictions: readonly DeckRestriction[], deckSize: number, copyLimit: number, meta: LobbyMeta, enabledSets?: readonly MetaSetCode[]) {
  const competitiveSelection = canonicalSelectionForFormat(selection, "competitive");
  const lockedPlayer=makeCanonicalPlayerWithRestrictions(competitiveSelection, restrictions, deckSize, copyLimit);
  const deck = canonicalDeckRecord(competitiveSelection);
  if (!deckAllowedInMeta(meta, deck, enabledSets)) throw new Error("Deck is outside the Ranked Meta.");
  return { ...deck, submittedAt: Date.now(), lockedPlayer } satisfies RankedDeckSnapshot;
}

function validateThreeDecks(selections: CanonicalPlayerSelection[], restrictions: readonly DeckRestriction[], deckSize: number, copyLimit: number, meta: LobbyMeta, enabledSets?: readonly MetaSetCode[]) {
  if (selections.length !== 3) throw new Error("Select exactly three Competitive decks.");
  if (new Set(selections.map((selection) => selection.deck.id)).size !== 3) {
    throw new Error("Select three different saved decks.");
  }
  const fingerprints = selections.map((selection) => [
    [...selection.deck.bakuganIds].sort().join(","),
    [...selection.deck.coreIds].sort().join(","),
    selection.deck.cardIds.map(id => { const card = CARD_BY_ID.get(id); return card ? deckConstructionIdentity(card) : id; }).sort().join(","),
  ].join("|"));
  if (new Set(fingerprints).size !== 3) throw new Error("Select three different deck lists, not duplicate copies of one deck.");
  return selections.map((selection) => cleanSubmission(selection, restrictions, deckSize, copyLimit, meta, enabledSets));
}

export function initializeRankedLobby(
  input: MatchState,
  playerId: string,
  userId: string,
  displayName: string,
  selections: CanonicalPlayerSelection[],
  rulesetVersion: number,
  restrictions: readonly DeckRestriction[],
  deckSize = RANKED_DEFAULT_DECK_SIZE,
  copyLimit = rankedCopyLimit({}),
  meta = RANKED_META,
  enabledSets = rankedEnabledSets({meta}),
) {
  const state = cloneMatch(input) as RankedMatchState;
  applyLobbyConfig(state, { mode: "ranked", rulesFormat: "competitive", meta, enabledSets });
  state.format = "bo3";
  state.ranked = {
    rulesetVersion,
    deckSize,
    copyLimit,
    meta,
    enabledSets,
    restrictions: restrictions.map((restriction) => ({ ...restriction })),
    stage: "deck-lock",
    players: {
      [playerId]: { userId, displayName, decks: selections.length ? validateThreeDecks(selections, restrictions, deckSize, copyLimit, meta, enabledSets) : [], wonDeckIds: [] },
    },
    currentDeckIds: {},
  };
  return state;
}

export function joinRankedLobby(
  input: MatchState,
  playerId: string,
  userId: string,
  displayName: string,
  selections: CanonicalPlayerSelection[],
  legacyRestrictions: readonly DeckRestriction[],
) {
  // Retain historical command shape, but only the locked snapshot is authoritative.
  void legacyRestrictions;
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked) throw new Error("This is not a Ranked lobby.");
  if (Object.values(ranked.players).some((player) => player.userId === userId)) throw new Error("An account cannot occupy both Ranked seats.");
  ranked.players[playerId] = { userId, displayName, decks: selections.length ? validateThreeDecks(selections, ranked.restrictions, ranked.deckSize ?? RANKED_DEFAULT_DECK_SIZE, rankedCopyLimit(ranked), rankedMeta(ranked), rankedEnabledSets(ranked)) : [], wonDeckIds: [] };
  ranked.stage = Object.values(ranked.players).length === 2 && Object.values(ranked.players).every((player) => player.decks.length === 3) ? "ban" : "deck-lock";
  return state;
}

/** Each Ranked roster is locked in the lobby before the ban phase. */
export function submitRankedRoster(input: MatchState, playerId: string, selections: CanonicalPlayerSelection[]) {
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked || state.phase !== "lobby" || ranked.stage !== "deck-lock") throw new Error("Ranked rosters cannot be submitted now.");
  const player = ranked.players[playerId];
  if (!player) throw new Error("Unknown Ranked seat.");
  if (player.decks.length) throw new Error("This Ranked roster is already locked.");
  if (selections.some((selection) => selection.playerId !== playerId)) throw new Error("You can only submit your own Ranked decks.");
  player.decks = validateThreeDecks(selections, ranked.restrictions, ranked.deckSize ?? RANKED_DEFAULT_DECK_SIZE, rankedCopyLimit(ranked), rankedMeta(ranked), rankedEnabledSets(ranked));
  if (Object.values(ranked.players).length === 2 && Object.values(ranked.players).every((candidate) => candidate.decks.length === 3)) ranked.stage = "ban";
  state.version += 1;
  state.log.push({ id: `${Date.now()}-ranked-roster-${state.version}`, at: Date.now(), kind: "system", message: `${state.players.find((seat) => seat.id === playerId)?.name ?? "Brawler"} locked a Ranked roster.` });
  return state;
}

export function rankedAccountId(state: MatchState, playerId: string) {
  return rankedSeries(state)?.players[playerId]?.userId ?? "";
}

export function submitRankedBan(input: MatchState, playerId: string, opponentDeckId: string) {
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked || ranked.stage !== "ban") throw new Error("Deck bans are not available now.");
  const actor = ranked.players[playerId];
  if (!actor) throw new Error("Unknown Ranked player.");
  const opponent = Object.entries(ranked.players).find(([id]) => id !== playerId)?.[1];
  if (!opponent?.decks.some((deck) => deck.id === opponentDeckId)) throw new Error("Choose one of the opponent's submitted decks.");
  if (actor.bannedDeckId) throw new Error("Your deck ban is already locked.");
  actor.bannedDeckId = opponentDeckId;
  if (Object.values(ranked.players).length === 2 && Object.values(ranked.players).every((player) => player.bannedDeckId)) ranked.stage = "select";
  state.version += 1;
  return state;
}

function opponentBan(ranked: RankedSeriesState, playerId: string) {
  return Object.entries(ranked.players).find(([id]) => id !== playerId)?.[1].bannedDeckId;
}

export function eligibleRankedDecks(state: MatchState, playerId: string) {
  const ranked = rankedSeries(state);
  const player = ranked?.players[playerId];
  if (!ranked || !player) return [];
  const banned = opponentBan(ranked, playerId);
  return player.decks.filter((deck) => deck.id !== banned && !player.wonDeckIds.includes(deck.id));
}

function replaceRankedPlayer(state: RankedMatchState, playerId: string, deck: RankedDeckSnapshot, restrictions: readonly DeckRestriction[], deckSize: number, copyLimit: number, meta: LobbyMeta, enabledSets?: readonly MetaSetCode[]) {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index < 0) throw new Error("Unknown Ranked seat.");
  const previous = state.players[index];
  const competitiveSelection = canonicalSelectionForFormat({
    playerId,
    name: previous.name,
    deck,
  }, "competitive");
  if (!deck.lockedPlayer && !deckAllowedInMeta(meta, deck, enabledSets)) throw new Error("Deck is outside the Ranked Meta.");
  const replacement = tagLobbyPlayerDeck(
    deck.lockedPlayer ? refreshLockedPlayerForRound(deck.lockedPlayer,previous.name) : makeCanonicalPlayerWithRestrictions(competitiveSelection, restrictions, deckSize, copyLimit),
    competitiveSelection.deck,
  );
  replacement.connected = previous.connected;
  replacement.lastSeen = previous.lastSeen;
  replacement.ready = false;
  state.players[index] = replacement;
}

export function selectRankedDeck(
  input: MatchState,
  playerId: string,
  deckId: string,
  legacyRestrictions: readonly DeckRestriction[],
) {
  // Retain historical command shape, but only the locked snapshot is authoritative.
  void legacyRestrictions;
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked || ranked.stage !== "select") throw new Error("Round deck selection is not available now.");
  const player = ranked.players[playerId];
  const deck = eligibleRankedDecks(state, playerId).find((candidate) => candidate.id === deckId);
  if (!player || !deck) throw new Error("Choose an unbanned deck that has not already won.");
  if (player.selectedDeckId) throw new Error("Your round deck is already locked.");
  player.selectedDeckId = deckId;
  state.version += 1;
  if (Object.values(ranked.players).length !== 2 || !Object.values(ranked.players).every((candidate) => candidate.selectedDeckId)) return state;

  for (const [seatId, seriesPlayer] of Object.entries(ranked.players)) {
    const selected = seriesPlayer.decks.find((candidate) => candidate.id === seriesPlayer.selectedDeckId)!;
    replaceRankedPlayer(state, seatId, selected, ranked.restrictions, ranked.deckSize ?? RANKED_DEFAULT_DECK_SIZE, rankedCopyLimit(ranked), rankedMeta(ranked), rankedEnabledSets(ranked));
    ranked.currentDeckIds[seatId] = selected.id;
  }
  if (Object.values(state.series ?? {}).some((wins) => wins > 0)) {
    ranked.stage = "ready";
    return prepareNextSeriesGameLobby(state) as RankedMatchState;
  }
  ranked.stage = "ready";
  return state;
}

export function beginRankedIntermission(input: MatchState) {
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked || state.phase !== "result") throw new Error("The Ranked round is not complete.");
  const needed = 2;
  if (Math.max(...Object.values(state.series)) >= needed) {
    ranked.stage = "complete";
    return state;
  }
  const winningPlayerId = state.winner;
  const winningDeckId = winningPlayerId ? ranked.currentDeckIds[winningPlayerId] : undefined;
  const winner = winningPlayerId ? ranked.players[winningPlayerId] : undefined;
  if (winningDeckId && winner && !winner.wonDeckIds.includes(winningDeckId)) winner.wonDeckIds.push(winningDeckId);
  for (const player of Object.values(ranked.players)) delete player.selectedDeckId;
  for (const player of state.players) player.ready = false;
  ranked.stage = "select";
  state.phase = "lobby";
  state.stepLabel = `Game ${state.gameNumber + 1} • Ranked deck selection`;
  state.priority = state.players[0]?.id ?? "";
  state.version += 1;
  return state;
}

export function hideRankedDeckLists(input: MatchState, viewerPlayerId: string) {
  const state = cloneMatch(input) as RankedMatchState;
  const ranked = state.ranked;
  if (!ranked) return state;
  for (const [playerId, player] of Object.entries(ranked.players)) {
    // Never expose stored hand order or physical card instance IDs.
    player.decks = player.decks.map(({lockedPlayer,...deck}) => { void lockedPlayer; return playerId===viewerPlayerId?deck:{...deck,cardIds:[]}; });
    if (playerId === viewerPlayerId) continue;
    if (ranked.stage === "ban") delete player.bannedDeckId;
    if (ranked.stage === "select") delete player.selectedDeckId;
  }
  return state;
}

export function rankedSeriesScore(state: MatchState) {
  return state.players.map((player) => state.series[player.id] ?? 0).join("–");
}
