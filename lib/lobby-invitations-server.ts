import type {AccountDatabase} from "./account-server";
import {createLobbySessionService} from "./lobby-session-server";
import {AuthorizationError,ConflictError,ValidationError} from "./server-errors";
import type {LobbyConfiguration} from "./lobby-session";
import {SOCIAL_INVITE_TTL_MS,type LobbyInviteSummary,type OutgoingLobbyInviteSummary,type SocialAccountSummary} from "./social";
import {rankForBp} from "./ranked";

const LIMIT=100;
type Row={id:string; direction:"incoming"|"outgoing"; lobby_code:string; created_at:number; expires_at:number; configuration_json:string; mode:"casual"|"ranked"; availability:LobbyInviteSummary["availability"]; peer_id:string;display_name:string;faction:string;profile_json:string|null;bp:number|null;wins:number|null;losses:number|null};

/** One consistent D1 read; display data is optional and cannot suppress a valid invitation. */
export async function readLobbyInvitations(db:AccountDatabase,viewerId:string,guestId?:string,now=Date.now(),onlyId?:string){
  const rows=await db.prepare(`WITH incoming AS (
    SELECT i.*, 'incoming' AS direction, inviter_user_id AS peer_id FROM lobby_invitations i
    WHERE recipient_user_id=? AND status='pending' AND expires_at>? AND (? IS NULL OR id=?)
    ORDER BY created_at DESC,id LIMIT ?
  ), outgoing AS (
    SELECT i.*, 'outgoing' AS direction, recipient_user_id AS peer_id FROM lobby_invitations i
    WHERE inviter_user_id=? AND status='pending' AND expires_at>? AND (? IS NULL OR id=?)
    ORDER BY created_at DESC,id LIMIT ?
  ), invitations AS (SELECT * FROM incoming UNION ALL SELECT * FROM outgoing)
  SELECT i.id,i.direction,i.lobby_code,i.created_at,i.expires_at,l.configuration_json,l.mode,i.peer_id,
    CASE WHEN l.current_series_id IS NOT NULL THEN 'started'
      WHEN l.closed_at IS NOT NULL OR h.left_at IS NOT NULL OR h.expires_at<=? THEN 'closed'
      WHEN EXISTS(SELECT 1 FROM lobby_memberships m WHERE m.lobby_id=l.id AND m.id<>h.id AND m.left_at IS NULL) THEN 'full'
      WHEN EXISTS(SELECT 1 FROM lobby_memberships m WHERE m.left_at IS NULL AND (m.identity_key='account:'||i.recipient_user_id OR (i.direction='incoming' AND m.identity_key=?))) THEN 'busy'
      ELSE 'open' END AS availability,u.display_name,u.faction,p.data_json AS profile_json,r.bp,s.wins,s.losses
  FROM invitations i JOIN lobby_sessions l ON l.id=i.managed_lobby_id
  JOIN lobby_memberships h ON h.id=i.inviter_membership_id AND h.lobby_id=l.id
  JOIN lobby_invitation_accounts sender ON sender.id=i.inviter_user_id
  JOIN lobby_invitation_accounts receiver ON receiver.id=i.recipient_user_id AND receiver.accepts_invites=1
  JOIN users u ON u.id=i.peer_id
  LEFT JOIN user_data_entities p ON p.user_id=u.id AND p.entity_type='profile' AND p.entity_id='main' AND p.deleted_at IS NULL
  LEFT JOIN ranked_ratings r ON r.user_id=u.id LEFT JOIN account_match_stats s ON s.user_id=u.id
  ORDER BY i.created_at DESC,i.id`)
  .bind(viewerId,now,onlyId??null,onlyId??null,LIMIT,viewerId,now,onlyId??null,onlyId??null,LIMIT,now,guestId?"guest:"+guestId:"").all<Row>();
  const invitations:LobbyInviteSummary[]=[],outgoing:OutgoingLobbyInviteSummary[]=[];
  for(const row of rows.results??[]){
    let profile:Record<string,unknown>={};
    try{const parsed=JSON.parse(row.profile_json??"{}");if(parsed&&typeof parsed==="object")profile=parsed;}catch{/* Optional metadata. */}
    const bp=row.bp??1000,wins=row.wins??0,losses=row.losses??0;
    const account:SocialAccountSummary={userId:row.peer_id,displayName:row.display_name,faction:row.faction,
      avatar:typeof profile.avatar==="string"?profile.avatar:"",titleId:typeof profile.titleId==="string"?profile.titleId:"battle-planet-brawler",
      rank:rankForBp(bp),bp,wins,losses,winRate:wins+losses?Math.round(wins/(wins+losses)*1000)/10:0,online:false,presence:{kind:"offline"},relationship:"none"};
    const config=JSON.parse(row.configuration_json) as LobbyConfiguration;
    const summary={id:row.id,lobbyCode:row.lobby_code,mode:row.mode,meta:config.meta,format:config.structure,rulesFormat:config.format,availability:row.availability,createdAt:row.created_at,expiresAt:row.expires_at};
    if(row.direction==="incoming")invitations.push({...summary,inviter:account});else outgoing.push({...summary,recipient:account});
  }
  return {invitations,outgoing};
}

