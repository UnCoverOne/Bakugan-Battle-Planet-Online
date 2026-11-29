import type {LobbyIdentity} from "./lobby-session";
import {AuthorizationError} from "./server-errors";
import {buildSeriesResult, type ResultSnapshot} from "./series-result-model";

export async function recoverLobbyResult(database:D1Database,identity:LobbyIdentity,membershipId:string,seriesId:string){
  const key=identity.kind+":"+identity.id;
  const row=await database.prepare(`SELECT result_json,player_id FROM lobby_terminal_results WHERE series_id=? AND membership_id=? AND identity_key=?`)
    .bind(seriesId,membershipId,key).first<{result_json:string;player_id:string}>();
  if(!row)throw new AuthorizationError("No terminal result for this membership.");
  return buildSeriesResult(JSON.parse(row.result_json) as ResultSnapshot,row.player_id);
}

/** Historical seat ownership, not active membership, authorizes result access. */
export async function recoverSeriesResult(database:D1Database,identity:LobbyIdentity,seriesId:string){
  const row=await database.prepare(`SELECT result_json,player_id FROM lobby_terminal_results WHERE series_id=? AND identity_key=? ORDER BY membership_id LIMIT 1`)
    .bind(seriesId,identity.kind+":"+identity.id).first<{result_json:string;player_id:string}>();
  if(!row)return null;
  return buildSeriesResult(JSON.parse(row.result_json) as ResultSnapshot,row.player_id);
}
