import type { LobbyIdentity } from "./lobby-session";
import { ensureMatchSessionSchema } from "./match-session-schema";

export const MATCH_CAPABILITY_HEADER = "x-match-capability";
export const MATCH_CONTROLLER_HEADER = "x-match-controller";
export const SESSION_REPLACED_CLOSE_CODE = 4001;
export const SESSION_REPLACED_REASON = "Session replaced";

const encoder = new TextEncoder();
const CONTROLLER_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export type MatchSeatCredential = {
  capability_hash: string;
  capability_version: number;
  controller_id: string | null;
};

export function secureMatchCapability(bytes = 24) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function newMatchControllerId() {
  return crypto.randomUUID();
}

export function validMatchControllerId(value: string) {
  return CONTROLLER_ID_PATTERN.test(value);
}

export async function digestMatchCapability(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (item) => item.toString(16).padStart(2, "0")).join("");
}

function hexBytes(value: string) {
  if (!/^[a-f0-9]{64}$/i.test(value)) return null;
  const result = new Uint8Array(32);
  for (let index = 0; index < result.length; index += 1) {
    result[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return result;
}

export function capabilityHashesMatch(left: string, right: string) {
  const leftBytes = hexBytes(left);
  const rightBytes = hexBytes(right);
  if (!leftBytes || !rightBytes) return false;
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
  };
  if (subtle.timingSafeEqual) return subtle.timingSafeEqual(leftBytes, rightBytes);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    difference |= leftBytes[index] ^ rightBytes[index];
  }
  return difference === 0;
}

export async function loadMatchSeatCredential(database: D1Database, code: string, playerId: string) {
  await ensureMatchSessionSchema(database);
  // One consistent indexed membership/seat check instead of a binding query,
  // membership query and separate credential read on every action/broadcast.
  return database.prepare(`SELECT seat.capability_hash, seat.capability_version, seat.controller_id
    FROM match_seats seat
    JOIN lobby_series_bindings binding ON binding.match_code = seat.code AND binding.status = 'active'
    JOIN lobby_series_seats assignment ON assignment.series_id = binding.id AND assignment.player_id = seat.player_id
    JOIN lobby_memberships membership ON membership.id = assignment.membership_id
    JOIN lobby_sessions lobby ON lobby.id = membership.lobby_id AND lobby.current_series_id = binding.id
    WHERE seat.code = ? AND seat.player_id = ?
      AND membership.left_at IS NULL AND membership.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM lobby_series_departures departure
        WHERE departure.series_id = binding.id AND departure.membership_id = membership.id)
    LIMIT 1`).bind(code, playerId, Date.now()).first<MatchSeatCredential>();
}

export async function authenticateMatchSeat(
  database: D1Database,
  request: Request,
  code: string,
  playerId: string,
) {
  const capability = request.headers.get(MATCH_CAPABILITY_HEADER) ?? "";
  const controllerId = request.headers.get(MATCH_CONTROLLER_HEADER) ?? "";
  if (!capability || !validMatchControllerId(controllerId)) return null;

  const suppliedHash = await digestMatchCapability(capability);
  const seat = await loadMatchSeatCredential(database, code, playerId);
  if (!seat || seat.controller_id !== controllerId || !capabilityHashesMatch(seat.capability_hash, suppliedHash)) return null;
  return seat;
}

/**
 * Atomic, D1-backed authorization for an already-connected match socket.
 * Combines current claimed controller, active lobby membership, identity
 * ownership and unexpired/non-banned account or guest session in one query.
 * Never cache this result across commands or private broadcasts.
 */
export async function loadAuthorizedMatchSocketSeat(
  database: D1Database,
  code: string,
  playerId: string,
  identity: LobbyIdentity,
  sessionProof: string,
  now = Date.now(),
) {
  if (!sessionProof) return null;
  await ensureMatchSessionSchema(database);
  const sessionSql = identity.kind === "account"
    ? `EXISTS (SELECT 1 FROM sessions session
        JOIN users account ON account.id = session.user_id
        WHERE session.user_id = ? AND session.token_hash = ? AND session.expires_at > ?
          AND NOT EXISTS (SELECT 1 FROM account_bans ban WHERE ban.user_id = session.user_id))`
    : `EXISTS (SELECT 1 FROM lobby_guest_identities guest
        WHERE guest.id = ? AND guest.token_hash = ? AND guest.expires_at > ?)`;
  return database.prepare(`SELECT seat.capability_hash, seat.capability_version, seat.controller_id
    FROM match_seats seat
    JOIN lobby_series_bindings binding ON binding.match_code = seat.code AND binding.status = 'active'
    JOIN lobby_series_seats assignment ON assignment.series_id = binding.id AND assignment.player_id = seat.player_id
    JOIN lobby_memberships membership ON membership.id = assignment.membership_id
    JOIN lobby_sessions lobby ON lobby.id = membership.lobby_id AND lobby.current_series_id = binding.id
    WHERE seat.code = ? AND seat.player_id = ? AND membership.identity_key = ?
      AND membership.left_at IS NULL AND membership.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM lobby_series_departures departure
        WHERE departure.series_id = binding.id AND departure.membership_id = membership.id)
      AND ${sessionSql}
    LIMIT 1`).bind(code, playerId, `${identity.kind}:${identity.id}`, now, identity.id, sessionProof, now)
    .first<MatchSeatCredential>();
}
