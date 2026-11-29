import type {LobbyIdentity} from "./lobby-session";
import {AuthorizationError} from "./server-errors";
import {buildSeriesResult, type ResultSnapshot} from "./series-result-model";
import {normalizeProfileAvatar} from "./profile-customization";

export async function recoverLobbyResult(database:D1Database,identity:LobbyIdentity,membershipId:string,seriesId:string){
  const key=identity.kind+":"+identity.id;
  const row=await database.prepare(`SELECT result_json,player_id FROM lobby_terminal_results WHERE series_id=? AND membership_id=? AND identity_key=?`)
    .bind(seriesId,membershipId,key).first<{result_json:string;player_id:string}>();
  if(!row)throw new AuthorizationError("No terminal result for this membership.");
  return enrichResult(database,identity,row);
}

/** Historical seat ownership, not active membership, authorizes result access. */
export async function recoverSeriesResult(database:D1Database,identity:LobbyIdentity,seriesId:string){
  const row=await database.prepare(`SELECT result_json,player_id FROM lobby_terminal_results WHERE series_id=? AND identity_key=? ORDER BY membership_id LIMIT 1`)
    .bind(seriesId,identity.kind+":"+identity.id).first<{result_json:string;player_id:string}>();
  if(!row)return null;
  return enrichResult(database,identity,row);
}

async function enrichResult(database:D1Database,identity:LobbyIdentity,row:{result_json:string;player_id:string}){
  const snapshot=JSON.parse(row.result_json) as ResultSnapshot;
  const players=snapshot.players??[];
  // Fetch only public identity fields, never return private profile data or deck contents.
  for(const player of players){
    if(player.id===row.player_id&&identity.kind==="account"&&!player.userId)player.userId=identity.id;
    if(!player.userId)continue;
    const profile=await database.prepare(`SELECT u.faction, CASE WHEN json_valid(e.data_json) THEN json_extract(e.data_json,'$.avatar') END AS avatar
      FROM users u LEFT JOIN user_data_entities e ON e.user_id=u.id AND e.entity_type='profile' AND e.entity_id='main' AND e.deleted_at IS NULL
      LEFT JOIN account_bans b ON b.user_id=u.id WHERE u.id=? AND b.user_id IS NULL`).bind(player.userId).first<{faction:string;avatar:string|null}>();
    if(profile){player.faction=profile.faction;player.avatar=normalizeProfileAvatar(profile.avatar);}else{delete player.userId;}
  }
  if(identity.kind==="account"){
    const record=await database.prepare(`SELECT replay_id FROM match_replay_participants WHERE user_id=? AND replay_id=?`).bind(identity.id,snapshot.id).first<{replay_id:string}>();
    if(record)snapshot.recordId=record.replay_id;
  }
  return buildSeriesResult(snapshot,row.player_id);
}
