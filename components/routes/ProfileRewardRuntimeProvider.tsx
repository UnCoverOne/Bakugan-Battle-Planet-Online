"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ACHIEVEMENT_DEFINITIONS,
  achievementCompletionKey,
  achievementTrainingConfigurable,
  achievementsForProfile,
  applyAchievementCompletions,
  type Achievement,
  normalizeAchievementDefinitions,
  resetAchievementDefinitionRuntime,
  setAchievementDefinitionRuntime,
  type AchievementDefinition,
} from "../../lib/achievements";
import {
  normalizeAchievementProgress,
  observeAchievementDecks,
  recordAchievementMatch,
} from "../../lib/achievement-progress";
import {
  DEFAULT_ACHIEVEMENT_REWARD_ASSIGNMENTS,
  normalizeAchievementRewardAssignments,
  type AchievementRewardAssignments,
} from "../../lib/achievement-rewards";
import { lifetimeMatchStatsFromHistory } from "../../lib/match-statistics";
import { completedMatchKey } from "../../lib/match-result-navigation";
import {
  PROFILE_COVERS,
  PROFILE_TITLES,
  normalizeShowcaseIds,
} from "../../lib/profile-customization";
import {
  resetProfileRewardRuntime,
  setProfileRewardRuntime,
} from "../../lib/profile-reward-runtime";
import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import type { BrawlerProfile } from "../../lib/persistence";
import { useAppFields } from "../application/AppProvider";

type ProfileRewardState = { achievements: Achievement[]; definitions: AchievementDefinition[]; assignments: AchievementRewardAssignments; configuration: "loading" | "ready" | "fallback" };
const ProfileRewardContext = createContext<ProfileRewardState | null>(null);
export function useProfileRewardCatalogue() {
  const value = useContext(ProfileRewardContext);
  if (!value) throw new Error("ProfileRewardRuntimeProvider is required.");
  return value;
}

