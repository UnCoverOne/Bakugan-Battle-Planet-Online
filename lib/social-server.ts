import { enrichSocialPresence } from "./social-presence-state";
import { managedInvitableLobby } from "./lobby-social-server";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import { rankForBp } from "./ranked";
import { ensureReplayArchiveSchema } from "./replay-archive-server";
import { AuthorizationError, ConflictError, ValidationError } from "./server-errors";
import {
  canonicalSocialPair,
  sortSocialAccounts,
  type SocialAccountSummary,
  type SocialRelationship,
  type SocialSnapshot,
} from "./social";

type RelationshipRow = {
  user_low: string;
  user_high: string;
  requested_by: string;
  status: "pending" | "accepted";
};

type ProfileRow = {
  id: string;
  display_name: string;
  faction: string;
  profile_json: string | null;
  bp: number | null;
  wins: number | null;
  losses: number | null;
};

function parsedObject(value: string | null) {
  if (!value) return {} as Record<string, unknown>;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {} as Record<string, unknown>;
  }
}

function accountFromRow(row: ProfileRow): SocialAccountSummary {
  const profile = parsedObject(row.profile_json);
  const bp = Number.isFinite(Number(row.bp)) ? Number(row.bp) : 1_000;
  const wins = Math.max(0, Number(row.wins ?? 0));
  const losses = Math.max(0, Number(row.losses ?? 0));
  const decided = wins + losses;
  return {
    userId: row.id,
    displayName: row.display_name,
    faction: row.faction,
    avatar: typeof profile.avatar === "string" ? profile.avatar : "",
    titleId: typeof profile.titleId === "string" ? profile.titleId : "battle-planet-brawler",
    rank: rankForBp(bp),
    bp,
    wins,
    losses,
    winRate: decided ? Math.round((wins / decided) * 1_000) / 10 : 0,
    online: false,
    presence: { kind: "offline" },
    relationship: "none",
  };
}

async function prepareProfileTables(db: AccountDatabase) {
  await Promise.all([
    ensureAdministrationSchema(db),
    ensureReplayArchiveSchema(db),
  ]);
}

export async function loadSocialAccounts(db: AccountDatabase, userIds: string[]) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueIds.length) return [];
  await prepareProfileTables(db);
  const accounts: SocialAccountSummary[] = [];
  for (let index = 0; index < uniqueIds.length; index += 80) {
    const ids = uniqueIds.slice(index, index + 80);
    const placeholders = ids.map(() => "?").join(", ");
    const result = await db.prepare(`SELECT users.id, users.display_name, users.faction,
        current_profile.data_json AS profile_json,
        COALESCE(ranked_ratings.bp, 1000) AS bp,
        COALESCE(account_match_stats.wins, 0) AS wins,
        COALESCE(account_match_stats.losses, 0) AS losses
      FROM users
      LEFT JOIN user_data_entities current_profile
        ON current_profile.user_id = users.id AND current_profile.entity_type = 'profile'
        AND current_profile.entity_id = 'main' AND current_profile.deleted_at IS NULL
      LEFT JOIN ranked_ratings ON ranked_ratings.user_id = users.id
      LEFT JOIN account_match_stats ON account_match_stats.user_id = users.id
      LEFT JOIN account_bans ON account_bans.user_id = users.id
      WHERE users.id IN (${placeholders}) AND account_bans.user_id IS NULL`)
      .bind(...ids).all<ProfileRow>();
    accounts.push(...(result.results ?? []).map(accountFromRow));
  }
  return accounts;
}

export async function loadSocialAccount(db: AccountDatabase, userId: string) {
  return (await loadSocialAccounts(db, [userId]))[0] ?? null;
}

async function requireSocialTarget(db: AccountDatabase, actorId: string, targetId: string) {
  if (!targetId || actorId === targetId) throw new ValidationError("Choose another Brawler.");
  const target = await loadSocialAccount(db, targetId);
  if (!target) throw new ValidationError("That Brawler account is unavailable.");
  return target;
}

async function relationshipRow(db: AccountDatabase, actorId: string, targetId: string) {
  const [low, high] = canonicalSocialPair(actorId, targetId);
  return db.prepare("SELECT user_low, user_high, requested_by, status FROM social_relationships WHERE user_low = ? AND user_high = ?")
    .bind(low, high).first<RelationshipRow>();
}

export function relationshipFor(row: RelationshipRow | null, viewerId: string): SocialRelationship {
  if (!row) return "none";
  if (row.status === "accepted") return "friend";
  return row.requested_by === viewerId ? "outgoing" : "incoming";
}

