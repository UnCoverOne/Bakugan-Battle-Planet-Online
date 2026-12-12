import { CORE_TYPES } from "./core-types";
import type { CoreType, Faction } from "./game";

export const ACHIEVEMENT_FACTIONS = [
  "Pyrus",
  "Aquos",
  "Darkus",
  "Haos",
  "Ventus",
  "Aurelus",
] as const satisfies readonly Faction[];

export const MONO_MASTERY_FACTIONS = [
  "Pyrus",
  "Aquos",
  "Ventus",
  "Haos",
  "Darkus",
] as const;

export type MonoMasteryFaction = (typeof MONO_MASTERY_FACTIONS)[number];
export type MatchEvidenceBucket = {
  training: string[];
  nonTraining: string[];
};
export type MonoFactionEvidence = Record<MonoMasteryFaction, MatchEvidenceBucket>;
export type TrainingAchievementCredit = {
  matchIds: string[];
  values: string[];
};

export type AchievementProgress = {
  standardDeckIds: string[];
  standardDeckSignatures: string[];
  singletonDeckIds: string[];
  singletonDeckSignatures: string[];
  competitiveDeckIds: string[];
  competitiveDeckSignatures: string[];
  publishedDeckIds: string[];
  publishedDeckSignatures: string[];
  characterCardIds: string[];
  coreTypes: CoreType[];
  discoveredMainCardIds: string[];
  processedMatchIds: string[];
  arenaWinIds: MatchEvidenceBucket;
  bo1WinIds: MatchEvidenceBucket;
  bo3WinIds: MatchEvidenceBucket;
  rankedWinIds: string[];
  onlineOpponentKeys: string[];
  winningFactions: {
    training: Faction[];
    nonTraining: Faction[];
  };
  monoFactionWinIds: MonoFactionEvidence;
  /**
   * Training credit is stored per achievement, not just per metric. This lets
   * Administrators independently toggle two Arena achievements that happen to
   * share a metric, and disabling Training later cannot erase credit that was
   * legitimately earned while it was enabled.
   */
  trainingCredits: Record<string, TrainingAchievementCredit>;
};

const emptyBucket = (): MatchEvidenceBucket => ({ training: [], nonTraining: [] });
const emptyMonoEvidence = (): MonoFactionEvidence => ({
  Pyrus: emptyBucket(),
  Aquos: emptyBucket(),
  Ventus: emptyBucket(),
  Haos: emptyBucket(),
  Darkus: emptyBucket(),
});

export const EMPTY_ACHIEVEMENT_PROGRESS: AchievementProgress = {
  standardDeckIds: [],
  standardDeckSignatures: [],
  singletonDeckIds: [],
  singletonDeckSignatures: [],
  competitiveDeckIds: [],
  competitiveDeckSignatures: [],
  publishedDeckIds: [],
  publishedDeckSignatures: [],
  characterCardIds: [],
  coreTypes: [],
  discoveredMainCardIds: [],
  processedMatchIds: [],
  arenaWinIds: emptyBucket(),
  bo1WinIds: emptyBucket(),
  bo3WinIds: emptyBucket(),
  rankedWinIds: [],
  onlineOpponentKeys: [],
  winningFactions: { training: [], nonTraining: [] },
  monoFactionWinIds: emptyMonoEvidence(),
  trainingCredits: {},
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const normalizedStrings = (value: unknown, limit = 500, maxLength = 240) => {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().slice(0, maxLength))
        .filter(Boolean),
    ),
  ].slice(0, limit);
};

const normalizedFactionList = (value: unknown) => {
  const allowed = new Set<string>(ACHIEVEMENT_FACTIONS);
  return normalizedStrings(value, ACHIEVEMENT_FACTIONS.length, 20)
    .filter((item): item is Faction => allowed.has(item));
};

const normalizedCoreTypes = (value: unknown) => {
  const allowed = new Set<CoreType>(CORE_TYPES);
  return normalizedStrings(value, 5, 30)
    .filter((item): item is CoreType => allowed.has(item as CoreType));
};

const normalizeBucket = (value: unknown): MatchEvidenceBucket => {
  const input = isRecord(value) ? value : {};
  return {
    training: normalizedStrings(input.training, 200, 180),
    nonTraining: normalizedStrings(input.nonTraining, 200, 180),
  };
};

const normalizeMonoEvidence = (value: unknown): MonoFactionEvidence => {
  const input = isRecord(value) ? value : {};
  return Object.fromEntries(
    MONO_MASTERY_FACTIONS.map((faction) => [faction, normalizeBucket(input[faction])]),
  ) as MonoFactionEvidence;
};

const normalizeTrainingCredits = (value: unknown) => {
  if (!isRecord(value)) return {};
  const result: Record<string, TrainingAchievementCredit> = {};
  for (const [rawId, rawCredit] of Object.entries(value).slice(0, 200)) {
    const id = rawId.trim().slice(0, 120);
    if (!id || !isRecord(rawCredit)) continue;
    result[id] = {
      matchIds: normalizedStrings(rawCredit.matchIds, 200, 180),
      values: normalizedStrings(rawCredit.values, 200, 120),
    };
  }
  return result;
};

