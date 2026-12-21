import type {LobbyIdentity} from "./lobby-session";

/** A WebSocket never grants membership or bypasses a pending managed-series departure. */
export const LOBBY_SOCKET_MEMBER_SQL=
  "SELECT 1 AS allowed FROM lobby_memberships m JOIN lobby_sessions l ON l.id=m.lobby_id "+
  "WHERE m.id=? AND m.lobby_id=? AND m.identity_key=? AND m.left_at IS NULL AND m.expires_at>? "+
  "AND l.closed_at IS NULL AND NOT EXISTS(SELECT 1 FROM lobby_series_departures d "+
  "WHERE d.series_id=l.current_series_id AND d.membership_id=m.id)";

export async function activeLobbySocketMember(database:D1Database,identity:LobbyIdentity,lobbyId:string,membershipId:string,now=Date.now()){
  const row=await database.prepare(LOBBY_SOCKET_MEMBER_SQL)
    .bind(membershipId,lobbyId,identity.kind+":"+identity.id,now).first<{allowed:number}>();
  return Boolean(row);
}