export async function socialRelationship(db: AccountDatabase, actorId: string, targetId: string) {
  return relationshipFor(await relationshipRow(db, actorId, targetId), actorId);
}

export async function requestFriend(db: AccountDatabase, actorId: string, targetId: string) {
  await requireSocialTarget(db, actorId, targetId);
  const [low, high] = canonicalSocialPair(actorId, targetId);
  const existing = await relationshipRow(db, actorId, targetId);
  const now = Date.now();
  if (!existing) {
    await db.prepare("INSERT OR IGNORE INTO social_relationships (user_low, user_high, requested_by, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)")
      .bind(low, high, actorId, now, now).run();
  }
  const current = existing ?? await relationshipRow(db, actorId, targetId);
  if (current?.status === "pending" && current.requested_by !== actorId) {
    await db.prepare("UPDATE social_relationships SET status = 'accepted', updated_at = ? WHERE user_low = ? AND user_high = ? AND status = 'pending' AND requested_by <> ?")
      .bind(now, low, high, actorId).run();
  }
  return socialRelationship(db, actorId, targetId);
}

export async function acceptFriend(db: AccountDatabase, actorId: string, targetId: string) {
  await requireSocialTarget(db, actorId, targetId);
  const [low, high] = canonicalSocialPair(actorId, targetId);
  const result = await db.prepare("UPDATE social_relationships SET status = 'accepted', updated_at = ? WHERE user_low = ? AND user_high = ? AND status = 'pending' AND requested_by = ?")
    .bind(Date.now(), low, high, targetId).run();
  if (!result.meta.changes) throw new ConflictError("That friend request is no longer available.");
  return "friend" as const;
}

async function deletePendingRequest(db: AccountDatabase, actorId: string, targetId: string, requestedBy: string) {
  const [low, high] = canonicalSocialPair(actorId, targetId);
  const result = await db.prepare("DELETE FROM social_relationships WHERE user_low = ? AND user_high = ? AND status = 'pending' AND requested_by = ?")
    .bind(low, high, requestedBy).run();
  if (!result.meta.changes) throw new ConflictError("That friend request is no longer available.");
  return "none" as const;
}

export function declineFriend(db: AccountDatabase, actorId: string, targetId: string) {
  return deletePendingRequest(db, actorId, targetId, targetId);
}

export function cancelFriend(db: AccountDatabase, actorId: string, targetId: string) {
  return deletePendingRequest(db, actorId, targetId, actorId);
}

export async function removeFriend(db: AccountDatabase, actorId: string, targetId: string) {
  const [low, high] = canonicalSocialPair(actorId, targetId);
  const result = await db.prepare("DELETE FROM social_relationships WHERE user_low = ? AND user_high = ? AND status = 'accepted'")
    .bind(low, high).run();
  if (!result.meta.changes) throw new ConflictError("That Brawler is no longer in your friends list.");
  return "none" as const;
}

export const activeSocialLobby = managedInvitableLobby;

function relationshipTarget(row: RelationshipRow, viewerId: string) {
  return row.user_low === viewerId ? row.user_high : row.user_low;
}

/** Hydrate only explicitly referenced accounts for an authenticated viewer. */
export async function loadDirectSocialAccounts(db:AccountDatabase,viewerId:string,userIds:string[]){
  if(!userIds.length)return [];
  const [accounts,relationships]=await Promise.all([
    loadSocialAccounts(db,userIds),
    db.prepare("SELECT user_low,user_high,requested_by,status FROM social_relationships WHERE user_low=? OR user_high=?")
      .bind(viewerId,viewerId).all<RelationshipRow>(),
  ]);
  const byId=new Map((relationships.results??[]).map(row=>[relationshipTarget(row,viewerId),row]));
  return accounts.map(account=>({...account,relationship:relationshipFor(byId.get(account.userId)??null,viewerId)}));
}

const directoryCache=new WeakMap<AccountDatabase,{revision:number;accounts:SocialAccountSummary[]}>();
async function socialDirectory(db:AccountDatabase) {
  const revision=Number((await db.prepare("SELECT revision FROM public_directory_revision WHERE id=1").first<{revision:number}>())?.revision??0);
  const cached=directoryCache.get(db);
  if(cached?.revision===revision)return cached.accounts;
  const rows=await db.prepare(`SELECT users.id FROM users
    WHERE NOT EXISTS(SELECT 1 FROM account_bans WHERE user_id=users.id)
      AND NOT EXISTS(SELECT 1 FROM social_hidden_accounts WHERE user_id=users.id)`).all<{id:string}>();
  const accounts=await loadSocialAccounts(db,(rows.results??[]).map(row=>row.id));
  directoryCache.set(db,{revision,accounts});
  return accounts;
}

