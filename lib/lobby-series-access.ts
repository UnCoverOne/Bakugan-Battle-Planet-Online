import type { MatchState } from "./game";
import { LOBBY_DISCONNECTED_AFTER_MS, type LobbyIdentity } from "./lobby-session";

export type ManagedSeriesBinding = { id: string; lobby_id: string; match_code: string; status: "initializing" | "active" | "completed"; start_command_id: string };

export async function managedSeriesForCode(database: D1Database, code: string) {
  return database.prepare("SELECT id, lobby_id, match_code, status, start_command_id FROM lobby_series_bindings WHERE match_code = ?")
    .bind(code).first<ManagedSeriesBinding>();
}

export async function managedSeatAllowed(database: D1Database, code: string, playerId: string, now = Date.now()) {
  const binding = await managedSeriesForCode(database, code);
  if (!binding || binding.status !== "active") return false;
  const row = await database.prepare(`SELECT 1 AS allowed FROM lobby_series_seats s
    JOIN lobby_memberships m ON m.id = s.membership_id JOIN lobby_sessions l ON l.id = m.lobby_id
    WHERE s.series_id = ? AND s.player_id = ? AND m.left_at IS NULL AND m.expires_at > ?
      AND l.current_series_id = s.series_id AND NOT EXISTS (
        SELECT 1 FROM lobby_series_departures d WHERE d.series_id = s.series_id AND d.membership_id = m.id)`)
    .bind(binding.id, playerId, now).first();
  return Boolean(row);
}


/** Managed game presence is application-wide. A match WebSocket closing
 * because the player visits Decks/Compendium must not start a disconnect
 * forfeit timer. Use the authoritative lobby heartbeat instead. */
export async function hydrateManagedPresence(database: D1Database, state: MatchState, now = Date.now()) {
  // Preserve the managed-only boundary while loading membership heartbeats
  // with one query; the LEFT JOIN also distinguishes an empty series from no series.
  const response = await database.prepare(`SELECT b.status, s.player_id, m.last_seen_at, m.expires_at, m.left_at,
    EXISTS (SELECT 1 FROM lobby_series_departures d WHERE d.series_id = b.id AND d.membership_id = m.id) AS departing
    FROM lobby_series_bindings b
    LEFT JOIN lobby_series_seats s ON s.series_id = b.id
    LEFT JOIN lobby_memberships m ON m.id = s.membership_id
    WHERE b.match_code = ?`)
    .bind(state.code).all<{ status: ManagedSeriesBinding["status"]; player_id: string | null;
      last_seen_at: number | null; expires_at: number | null; left_at: number | null; departing: number }>();
  const rows = response.results ?? [];
  if (!rows.length) return false;
  const status = rows[0].status;
  const byPlayer = new Map(rows.filter((row) => row.player_id != null).map(row => [row.player_id!, row]));
  for (const player of state.players) {
    const row = byPlayer.get(player.id);
    player.connected = Boolean(row && status === "active" && row.left_at == null && !row.departing &&
      Number(row.expires_at) > now && now - Number(row.last_seen_at) < LOBBY_DISCONNECTED_AFTER_MS);
    if (row?.last_seen_at != null) player.lastSeen = row.last_seen_at;
  }
  return true;
}

/** A controller capability does not transfer account or guest membership. */
export async function managedIdentityOwnsSeat(database:D1Database,code:string,playerId:string,identity:LobbyIdentity,now=Date.now()){
  const row=await database.prepare(`SELECT 1 AS allowed FROM lobby_series_bindings b
    JOIN lobby_series_seats s ON s.series_id=b.id JOIN lobby_memberships m ON m.id=s.membership_id
    JOIN lobby_sessions l ON l.id=m.lobby_id WHERE b.match_code=? AND b.status='active' AND s.player_id=?
    AND m.identity_key=? AND m.left_at IS NULL AND m.expires_at>? AND l.current_series_id=b.id
    AND NOT EXISTS(SELECT 1 FROM lobby_series_departures d WHERE d.series_id=b.id AND d.membership_id=m.id)`)
    .bind(code,playerId,`${identity.kind}:${identity.id}`,now).first();
  return Boolean(row);
}
