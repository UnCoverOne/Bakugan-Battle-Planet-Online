import { enrichSocialPresence } from "./social-presence-state";
import { managedInvitableLobby, acceptManagedInvitation } from "./lobby-social-server";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import { rankForBp } from "./ranked";
import { ensureReplayArchiveSchema } from "./replay-archive-server";
import { AuthorizationError, ConflictError, ValidationError } from "./server-errors";
import {
  SOCIAL_INVITE_TTL_MS,
  canonicalSocialPair,
  sortSocialAccounts,
  type LobbyInviteSummary,
  type OutgoingLobbyInviteSummary,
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

type InviteRow = {
  id: string;
  lobby_code: string;
  inviter_user_id: string;
  recipient_user_id: string;
  status: string;
  created_at: number;
  expires_at: number;
  managed_lobby_id?: string | null;
  inviter_membership_id?: string | null;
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

async function requireInvitableLobby(db: AccountDatabase, userId: string, code: string) {
  const lobby = await activeSocialLobby(db, userId);
  if (!lobby || lobby.code !== code.toUpperCase() || lobby.openSlots < 1) {
    throw new ConflictError("Your lobby no longer has an open slot.");
  }
  return lobby;
}

async function expireInvitations(db: AccountDatabase, now = Date.now()) {
  await db.prepare("UPDATE lobby_invitations SET status = 'expired', responded_at = ? WHERE status = 'pending' AND expires_at <= ?")
    .bind(now, now).run();
}

export async function createLobbyInvitation(db: AccountDatabase, inviterId: string, recipientId: string, lobbyCode: string) {
  await requireSocialTarget(db, inviterId, recipientId);
  const lobby = await requireInvitableLobby(db, inviterId, lobbyCode);
  const preferences = await db.prepare("SELECT allow_lobby_invites FROM social_preferences WHERE user_id = ?")
    .bind(recipientId).first<{ allow_lobby_invites: number }>();
  if (preferences && !preferences.allow_lobby_invites) throw new AuthorizationError("That Brawler is not accepting lobby invitations.");
  const now = Date.now();
  await expireInvitations(db, now);
  const membership = await db.prepare("SELECT id FROM lobby_memberships WHERE identity_key=? AND left_at IS NULL AND expires_at>? LIMIT 1").bind("account:"+recipientId,now).first();
  if(membership)throw new ConflictError("That Brawler is already in a lobby.");
  const invite: InviteRow = {
    id: crypto.randomUUID(),
    lobby_code: lobby.code,
    inviter_user_id: inviterId,
    recipient_user_id: recipientId,
    status: "pending",
    created_at: now,
    expires_at: now + SOCIAL_INVITE_TTL_MS,
  };
  await db.prepare("UPDATE lobby_invitations SET status='cancelled',responded_at=? WHERE lobby_code=? AND inviter_user_id=? AND recipient_user_id=? AND managed_lobby_id IS NULL AND status='pending'").bind(now,lobby.code,inviterId,recipientId).run();
  try{
    await db.prepare("INSERT OR IGNORE INTO lobby_invitations (id,lobby_code,inviter_user_id,recipient_user_id,status,created_at,expires_at,managed_lobby_id,inviter_membership_id) VALUES (?,?,?,?,'pending',?,?,?,?)")
      .bind(invite.id,lobby.code,inviterId,recipientId,now,invite.expires_at,lobby.id,lobby.hostMemberId).run();
  }catch(error){if(error instanceof Error&&error.message.includes("LOBBY_INVITE_UNAVAILABLE"))throw new ConflictError("Your lobby no longer has an open slot.");throw error;}
  const saved=await db.prepare("SELECT id,lobby_code,inviter_user_id,recipient_user_id,status,created_at,expires_at FROM lobby_invitations WHERE managed_lobby_id=? AND inviter_membership_id=? AND recipient_user_id=? AND status='pending'")
    .bind(lobby.id,lobby.hostMemberId,recipientId).first<InviteRow>();
  if(!saved)throw new ConflictError("Lobby invitation was not created. Refresh and retry.");
  return {...saved,created: saved.id===invite.id};

}

async function requirePendingInvite(db: AccountDatabase, inviteId: string, recipientId: string) {
  await expireInvitations(db);
  const invite = await db.prepare("SELECT id, lobby_code, inviter_user_id, recipient_user_id, status, created_at, expires_at FROM lobby_invitations WHERE id = ? AND recipient_user_id = ? AND status = 'pending'")
    .bind(inviteId, recipientId).first<InviteRow>();
  if (!invite) throw new ConflictError("That lobby invitation is no longer available.");
  return invite;
}

export async function invitationSender(db: AccountDatabase, recipientId: string, inviteId: string) {
  const invite = await db.prepare("SELECT inviter_user_id FROM lobby_invitations WHERE id=? AND recipient_user_id=?").bind(inviteId,recipientId).first<{inviter_user_id:string}>();
  return invite?.inviter_user_id ?? null;
}

export async function cancelLobbyInvitation(db: AccountDatabase, inviterId: string, inviteId: string) {
  const now=Date.now();
  const row=await db.prepare("UPDATE lobby_invitations SET status='cancelled',responded_at=? WHERE id=? AND inviter_user_id=? AND status='pending' AND expires_at>? RETURNING recipient_user_id").bind(now,inviteId,inviterId,now).first<{recipient_user_id:string}>();
  if(!row)throw new ConflictError("This invitation is no longer pending.");
  return row.recipient_user_id;
}

export async function acceptLobbyInvitation(db: AccountDatabase, recipientId: string, inviteId: string, guestId?:string) {
  return acceptManagedInvitation(db, recipientId, inviteId, guestId);
}

export async function declineLobbyInvitation(db: AccountDatabase, recipientId: string, inviteId: string) {
  const invite = await requirePendingInvite(db, inviteId, recipientId);
  const now = Date.now();
  const changed = await db.prepare(`UPDATE lobby_invitations SET status='declined', responded_at=?
    WHERE id=? AND recipient_user_id=? AND status='pending' AND expires_at>? RETURNING id`)
    .bind(now, inviteId, recipientId, now).first();
  if (!changed) throw new ConflictError("That lobby invitation is no longer available.");
  return invite.inviter_user_id;
}

// Resolve availability in one read. The admission transaction still rechecks the seat.
export async function lobbyInvitationInbox(db: AccountDatabase, viewerId: string, now = Date.now()): Promise<LobbyInviteSummary[]> {
  const rows = await db.prepare(`SELECT i.id, i.inviter_user_id, i.lobby_code, i.created_at,
      CASE WHEN i.status='cancelled' THEN MIN(i.expires_at,i.responded_at+30000) ELSE i.expires_at END AS expires_at,
      l.configuration_json,l.mode,
      CASE WHEN l.current_series_id IS NOT NULL THEN 'started'
           WHEN i.status='cancelled' OR l.closed_at IS NOT NULL OR h.left_at IS NOT NULL
             OR h.expires_at<=? THEN 'closed'
           WHEN EXISTS (SELECT 1 FROM lobby_memberships m WHERE m.lobby_id=l.id
             AND m.id<>h.id AND m.left_at IS NULL AND m.expires_at>?) THEN 'full'
           WHEN EXISTS (SELECT 1 FROM lobby_memberships guest WHERE guest.identity_key='account:'||i.recipient_user_id AND guest.left_at IS NULL AND guest.expires_at>?) THEN 'busy'
           WHEN EXISTS (SELECT 1 FROM lobby_memberships guest WHERE guest.identity_key='account:'||i.recipient_user_id AND guest.left_at IS NULL AND guest.expires_at>?) THEN 'busy'
         ELSE 'open' END AS availability
    FROM lobby_invitations i JOIN lobby_sessions l ON l.id=i.managed_lobby_id
    JOIN lobby_memberships h ON h.id=i.inviter_membership_id AND h.lobby_id=l.id
    WHERE i.recipient_user_id=? AND i.expires_at>?
      AND (i.status='pending' OR (i.status='cancelled' AND i.responded_at>?))
      AND NOT EXISTS (SELECT 1 FROM social_hidden_accounts WHERE user_id IN (i.inviter_user_id,i.recipient_user_id))
    ORDER BY i.created_at DESC, i.id LIMIT 100`)
    .bind(now, now, now, viewerId, now, now - 30_000)
    .all<InviteRow & { configuration_json: string; mode: "casual" | "ranked"; availability: LobbyInviteSummary["availability"] }>();
  const invites = rows.results ?? [];
  const accounts = await loadSocialAccounts(db, invites.map(row => row.inviter_user_id));
  const byId = new Map(accounts.map(account => [account.userId, account]));
  return invites.flatMap(row => {
    const inviter = byId.get(row.inviter_user_id);
    if (!inviter) return [];
    const config = JSON.parse(row.configuration_json) as import("./lobby-session").LobbyConfiguration;
    return [{ id: row.id, lobbyCode: row.lobby_code, inviter, mode: row.mode, meta: config.meta, availability: row.availability,
      format: config.structure, rulesFormat: config.format, createdAt: row.created_at, expiresAt: row.expires_at }];
  });
}

/** Outgoing invitations are scoped to this host, not to an easily reused lobby code. */
export async function outgoingLobbyInvitations(db: AccountDatabase, viewerId: string, now=Date.now()):Promise<OutgoingLobbyInviteSummary[]> {
  const rows=await db.prepare(`SELECT i.id,i.lobby_code,i.recipient_user_id,i.created_at,i.expires_at,l.configuration_json,l.mode,
    CASE WHEN l.current_series_id IS NOT NULL THEN 'started'
         WHEN l.closed_at IS NOT NULL OR h.left_at IS NOT NULL OR h.expires_at<=? THEN 'closed'
         WHEN EXISTS(SELECT 1 FROM lobby_memberships m WHERE m.lobby_id=l.id AND m.id<>h.id AND m.left_at IS NULL AND m.expires_at>?) THEN 'full'
         ELSE 'open' END AS availability
    FROM lobby_invitations i JOIN lobby_sessions l ON l.id=i.managed_lobby_id
    JOIN lobby_memberships h ON h.id=i.inviter_membership_id AND h.lobby_id=l.id
    WHERE i.inviter_user_id=? AND i.status='pending' AND i.expires_at>?
      AND NOT EXISTS(SELECT 1 FROM social_hidden_accounts WHERE user_id IN (i.inviter_user_id,i.recipient_user_id))
    ORDER BY i.created_at DESC,i.id LIMIT 100`).bind(now,now,now,viewerId,now)
    .all<InviteRow & {configuration_json:string;mode:"casual"|"ranked";availability:OutgoingLobbyInviteSummary["availability"]}>();
  const accounts=await loadSocialAccounts(db,(rows.results??[]).map(row=>row.recipient_user_id));
  const byId=new Map(accounts.map(account=>[account.userId,account]));
  return (rows.results??[]).flatMap(row=>{
    const recipient=byId.get(row.recipient_user_id);
    if(!recipient)return [];
    const config=JSON.parse(row.configuration_json) as import("./lobby-session").LobbyConfiguration;
    return [{id:row.id,lobbyCode:row.lobby_code,recipient,mode:row.mode,meta:config.meta,
      availability:row.availability,format:config.structure,rulesFormat:config.format,
      createdAt:row.created_at,expiresAt:row.expires_at}];
  });
}

function relationshipTarget(row: RelationshipRow, viewerId: string) {
  return row.user_low === viewerId ? row.user_high : row.user_low;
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
  await expireInvitations(db);
  onlineAccounts = await enrichSocialPresence(db, onlineAccounts);
  const [relationships, lobby] = await Promise.all([
    db.prepare("SELECT user_low, user_high, requested_by, status FROM social_relationships WHERE user_low = ? OR user_high = ? ORDER BY updated_at DESC")
      .bind(viewerId, viewerId).all<RelationshipRow>(),
    activeSocialLobby(db, viewerId),
  ]);
  const hiddenRows = await db.prepare("SELECT user_id FROM social_hidden_accounts").all<{ user_id: string }>();
  const hiddenIds = new Set((hiddenRows.results ?? []).map((row) => row.user_id));
  const relationshipRows = (relationships.results ?? []).filter((row) => !hiddenIds.has(relationshipTarget(row, viewerId)));
  const storedAccounts = await loadSocialAccounts(db, relationshipRows.map(row => relationshipTarget(row, viewerId)));
  const byId = new Map<string, SocialAccountSummary>();
  for (const account of [...storedAccounts, ...onlineAccounts].filter((account) => !hiddenIds.has(account.userId))) {
    const existing = byId.get(account.userId);
    byId.set(account.userId, { ...(existing ?? account), ...account, online: account.online || existing?.online || false });
  }
  const friendIds = new Set<string>();
  const friends: SocialAccountSummary[] = [];
  const incomingRequests: SocialAccountSummary[] = [];
  const outgoingRequests: SocialAccountSummary[] = [];
  for (const row of relationshipRows) {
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
