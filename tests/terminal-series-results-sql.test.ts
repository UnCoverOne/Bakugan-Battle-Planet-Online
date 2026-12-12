import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const migration=(name:string)=>readFileSync("migrations/"+name,"utf8");
function fixture(){
  const db=new DatabaseSync(":memory:");
  db.exec(migration("0001_initial.sql"));
  db.exec(`CREATE TABLE match_seats(code TEXT,player_id TEXT,capability_hash TEXT,capability_version INTEGER,controller_id TEXT,PRIMARY KEY(code,player_id));
    CREATE TABLE match_seat_accounts(code TEXT,player_id TEXT,user_id TEXT,created_at INTEGER,PRIMARY KEY(code,player_id));
    CREATE TABLE admin_resources(resource_type TEXT,resource_id TEXT,data_json TEXT);`);
  for(const name of ["0016_lobby_sessions.sql","0018_lobby_series_bridge.sql","0019_lobby_preparation.sql","0024_terminal_series_results.sql"])db.exec(migration(name));
  return db;
}
function member(db:DatabaseSync,id:string,lobby:string){
  db.prepare("INSERT INTO lobby_memberships(id,lobby_id,identity_key,joined_at,last_seen_at,expires_at) VALUES (?,?,?,100,100,3600100)").run(id,lobby,"guest:"+id);
}
function lobby(db:DatabaseSync,id:string,mode:string){
  db.prepare("INSERT INTO lobby_sessions(id,code,mode,configuration_json,created_at) VALUES (?,?,?,?,100)").run(id,id,mode,JSON.stringify({structure:"bo3",format:"standard",meta:"battle-brawlers"}));
}
test("active online lobby survives intermission, forfeit archives actual scores for both participants",()=>{
  const db=fixture();
  lobby(db,"LOBBY","casual");member(db,"a","LOBBY");member(db,"b","LOBBY");
  db.prepare("UPDATE lobby_sessions SET preparation_json=? WHERE id='LOBBY'").run(JSON.stringify({members:{a:{ready:true,decks:[{}]},b:{ready:true,decks:[{}]}}}));
  const state={id:"series",version:1,phase:"lobby",format:"bo3",lobbyMode:"casual",lobbyRulesFormat:"standard",lobbyMeta:"battle-brawlers",winner:"",series:{p1:0,p2:0},players:[{id:"p1",name:"One",deck:["private"]},{id:"p2",name:"Two"}],log:[]};
  db.prepare("INSERT INTO matches(code,state_json,updated_at) VALUES('GAME',?,100)").run(JSON.stringify(state));
  db.exec("INSERT INTO match_seats VALUES('GAME','p1','secret',1,'controller'),('GAME','p2','secret',1,'controller'); INSERT INTO lobby_series_bindings(id,lobby_id,match_code,start_command_id,host_member_id,host_identity_key,expected_lobby_version,status,created_at) VALUES('series','LOBBY','GAME','start','a','guest:a',3,'initializing',101); INSERT INTO lobby_series_seats VALUES('series','a','p1'),('series','b','p2'); UPDATE lobby_series_bindings SET status='active' WHERE id='series';");
  const save=(value:object)=>db.prepare("UPDATE matches SET state_json=? WHERE code='GAME'").run(JSON.stringify(value));
  const complete=()=>db.exec("UPDATE lobby_series_bindings SET status='completed',final_version=2,completed_at=200 WHERE id='series'");
  save({...state,version:2,phase:"result",winner:"p1",series:{p1:1,p2:0}});
  assert.throws(complete,/LOBBY_SERIES_NOT_COMPLETE/);
  assert.throws(()=>db.exec("UPDATE lobby_sessions SET closed_at=200 WHERE id='LOBBY'"),/LOBBY_ACTIVE_SERIES/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lobby_terminal_results").get()?.n,0);
  save({...state,version:2,phase:"result",winner:"p2",series:{p1:1,p2:0},seriesEnd:{outcome:"winner",winnerId:"p2",forfeitingPlayerId:"p1"},completedGames:[{number:1,outcome:"winner",winnerId:"p1"}]});
  complete();
  const room=db.prepare("SELECT current_series_id,closed_at,previous_series_id FROM lobby_sessions WHERE id='LOBBY'").get();
  assert.equal(room?.current_series_id,null);assert.equal(room?.closed_at,null);assert.equal(room?.previous_series_id,"series");
  db.exec("UPDATE lobby_memberships SET left_at=300,departure_reason='left' WHERE lobby_id='LOBBY';");
  assert.equal(db.prepare("SELECT closed_at FROM lobby_sessions WHERE id='LOBBY'").get()?.closed_at,300);
  const rows=db.prepare("SELECT identity_key,result_json FROM lobby_terminal_results ORDER BY identity_key").all();
  assert.equal(rows.length,2);
  const summary=JSON.parse(String(rows[0].result_json));
  assert.deepEqual(summary.series,{p1:1,p2:0});assert.equal(summary.seriesEnd.winnerId,"p2");assert.equal(summary.players[0].deck,undefined);assert.equal(summary.games.length,1);
  assert.deepEqual(rows.map(row=>row.identity_key),["guest:a","guest:b"]);
  db.close();
});
test("training departure first archives abandonment then closes the empty lobby",()=>{
  const db=fixture();lobby(db,"TRAIN","training");member(db,"a","TRAIN");
  db.prepare("UPDATE lobby_sessions SET preparation_json=? WHERE id='TRAIN'").run(JSON.stringify({members:{a:{ready:true,decks:[{}]}},aiDeck:{id:"bot"}}));
  const state={id:"training",format:"bo3",lobbyMode:"training",phase:"lobby",series:{a:0,bot:0},players:[{id:"a",name:"One"},{id:"bot",name:"Bot"}],log:[]};
  db.prepare("INSERT INTO lobby_training_series(id,lobby_id,membership_id,start_command_id,expected_lobby_version,identity_key,state_json,status,created_at) VALUES('training','TRAIN','a','start',2,'guest:a',?,'active',101)").run(JSON.stringify(state));
  assert.throws(()=>db.exec("UPDATE lobby_sessions SET closed_at=200 WHERE id='TRAIN'"),/LOBBY_ACTIVE_SERIES/);
  db.exec("UPDATE lobby_memberships SET left_at=200,departure_reason='left' WHERE id='a'");
  const room=db.prepare("SELECT current_series_id,closed_at FROM lobby_sessions WHERE id='TRAIN'").get();
  assert.equal(room?.current_series_id,null);assert.equal(room?.closed_at,200);
  const result=db.prepare("SELECT result_json FROM lobby_terminal_results WHERE series_id='training' AND identity_key='guest:a'").get();
  assert.equal(JSON.parse(String(result?.result_json)).seriesEnd.outcome,"abandoned");db.close();
});
