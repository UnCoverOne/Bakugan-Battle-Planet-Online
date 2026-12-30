import type { MatchState, PlayerState } from "./game";
import { DEFAULT_META, RANKED_META, isLobbyMeta, normalizeMeta, type MetaSetCode, type LobbyMeta } from "./meta-formats";

export type LobbyMode = "training" | "casual" | "ranked";
export type LobbyRulesFormat = "standard" | "singleton" | "competitive";
export type { LobbyMeta } from "./meta-formats";
export type LobbyDeckFormat = "standard" | "singleton" | "competitive";

export type LobbyConfig = {
  mode: LobbyMode;
  rulesFormat: LobbyRulesFormat;
  meta: LobbyMeta;
  enabledSets?: MetaSetCode[];
};

type ConfiguredMatch = MatchState & {
  lobbyMode?: LobbyMode;
  lobbyRulesFormat?: LobbyRulesFormat;
  lobbyMeta?: LobbyMeta;
  lobbyEnabledSets?: MetaSetCode[];
};

type ConfiguredPlayer = PlayerState & {
  lobbyDeckFormat?: LobbyDeckFormat;
  lobbyDeckName?: string;
  lobbyDeckChosen?: boolean;
};

const validMode = (value: unknown): value is LobbyMode =>
  value === "training" || value === "casual" || value === "ranked";

const validRulesFormat = (value: unknown): value is LobbyRulesFormat =>
  value === "standard" || value === "singleton" || value === "competitive";

export function lobbyConfig(state: MatchState): LobbyConfig {
  const configured = state as ConfiguredMatch;
  return {
    mode: validMode(configured.lobbyMode) ? configured.lobbyMode : "casual",
    rulesFormat: validRulesFormat(configured.lobbyRulesFormat) ? configured.lobbyRulesFormat : "standard",
    meta: isLobbyMeta(configured.lobbyMeta) ? normalizeMeta(configured.lobbyMeta) : configured.lobbyMode === "ranked" ? RANKED_META : DEFAULT_META,
    ...(configured.lobbyEnabledSets ? {enabledSets: configured.lobbyEnabledSets} : {}),
  };
}

export function applyLobbyConfig(state: MatchState, config: LobbyConfig) {
  const configured = state as ConfiguredMatch;
  configured.lobbyMode = config.mode;
  configured.lobbyRulesFormat = config.rulesFormat;
  configured.lobbyMeta = normalizeMeta(config.meta);
  configured.lobbyEnabledSets = config.enabledSets;
  return state;
}

export function requiredDeckFormat(rulesFormat: LobbyRulesFormat): LobbyDeckFormat {
  return rulesFormat === "singleton" ? "singleton" : rulesFormat === "competitive" ? "competitive" : "standard";
}

export function tagLobbyPlayerDeck<T extends PlayerState>(
  player: T,
  deck: { format?: LobbyDeckFormat; name?: string },
  chosen = true,
): T {
  const configured = player as T & ConfiguredPlayer;
  configured.lobbyDeckFormat = deck.format === "singleton" || deck.format === "competitive" ? deck.format : "standard";
  configured.lobbyDeckName = typeof deck.name === "string" ? deck.name : "";
  configured.lobbyDeckChosen = chosen;
  return player;
}

export function playerLobbyDeckFormat(player: PlayerState): LobbyDeckFormat {
  const format = (player as ConfiguredPlayer).lobbyDeckFormat;
  return format === "singleton" || format === "competitive" ? format : "standard";
}

export function playerHasChosenLobbyDeck(player: PlayerState) {
  return (player as ConfiguredPlayer).lobbyDeckChosen !== false;
}

export function playerLobbyDeckName(player: PlayerState) {
  return playerHasChosenLobbyDeck(player) ? (player as ConfiguredPlayer).lobbyDeckName ?? "" : "";
}