export async function createLobbyInvitation(db:AccountDatabase,inviterId:string,recipientId:string,lobbyCode:string,now=Date.now()){
  if(!recipientId||inviterId===recipientId)throw new ValidationError("Choose another Brawler.");
  if(!await db.prepare("SELECT id FROM lobby_invitation_accounts WHERE id=?").bind(inviterId).first())throw new AuthorizationError("Your account is not eligible to send lobby invitations.");
  if(!await db.prepare("SELECT id FROM lobby_invitation_accounts WHERE id=? AND accepts_invites=1").bind(recipientId).first())throw new AuthorizationError("That Brawler is not accepting lobby invitations.");
  const service=createLobbySessionService(db,()=>now);
  await service.expire({kind:"account",id:inviterId});await service.expire({kind:"account",id:recipientId});
  const room=await service.read({kind:"account",id:inviterId},false);
  if(!room||room.code!==lobbyCode||room.mode==="training"||room.currentSeriesId||room.members.length!==1)throw new ConflictError("Your lobby no longer has an open slot.");
  const hostId=room.members[0].id,id=crypto.randomUUID();
  try{
    await db.batch([
      db.prepare("UPDATE lobby_invitations SET status='expired',responded_at=? WHERE status='pending' AND expires_at<=? AND (inviter_user_id=? OR recipient_user_id=?)").bind(now,now,inviterId,recipientId),
      db.prepare(`INSERT INTO lobby_invitations(id,lobby_code,inviter_user_id,recipient_user_id,status,created_at,expires_at,managed_lobby_id,inviter_membership_id)
      SELECT ?,?,?,?,'pending',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM lobby_memberships WHERE identity_key=? AND left_at IS NULL)
      AND (SELECT COUNT(*) FROM lobby_invitations WHERE inviter_user_id=? AND status='pending' AND expires_at>?) < ?
      AND (SELECT COUNT(*) FROM lobby_invitations WHERE recipient_user_id=? AND status='pending' AND expires_at>?) < ?
      ON CONFLICT(managed_lobby_id,inviter_membership_id,recipient_user_id) WHERE status='pending' DO NOTHING`)
      .bind(id,lobbyCode,inviterId,recipientId,now,now+SOCIAL_INVITE_TTL_MS,room.id,hostId,"account:"+recipientId,inviterId,now,LIMIT,recipientId,now,LIMIT)
    ]);
  }catch(error){
    if(error instanceof Error&&error.message.includes("LOBBY_INVITE_POLICY"))throw new AuthorizationError("Lobby invitations are unavailable for these accounts.");
    if(error instanceof Error&&error.message.includes("LOBBY_INVITE_UNAVAILABLE"))throw new ConflictError("Your lobby no longer has an open slot.");
    throw error;
  }
  const saved=await db.prepare("SELECT id FROM lobby_invitations WHERE managed_lobby_id=? AND inviter_membership_id=? AND recipient_user_id=? AND status='pending' AND expires_at>?").bind(room.id,hostId,recipientId,now).first<{id:string}>();
  if(!saved)throw new ConflictError("Invitation unavailable. The Brawler may already be in a lobby or have too many pending invitations.");
  const {outgoing}=await readLobbyInvitations(db,inviterId,undefined,now,saved.id);
  if(!outgoing[0])throw new ConflictError("The invitation is no longer available.");
  return {invitation:outgoing[0],created:saved.id===id};
}

export async function resolveLobbyInvitation(db:AccountDatabase,viewerId:string,inviteId:string,action:"cancel"|"decline",now=Date.now()){
  const owner=action==="cancel"?"inviter_user_id":"recipient_user_id",peer=action==="cancel"?"recipient_user_id":"inviter_user_id";
  const changed=await db.prepare(`UPDATE lobby_invitations SET status=?,responded_at=? WHERE id=? AND ${owner}=? AND status='pending' AND expires_at>? RETURNING ${peer} AS peer_id`).bind(action==="cancel"?"cancelled":"declined",now,inviteId,viewerId,now).first<{peer_id:string}>();
  if(!changed)throw new ConflictError("That lobby invitation is no longer pending.");
  return changed.peer_id;
}