export function normalizeAchievementProgress(value: unknown): AchievementProgress {
  const input = isRecord(value) ? value : {};
  const winning = isRecord(input.winningFactions) ? input.winningFactions : {};
  return {
    standardDeckIds: normalizedStrings(input.standardDeckIds, 100, 120),
    standardDeckSignatures: normalizedStrings(input.standardDeckSignatures, 100, 520),
    singletonDeckIds: normalizedStrings(input.singletonDeckIds, 100, 120),
    singletonDeckSignatures: normalizedStrings(input.singletonDeckSignatures, 100, 520),
    competitiveDeckIds: normalizedStrings(input.competitiveDeckIds, 100, 120),
    competitiveDeckSignatures: normalizedStrings(input.competitiveDeckSignatures, 100, 520),
    publishedDeckIds: normalizedStrings(input.publishedDeckIds, 100, 120),
    publishedDeckSignatures: normalizedStrings(input.publishedDeckSignatures, 100, 520),
    characterCardIds: normalizedStrings(input.characterCardIds, 300, 120),
    coreTypes: normalizedCoreTypes(input.coreTypes),
    discoveredMainCardIds: normalizedStrings(input.discoveredMainCardIds, 1_500, 120),
    processedMatchIds: normalizedStrings(input.processedMatchIds, 1_000, 180),
    arenaWinIds: normalizeBucket(input.arenaWinIds),
    bo1WinIds: normalizeBucket(input.bo1WinIds),
    bo3WinIds: normalizeBucket(input.bo3WinIds),
    rankedWinIds: normalizedStrings(input.rankedWinIds, 200, 180),
    onlineOpponentKeys: normalizedStrings(input.onlineOpponentKeys, 500, 180),
    winningFactions: {
      training: normalizedFactionList(winning.training),
      nonTraining: normalizedFactionList(winning.nonTraining),
    },
    monoFactionWinIds: normalizeMonoEvidence(input.monoFactionWinIds),
    trainingCredits: normalizeTrainingCredits(input.trainingCredits),
  };
}

const mergeStrings = (values: readonly (readonly string[])[], limit: number) =>
  [...new Set(values.flatMap((items) => [...items]))].slice(0, limit);

const mergeBucket = (values: MatchEvidenceBucket[], limit = 200): MatchEvidenceBucket => ({
  training: mergeStrings(values.map((item) => item.training), limit),
  nonTraining: mergeStrings(values.map((item) => item.nonTraining), limit),
});

export function mergeAchievementProgress(
  ...values: Array<AchievementProgress | null | undefined>
): AchievementProgress {
  const items = values.map(normalizeAchievementProgress);
  const monoFactionWinIds = Object.fromEntries(
    MONO_MASTERY_FACTIONS.map((faction) => [
      faction,
      mergeBucket(items.map((item) => item.monoFactionWinIds[faction]), 10),
    ]),
  ) as MonoFactionEvidence;
  const trainingCreditIds = new Set(
    items.flatMap((item) => Object.keys(item.trainingCredits)),
  );
  const trainingCredits = Object.fromEntries(
    [...trainingCreditIds].map((id) => [
      id,
      {
        matchIds: mergeStrings(items.map((item) => item.trainingCredits[id]?.matchIds ?? []), 200),
        values: mergeStrings(items.map((item) => item.trainingCredits[id]?.values ?? []), 200),
      },
    ]),
  );
  return normalizeAchievementProgress({
    standardDeckIds: mergeStrings(items.map((item) => item.standardDeckIds), 100),
    standardDeckSignatures: mergeStrings(items.map((item) => item.standardDeckSignatures), 100),
    singletonDeckIds: mergeStrings(items.map((item) => item.singletonDeckIds), 100),
    singletonDeckSignatures: mergeStrings(items.map((item) => item.singletonDeckSignatures), 100),
    competitiveDeckIds: mergeStrings(items.map((item) => item.competitiveDeckIds), 100),
    competitiveDeckSignatures: mergeStrings(items.map((item) => item.competitiveDeckSignatures), 100),
    publishedDeckIds: mergeStrings(items.map((item) => item.publishedDeckIds), 100),
    publishedDeckSignatures: mergeStrings(items.map((item) => item.publishedDeckSignatures), 100),
    characterCardIds: mergeStrings(items.map((item) => item.characterCardIds), 300),
    coreTypes: mergeStrings(items.map((item) => item.coreTypes), 5),
    discoveredMainCardIds: mergeStrings(items.map((item) => item.discoveredMainCardIds), 1_500),
    processedMatchIds: mergeStrings(items.map((item) => item.processedMatchIds), 1_000),
    arenaWinIds: mergeBucket(items.map((item) => item.arenaWinIds)),
    bo1WinIds: mergeBucket(items.map((item) => item.bo1WinIds)),
    bo3WinIds: mergeBucket(items.map((item) => item.bo3WinIds)),
    rankedWinIds: mergeStrings(items.map((item) => item.rankedWinIds), 200),
    onlineOpponentKeys: mergeStrings(items.map((item) => item.onlineOpponentKeys), 500),
    winningFactions: {
      training: mergeStrings(items.map((item) => item.winningFactions.training), 6),
      nonTraining: mergeStrings(items.map((item) => item.winningFactions.nonTraining), 6),
    },
    monoFactionWinIds,
    trainingCredits,
  });
}
