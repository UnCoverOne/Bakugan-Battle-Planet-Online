import { normalizeAchievementProgress } from "./achievement-state";
import { achievementsForProfile } from "./achievements";
import { loadAchievementDefinitions } from "./achievement-configuration-server";
import { loadAchievementRewardAssignments } from "./achievement-rewards-server";
import { loadProfileAccountData, loadAccountMatchHistory } from "./account-data-server";
import type { AccountDatabase } from "./account-server";
import { lifetimeMatchStatsFromHistory, playerMatchSummary } from "./match-statistics";
import {
  normalizeAchievementCompletions,
  type BrawlerProfile,
} from "./persistence";
import {
  PROFILE_COVERS,
  PROFILE_TITLES,
  normalizeProfileAvatar,
  normalizeProfileCover,
  normalizeProfileTitle,
  normalizeShowcaseIds,
  normalizeDeckShowcaseIds,
} from "./profile-customization";
import {
  buildPublicBrawlerProfile,
  type PublicBrawlerProfile,
} from "./public-profile";
import { rankForBp } from "./ranked";
import { ensureRankedSchema } from "./ranked-server";

const VALID_FACTIONS = new Set([
  "Pyrus",
  "Aquos",
  "Darkus",
  "Haos",
  "Ventus",
  "Aurelus",
]);

function snapshotProfile(
  value: unknown,
  fallback: { displayName: string; faction: string },
): BrawlerProfile {
  const profile =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const name =
    typeof profile.name === "string" && profile.name.trim()
      ? profile.name.trim().slice(0, 20)
      : fallback.displayName;
  const requestedFaction =
    typeof profile.faction === "string" ? profile.faction : fallback.faction;
  return {
    name,
    faction: VALID_FACTIONS.has(requestedFaction)
      ? requestedFaction
      : fallback.faction,
    signedIn: false,
    avatar: normalizeProfileAvatar(profile.avatar),
    titleId: normalizeProfileTitle(profile.titleId),
    coverId: normalizeProfileCover(profile.coverId),
    showcaseAchievementIds: normalizeShowcaseIds(
      profile.showcaseAchievementIds,
    ),
    showcaseDeckIds: normalizeDeckShowcaseIds(profile.showcaseDeckIds),
    achievementCompletions: normalizeAchievementCompletions(
      profile.achievementCompletions,
    ),
    achievementProgress: normalizeAchievementProgress(
      profile.achievementProgress,
    ),
    achievementResetAt: typeof profile.achievementResetAt === "string"
      && Number.isFinite(Date.parse(profile.achievementResetAt))
      ? new Date(profile.achievementResetAt).toISOString()
      : null,
  };
}

async function buildBrawlerProfile(
  db: AccountDatabase,
  userId: string,
): Promise<PublicBrawlerProfile | null> {
  await ensureRankedSchema(db);
  const row = await db
    .prepare(
      `SELECT users.id, users.display_name, users.faction, users.created_at,
        ranked_ratings.user_id AS ranked_user_id,
        ranked_ratings.bp, ranked_ratings.wins AS ranked_wins,
        ranked_ratings.losses AS ranked_losses
      FROM users
      LEFT JOIN ranked_ratings ON ranked_ratings.user_id = users.id
      LEFT JOIN account_bans ON account_bans.user_id = users.id
      WHERE users.id = ? AND account_bans.user_id IS NULL`,
    )
    .bind(userId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const [snapshot, history] = await Promise.all([
    loadProfileAccountData(db, userId),
    loadAccountMatchHistory(db, userId),
  ]);
  const decks = snapshot?.decks ?? [];
  const lifetimeStats = lifetimeMatchStatsFromHistory(history);
  const profile = snapshotProfile(snapshot?.profile, {
    displayName: String(row.display_name),
    faction: String(row.faction),
  });
  const achievementDefinitions = await loadAchievementDefinitions(db);
  const activeAchievementIds = new Set(achievementDefinitions.map((item) => item.id));
  const assignments = await loadAchievementRewardAssignments(db, activeAchievementIds);
  const achievements = achievementsForProfile(decks, history, lifetimeStats, profile, achievementDefinitions);
  const completedAchievementIds = new Set(
    achievements.filter((item) => item.unlocked).map((item) => item.id),
  );
  const titleRequirement = profile.titleId ? assignments.titles[profile.titleId] ?? null : null;
  if (titleRequirement && !completedAchievementIds.has(titleRequirement)) {
    profile.titleId = PROFILE_TITLES[0].id;
  }
  const coverRequirement = profile.coverId ? assignments.covers[profile.coverId] ?? null : null;
  if (coverRequirement && !completedAchievementIds.has(coverRequirement)) {
    profile.coverId = PROFILE_COVERS[0].id;
  }
  const avatarMatch = /^preset:([a-z0-9-]{1,120})$/i.exec(profile.avatar ?? "");
  if (avatarMatch) {
    const avatarRequirement = assignments.avatars[avatarMatch[1]] ?? null;
    if (avatarRequirement && !completedAchievementIds.has(avatarRequirement)) {
      profile.avatar = "";
    }
  }
  const { gamesPlayed, gamesWon, winRate } = playerMatchSummary(history, lifetimeStats, true);
  const rankedWins = Number(row.ranked_wins ?? 0);
  const rankedLosses = Number(row.ranked_losses ?? 0);
  const bp = Number(row.bp ?? 0);

  return buildPublicBrawlerProfile({
    userId: String(row.id),
    joinedAt: Number(row.created_at),
    profile,
    decks,
    achievements,
    stats: {
      gamesPlayed,
      gamesWon,
      winRate,
    },
    ranked: row.ranked_user_id
      ? {
          bp,
          rank: rankForBp(bp),
          wins: rankedWins,
          losses: rankedLosses,
          winRate:
            rankedWins + rankedLosses
              ? Math.round((rankedWins / (rankedWins + rankedLosses)) * 100)
              : 0,
        }
      : null,
  });
}

const profileCache=new WeakMap<AccountDatabase,Map<string,{revision:string;value:PublicBrawlerProfile|null}>>();
export async function publicBrawlerProfile(db:AccountDatabase,userId:string):Promise<PublicBrawlerProfile|null> {
  const row=await db.prepare(`SELECT d.revision AS directory,COALESCE(h.revision,0) AS history
    FROM public_directory_revision d LEFT JOIN account_history_revisions h ON h.user_id=? WHERE d.id=1`)
    .bind(userId).first<{directory:number;history:number}>();
  const revision=`${row?.directory??0}:${row?.history??0}`;
  let cache=profileCache.get(db);if(!cache){cache=new Map();profileCache.set(db,cache);}
  const cached=cache.get(userId);if(cached?.revision===revision)return cached.value;
  const value=await buildBrawlerProfile(db,userId);
  if(cache.size>=128)cache.delete(cache.keys().next().value!);
  cache.set(userId,{revision,value});return value;
}
