import {
  BAKUGAN,
  CARD_BY_ID,
  CORES,
  deckIsLegal,
  type DeckRecord,
} from "./data";
import type { CoreType, Faction } from "./game";
import {
  ACHIEVEMENT_FACTIONS, MONO_MASTERY_FACTIONS, normalizeAchievementProgress,
  type MonoMasteryFaction, type MatchEvidenceBucket, type AchievementProgress,
} from "./achievement-state";
export * from "./achievement-state";

export function achievementDeckSignature(deck: DeckRecord) {
  return [
    deck.format ?? "standard",
    [...deck.bakuganIds].sort().join(","),
    [...deck.coreIds].sort().join(","),
    [...deck.cardIds].sort().join(","),
  ].join("|").toLowerCase();
}

const addUnique = (values: string[], value: string, limit: number) => {
  if (!value || values.includes(value)) return values;
  return [...values, value].slice(0, limit);
};

const addMany = (values: string[], additions: readonly string[], limit: number) =>
  [...new Set([...values, ...additions.filter(Boolean)])].slice(0, limit);

export function observeAchievementDecks(
  value: AchievementProgress | null | undefined,
  decks: readonly DeckRecord[],
): AchievementProgress {
  const progress = normalizeAchievementProgress(value);
  for (const deck of decks) {
    if (!deckIsLegal(deck)) continue;
    const format = deck.format ?? "standard";
    const signature = achievementDeckSignature(deck);
    if (format === "standard") {
      progress.standardDeckIds = addUnique(progress.standardDeckIds, deck.id, 100);
      progress.standardDeckSignatures = addUnique(progress.standardDeckSignatures, signature, 100);
      progress.characterCardIds = addMany(progress.characterCardIds, deck.bakuganIds, 300);
      const coreTypes = deck.coreIds.flatMap((id) => {
        const type = CORES.find((core) => core.id === id)?.type;
        return type ? [type] : [];
      });
      progress.coreTypes = addMany(progress.coreTypes, coreTypes, 5) as CoreType[];
      if (deck.visibility === "Public") {
        progress.publishedDeckIds = addUnique(progress.publishedDeckIds, deck.id, 100);
        progress.publishedDeckSignatures = addUnique(progress.publishedDeckSignatures, signature, 100);
      }
    } else if (format === "singleton") {
      progress.singletonDeckIds = addUnique(progress.singletonDeckIds, deck.id, 100);
      progress.singletonDeckSignatures = addUnique(progress.singletonDeckSignatures, signature, 100);
    } else if (format === "competitive") {
      progress.competitiveDeckIds = addUnique(progress.competitiveDeckIds, deck.id, 100);
      progress.competitiveDeckSignatures = addUnique(progress.competitiveDeckSignatures, signature, 100);
    }
  }
  return normalizeAchievementProgress(progress);
}

export type AchievementMatchEvidence = {
  id: string;
  result: string;
  mode?: "training" | "online" | "casual" | "ranked";
  format?: "bo1" | "bo3";
  opponentKey?: string;
};

export type TrainingEligibleAchievement = {
  id: string;
  metric: string;
};

const deckFactionIdentity = (deck: DeckRecord): Faction[] => {
  const factions = new Set<Faction>();
  for (const id of deck.cardIds) {
    const faction = CARD_BY_ID.get(id)?.faction;
    if (faction) factions.add(faction);
  }
  for (const id of deck.bakuganIds) {
    const faction = BAKUGAN.find((bakugan) => bakugan.id === id)?.faction;
    if (faction) factions.add(faction);
  }
  return [...factions];
};

const monoMetricForFaction = (faction: MonoMasteryFaction) => `mono${faction}Wins`;