/** Admission and invitation acceptance are one transaction. The usual
 * membership uniqueness and capacity triggers still govern the insert. */
export async function acceptLobbyInvitation(db:AccountDatabase,userId:string,inviteId:string,guestId?:string,now=Date.now()){
  const service=createLobbySessionService(db,()=>now);
  await service.expire({kind:"account",id:userId});
  if(guestId)await service.expire({kind:"guest",id:guestId});
  const inviter=await db.prepare("SELECT inviter_user_id FROM lobby_invitations WHERE id=? AND recipient_user_id=?").bind(inviteId,userId).first<{inviter_user_id:string}>();
  if(inviter)await service.expire({kind:"account",id:inviter.inviter_user_id});
  const membershipId=crypto.randomUUID();
  const prior=()=>db.prepare(`SELECT i.accepted_membership_id AS membership_id,i.inviter_user_id,l.code,l.configuration_json
    FROM lobby_invitations i JOIN lobby_sessions l ON l.id=i.managed_lobby_id
    JOIN lobby_memberships m ON m.id=i.accepted_membership_id AND m.lobby_id=l.id
    WHERE i.id=? AND i.recipient_user_id=? AND i.status='accepted' AND m.identity_key=? AND m.left_at IS NULL
      AND m.expires_at>? AND l.closed_at IS NULL`).bind(inviteId,userId,"account:"+userId,now).first<{membership_id:string;inviter_user_id:string;code:string;configuration_json:string}>();
  let row=await prior();
  let created=false;
  if(!row){
    try{
      const results=await db.batch([
        db.prepare(`INSERT INTO lobby_memberships(id,lobby_id,identity_key,joined_at,last_seen_at,expires_at)
          SELECT ?,l.id,?,?,?,? FROM lobby_invitations i JOIN lobby_sessions l ON l.id=i.managed_lobby_id
          JOIN lobby_memberships h ON h.id=i.inviter_membership_id AND h.lobby_id=l.id
          WHERE i.id=? AND i.recipient_user_id=? AND i.status='pending' AND i.expires_at>?
          AND l.closed_at IS NULL AND l.current_series_id IS NULL AND l.mode<>'training'
          AND h.identity_key='account:'||i.inviter_user_id AND h.left_at IS NULL AND h.expires_at>?
          AND h.sequence=(SELECT MIN(sequence) FROM lobby_memberships WHERE lobby_id=l.id AND left_at IS NULL)
          AND (SELECT COUNT(*) FROM lobby_memberships WHERE lobby_id=l.id AND left_at IS NULL)=1
          AND NOT EXISTS(SELECT 1 FROM lobby_memberships WHERE identity_key IN (?,?) AND left_at IS NULL)
          AND EXISTS(SELECT 1 FROM lobby_invitation_accounts WHERE id=i.inviter_user_id)
          AND EXISTS(SELECT 1 FROM lobby_invitation_accounts WHERE id=i.recipient_user_id AND accepts_invites=1)`)
          .bind(membershipId,"account:"+userId,now,now,now+3600000,inviteId,userId,now,now,"account:"+userId,guestId?"guest:"+guestId:""),
        db.prepare(`UPDATE lobby_invitations SET status='accepted',responded_at=?,accepted_membership_id=?
          WHERE id=? AND recipient_user_id=? AND status='pending' AND EXISTS(
          SELECT 1 FROM lobby_memberships WHERE id=? AND lobby_id=lobby_invitations.managed_lobby_id AND identity_key=?)`)
          .bind(now,membershipId,inviteId,userId,membershipId,"account:"+userId),
      ]);
      created=Boolean(results[1]?.meta.changes);
    }catch(error){
      const existing=await prior();
      if(!existing){
        if(error instanceof Error&&/LOBBY_|UNIQUE constraint failed: lobby_memberships/.test(error.message))throw new ConflictError("Lobby unavailable or you already belong to a lobby.");
        throw error;
      }
    }
    row=await prior();
  }
  if(!row)throw new ConflictError("Invitation unavailable or you already belong to a lobby.");
  const config=JSON.parse(row.configuration_json) as LobbyConfiguration;
  return {senderId:row.inviter_user_id,created,lobby:{code:row.code,format:config.structure,rulesFormat:config.format,openSlots:0,joined:true}};
}

