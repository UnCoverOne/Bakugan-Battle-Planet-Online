import { RANKED_META, isLobbyMeta, META_DEFINITIONS, META_SET_CODES, orderedMetaSets, type LobbyMeta, type MetaSetCode } from "./meta-formats";
import type { DeckRestriction } from "./deck-validation";

export const RANKED_STARTING_BP = 1_000;
export const RANKED_ELO_K = 24;
export const RANKED_DEFAULT_DECK_SIZE = 40;
export const RANKED_DEFAULT_COPY_LIMIT = 3;
export const RANKED_MAX_COPY_LIMIT = 200;
export const RANKED_MIN_DECK_SIZE = 1;
export const RANKED_MAX_DECK_SIZE = 200;

export type BrawlerRank = "Bronze" | "Silver" | "Gold" | "Diamond" | "Awesome Brawler";

export type RankedRuleset = {
  version: number;
  deckSize: number;
  /** Optional only for persisted rulesets created before these settings existed. */
  meta?: LobbyMeta;
  enabledSets?: MetaSetCode[];
  copyLimit?: number;
  restrictions: DeckRestriction[];
  publishedAt: number;
  publishedBy?: string;
};

export function rankedMeta(ruleset: Pick<RankedRuleset, "meta">): LobbyMeta {
  return ruleset.meta === undefined || ruleset.meta === "competitive" ? RANKED_META : isLobbyMeta(ruleset.meta) ? ruleset.meta : RANKED_META;
}

export function rankedEnabledSets(ruleset: Pick<RankedRuleset, "meta" | "enabledSets">): MetaSetCode[] {
  if (Array.isArray(ruleset.enabledSets)) return orderedMetaSets(ruleset.enabledSets);
  const legacy = ruleset.meta && isLobbyMeta(ruleset.meta) && !["competitive","custom"].includes(ruleset.meta) ? ruleset.meta : "battle-planet";
  const sets = META_DEFINITIONS[legacy].allowedSets;
  return sets === "all" ? [...META_SET_CODES] : orderedMetaSets(sets);
}

export function rankedCopyLimit(ruleset: Pick<RankedRuleset, "copyLimit">): number {
  const limit = ruleset.copyLimit;
  return typeof limit === "number" && Number.isInteger(limit) && limit >= 1 && limit <= RANKED_MAX_COPY_LIMIT ? limit : RANKED_DEFAULT_COPY_LIMIT;
}

export type RankedSettlement = {
  seriesId: string;
  winnerUserId: string;
  loserUserId: string;
  winnerBefore: number;
  loserBefore: number;
  transfer: number;
  winnerAfter: number;
  loserAfter: number;
  settledAt: number;
};

export function rankForBp(bp: number): BrawlerRank {
  if (bp >= 1_600) return "Awesome Brawler";
  if (bp >= 1_400) return "Diamond";
  if (bp >= 1_200) return "Gold";
  if (bp >= 1_000) return "Silver";
  return "Bronze";
}

export function rankProgress(bp: number) {
  const floor = bp >= 1_600 ? 1_600 : bp >= 1_400 ? 1_400 : bp >= 1_200 ? 1_200 : bp >= 1_000 ? 1_000 : 800;
  return {
    rank: rankForBp(bp),
    current: Math.max(0, bp - floor),
    interval: 200,
    nextRankAt: bp >= 1_600 ? null : floor + 200,
  };
}

export function expectedScore(rating: number, opponentRating: number) {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

/** Calculates one integer BP transfer, then applies that exact value to both players. */
export function eloTransfer(winnerRating: number, loserRating: number, k = RANKED_ELO_K) {
  const transfer = Math.max(1, Math.round(k * (1 - expectedScore(winnerRating, loserRating))));
  return {
    transfer,
    winnerAfter: winnerRating + transfer,
    loserAfter: loserRating - transfer,
  };
}