const trainingContribution = (
  metric: string,
  won: boolean,
  format: "bo1" | "bo3" | undefined,
  factions: Faction[],
  monoFaction: MonoMasteryFaction | null,
): { contributes: boolean; values: string[] } => {
  if (metric === "matches") return { contributes: true, values: [] };
  if (metric === "wins") return { contributes: won, values: [] };
  if (metric === "bo1Wins") return { contributes: won && (format ?? "bo1") === "bo1", values: [] };
  if (metric === "bo3Wins") return { contributes: won && format === "bo3", values: [] };
  if (metric === "winningFactions") return { contributes: won && factions.length > 0, values: factions };
  if (monoFaction && metric === monoMetricForFaction(monoFaction)) {
    return { contributes: won, values: [] };
  }
  return { contributes: false, values: [] };
};

export function recordAchievementMatch(
  value: AchievementProgress | null | undefined,
  match: AchievementMatchEvidence,
  deck: DeckRecord | null | undefined,
  trainingEligibleAchievements: readonly TrainingEligibleAchievement[] = [],
): AchievementProgress {
  const progress = normalizeAchievementProgress(value);
  const id = String(match.id ?? "").trim().slice(0, 180);
  if (!id || progress.processedMatchIds.includes(id)) return progress;

  const training = match.mode === "training";
  const bucket: keyof MatchEvidenceBucket = training ? "training" : "nonTraining";
  const online = match.mode === "online" || match.mode === "casual" || match.mode === "ranked";
  if (online && match.opponentKey) {
    progress.onlineOpponentKeys = addUnique(
      progress.onlineOpponentKeys,
      match.opponentKey.trim().toLowerCase().slice(0, 180),
      500,
    );
  }

  const won = match.result === "Victor";
  const legalStandardDeck = Boolean(
    deck && deckIsLegal(deck) && (deck.format ?? "standard") === "standard",
  );
  const factions = legalStandardDeck && deck ? deckFactionIdentity(deck) : [];
  const monoFaction = factions.length === 1 && MONO_MASTERY_FACTIONS.includes(factions[0] as MonoMasteryFaction)
    ? factions[0] as MonoMasteryFaction
    : null;

  if (won) {
    progress.arenaWinIds[bucket] = addUnique(progress.arenaWinIds[bucket], id, 200);
    if ((match.format ?? "bo1") === "bo1") {
      progress.bo1WinIds[bucket] = addUnique(progress.bo1WinIds[bucket], id, 200);
    } else if (match.format === "bo3") {
      progress.bo3WinIds[bucket] = addUnique(progress.bo3WinIds[bucket], id, 200);
    }
    if (match.mode === "ranked") {
      progress.rankedWinIds = addUnique(progress.rankedWinIds, id, 200);
    }
  }

  if (legalStandardDeck && deck) {
    progress.discoveredMainCardIds = addMany(progress.discoveredMainCardIds, deck.cardIds, 1_500);
    if (won) {
      progress.winningFactions[bucket] = addMany(
        progress.winningFactions[bucket],
        factions,
        ACHIEVEMENT_FACTIONS.length,
      ) as Faction[];
      if (monoFaction) {
        progress.monoFactionWinIds[monoFaction][bucket] = addUnique(
          progress.monoFactionWinIds[monoFaction][bucket],
          id,
          10,
        );
      }
    }
  }

  if (training) {
    for (const achievement of trainingEligibleAchievements) {
      const achievementId = achievement.id.trim().slice(0, 120);
      if (!achievementId) continue;
      const contribution = trainingContribution(
        achievement.metric,
        won,
        match.format,
        factions,
        monoFaction,
      );
      if (!contribution.contributes) continue;
      const current = progress.trainingCredits[achievementId] ?? { matchIds: [], values: [] };
      progress.trainingCredits[achievementId] = {
        matchIds: addUnique(current.matchIds, id, 200),
        values: addMany(current.values, contribution.values, 200),
      };
    }
  }

  progress.processedMatchIds = addUnique(progress.processedMatchIds, id, 1_000);
  return normalizeAchievementProgress(progress);
}

export function distinctDeckEvidence(ids: readonly string[], signatures: readonly string[]) {
  return Math.min(new Set(ids).size, new Set(signatures).size);
}