export function ProfileRewardRuntimeProvider({ children }: { children: ReactNode }) {
  const {
    profile,
    setProfile,
    decks,
    history,
    lifetimeStats,
    match,
    online,
    playerId,
    selectedDeck,
    authUser,
  } = useAppFields(["profile", "setProfile", "decks", "history", "lifetimeStats", "match", "online", "playerId", "selectedDeck", "authUser"]);
  const [assignments, setAssignments] = useState<AchievementRewardAssignments>(
    () => normalizeAchievementRewardAssignments(DEFAULT_ACHIEVEMENT_REWARD_ASSIGNMENTS),
  );
  const [definitions, setDefinitions] = useState<AchievementDefinition[]>(
    () => normalizeAchievementDefinitions(ACHIEVEMENT_DEFINITIONS),
  );
  const [definitionsReady, setDefinitionsReady] = useState(false);
  const [definitionsAuthoritative, setDefinitionsAuthoritative] = useState(false);
  const trainingEligibleAchievements = useMemo(
    () => definitions
      .filter((definition) => achievementTrainingConfigurable(definition) && definition.trainingAllowed)
      .map((definition) => ({ id: definition.id, metric: definition.metric })),
    [definitions],
  );
  const effectiveStats = useMemo(() => authUser ? lifetimeMatchStatsFromHistory(history) : lifetimeStats, [authUser, history, lifetimeStats]);
  const liveAchievements = useMemo(
    () => achievementsForProfile(decks, history, effectiveStats, {
      achievementResetAt: profile.achievementResetAt,
      achievementProgress: profile.achievementProgress,
      achievementCompletions: {},
    }, definitions),
    [decks, definitions, history, effectiveStats, profile.achievementResetAt, profile.achievementProgress],
  );
  const achievements = useMemo(
    () => applyAchievementCompletions(liveAchievements, profile.achievementCompletions),
    [liveAchievements, profile.achievementCompletions],
  );
  const completedAchievementIds = useMemo(
    () => new Set(
      achievements
        .filter((achievement) => achievement.unlocked)
        .map((achievement) => achievement.id),
    ),
    [achievements],
  );

  setAchievementDefinitionRuntime(definitions);
  setProfileRewardRuntime(assignments, completedAchievementIds);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/profile-rewards", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = jsonObject(await response.json());
        if (!response.ok || !Array.isArray(result.achievements) || !result.assignments || typeof result.assignments !== "object") throw new Error(jsonErrorMessage(result.error, "Profile rewards unavailable."));
        const nextDefinitions = normalizeAchievementDefinitions(result.achievements);
        const activeAchievementIds = new Set(nextDefinitions.map((item) => item.id));
        setDefinitions(nextDefinitions);
        setDefinitionsAuthoritative(true);
        setAssignments(normalizeAchievementRewardAssignments(result.assignments, activeAchievementIds));
        setDefinitionsReady(true);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const fallbackDefinitions = normalizeAchievementDefinitions(ACHIEVEMENT_DEFINITIONS);
        setDefinitions(fallbackDefinitions);
        setAssignments(normalizeAchievementRewardAssignments(
          DEFAULT_ACHIEVEMENT_REWARD_ASSIGNMENTS,
          new Set(fallbackDefinitions.map((item) => item.id)),
        ));
        setDefinitionsReady(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => () => {
    resetAchievementDefinitionRuntime();
    resetProfileRewardRuntime();
  }, []);

  // Deck-building progress is evidence-based rather than derived from the current
  // library forever. Once a qualifying legal deck has been observed, later edits
  // or deletion do not take that progress away.
  useEffect(() => {
    setProfile((current: BrawlerProfile) => {
      const before = normalizeAchievementProgress(current.achievementProgress);
      const resetTime = Date.parse(current.achievementResetAt ?? "");
      const afterReset = (date: string | undefined) => !Number.isFinite(resetTime) || Date.parse(date ?? "") > resetTime;
      let nextProgress = observeAchievementDecks(before, decks.filter((deck: {updatedAt:string}) => afterReset(deck.updatedAt)));
      const resultId = definitionsAuthoritative ? completedMatchKey(match) : null;
      const record = resultId ? history.find((item: {id:string;at:string}) => item.id === resultId) : undefined;
      if (resultId && (!Number.isFinite(resetTime) || (record && afterReset(record.at)))) {
        const opponent = match?.players?.find((player: { id: string }) => player.id !== playerId);
        const rankedOpponent = opponent ? match?.ranked?.players?.[opponent.id] : null;
        const mode = match?.ranked ? "ranked" : online ? "casual" : "training";
        nextProgress = recordAchievementMatch(
          nextProgress,
          {
            id: resultId,
            result: match?.winner === playerId ? "Victor" : "Defeat",
            mode,
            format: match?.format,
            opponentKey: rankedOpponent?.userId ?? opponent?.name,
          },
          selectedDeck ?? null,
          trainingEligibleAchievements,
        );
      }
      if (JSON.stringify(before) === JSON.stringify(nextProgress)) return current;
      return { ...current, achievementProgress: nextProgress };
    });
  }, [decks, definitionsAuthoritative, history, match, online, playerId, profile.achievementResetAt, selectedDeck, setProfile, trainingEligibleAchievements]);

  // Completion timestamps are permanent. The current achievement namespace is
  // intentionally separate from older catalogues, so obsolete completion ids are
  // ignored without carrying migration logic into the live system.
  useEffect(() => {
    if (!definitionsAuthoritative) return;
    setProfile((current: BrawlerProfile) => {
      const stored = current.achievementCompletions ?? {};
      const newlyCompleted = liveAchievements.filter(
        (achievement) => achievement.unlocked && !stored[achievementCompletionKey(achievement.id)],
      );
      if (!newlyCompleted.length) return current;

      const nextCompletions = { ...stored };
      const recordedAt = new Date().toISOString();
      for (const achievement of newlyCompleted) {
        nextCompletions[achievementCompletionKey(achievement.id)] = achievement.completedAt ?? recordedAt;
      }
      return { ...current, achievementCompletions: nextCompletions };
    });
  }, [definitionsAuthoritative, liveAchievements, setProfile]);

  // Do not discard custom achievements while the configured catalogue is still loading
  // or when the request fails and the default catalogue is used as a fallback.
  useEffect(() => {
    if (!definitionsAuthoritative) return;
    setProfile((current: BrawlerProfile) => {
      const selected = current.showcaseAchievementIds ?? [];
      const eligible = normalizeShowcaseIds(selected).filter((id) => completedAchievementIds.has(id));
      return selected.length === eligible.length && selected.every((id: string, index: number) => id === eligible[index])
        ? current : { ...current, showcaseAchievementIds: eligible };
    });
  }, [definitionsAuthoritative, completedAchievementIds, setProfile]);

  useEffect(() => {
    if (!definitionsAuthoritative) return;
    setProfile((current: BrawlerProfile) => {
      const next = { ...current };
      let changed = false;
      const titleRequirement = current.titleId ? assignments.titles[current.titleId] ?? null : null;
      if (titleRequirement && !completedAchievementIds.has(titleRequirement)) {
        next.titleId = PROFILE_TITLES[0].id;
        changed = true;
      }
      const coverRequirement = current.coverId ? assignments.covers[current.coverId] ?? null : null;
      if (coverRequirement && !completedAchievementIds.has(coverRequirement)) {
        next.coverId = PROFILE_COVERS[0].id;
        changed = true;
      }
      const avatarMatch = /^preset:([a-z0-9-]{1,120})$/i.exec(current.avatar ?? "");
      if (avatarMatch) {
        const avatarRequirement = assignments.avatars[avatarMatch[1]] ?? null;
        if (avatarRequirement && !completedAchievementIds.has(avatarRequirement)) {
          next.avatar = "";
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [definitionsAuthoritative, assignments, completedAchievementIds, profile.titleId, profile.coverId, profile.avatar, setProfile]);

  const value = useMemo<ProfileRewardState>(() => ({ achievements, definitions, assignments,
    configuration: definitionsAuthoritative ? "ready" : definitionsReady ? "fallback" : "loading",
  }), [achievements, definitions, assignments, definitionsAuthoritative, definitionsReady]);
  return <ProfileRewardContext.Provider value={value}>{children}</ProfileRewardContext.Provider>;
}