export async function buildSocialSnapshot(
  db: AccountDatabase,
  viewerId: string,
  onlineAccounts: SocialAccountSummary[],
): Promise<SocialSnapshot> {
  onlineAccounts = await enrichSocialPresence(db, onlineAccounts);
  const [relationships, lobby] = await Promise.all([
    db.prepare("SELECT user_low, user_high, requested_by, status FROM social_relationships WHERE user_low = ? OR user_high = ? ORDER BY updated_at DESC")
      .bind(viewerId, viewerId).all<RelationshipRow>(),
    activeSocialLobby(db, viewerId),
  ]);
  const hiddenRows = await db.prepare("SELECT user_id FROM social_hidden_accounts").all<{ user_id: string }>();
  const hiddenIds = new Set((hiddenRows.results ?? []).map((row) => row.user_id));
  // Hide accounts from the player directory, not from explicit requests.
  const relationshipRows = relationships.results ?? [];
  const listedRelationships = relationshipRows.filter(row => row.status === "pending" || !hiddenIds.has(relationshipTarget(row, viewerId)));
  const storedAccounts = await loadSocialAccounts(db, listedRelationships.map(row => relationshipTarget(row, viewerId)));
  const byId = new Map<string, SocialAccountSummary>();
  for (const account of [...storedAccounts, ...onlineAccounts.filter(account => !hiddenIds.has(account.userId))]) {
    const existing = byId.get(account.userId);
    byId.set(account.userId, { ...(existing ?? account), ...account, online: account.online || existing?.online || false });
  }
  const friendIds = new Set<string>();
  const friends: SocialAccountSummary[] = [];
  const incomingRequests: SocialAccountSummary[] = [];
  const outgoingRequests: SocialAccountSummary[] = [];
  for (const row of listedRelationships) {
    const targetId = relationshipTarget(row, viewerId);
    const account = byId.get(targetId);
    if (!account) continue;
    const relationship = relationshipFor(row, viewerId);
    const decorated = { ...account, relationship };
    if (relationship === "friend") {
      friendIds.add(targetId);
      friends.push(decorated);
    } else if (relationship === "incoming") {
      incomingRequests.push(decorated);
    } else {
      outgoingRequests.push(decorated);
    }
  }
  const onlineIds = new Set(onlineAccounts.map((account) => account.userId));
  const relationshipsById=new Map(relationshipRows.map(row=>[relationshipTarget(row,viewerId),row]));
  const directory=await socialDirectory(db);
  const offlineBrawlers = directory.filter(account=>account.userId!==viewerId&&!onlineIds.has(account.userId)&&!friendIds.has(account.userId)&&!hiddenIds.has(account.userId))
    .map(account=>({...account,online:false,relationship:relationshipFor(relationshipsById.get(account.userId)??null,viewerId)}));
  const onlineBrawlers = onlineAccounts
    .filter((account) => account.userId !== viewerId && !friendIds.has(account.userId) && !hiddenIds.has(account.userId))
    .map((account) => {
      const row = relationshipsById.get(account.userId) ?? null;
      return { ...account, online: true, relationship: relationshipFor(row, viewerId) };
    });
  return {
    selfPresence: onlineAccounts.find(account => account.userId === viewerId)?.presence ?? { kind: "offline" },
    friends: sortSocialAccounts(friends),
    incomingRequests: sortSocialAccounts(incomingRequests),
    outgoingRequests: sortSocialAccounts(outgoingRequests),
    onlineBrawlers: sortSocialAccounts(onlineBrawlers),
    offlineBrawlers: sortSocialAccounts(offlineBrawlers),
    activeLobby: lobby,
    unreadCount: incomingRequests.length,
  };
}

export async function socialMatchOpponent(db: AccountDatabase, viewerId: string, code: string) {
  await ensureReplayArchiveSchema(db);
  const seats = await db.prepare("SELECT player_id, user_id FROM match_seat_accounts WHERE code = ?")
    .bind(code.toUpperCase()).all<{ player_id: string; user_id: string }>();
  const rows = seats.results ?? [];
  if (!rows.some((seat) => seat.user_id === viewerId)) throw new AuthorizationError("That match is not associated with your account.");
  const opponent = rows.find((seat) => seat.user_id !== viewerId);
  if (!opponent) return null;
  const account = await loadSocialAccount(db, opponent.user_id);
  if (!account) return null;
  return { ...account, relationship: await socialRelationship(db, viewerId, opponent.user_id) };
}


