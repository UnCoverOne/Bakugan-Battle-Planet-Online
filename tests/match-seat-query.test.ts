import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {loadMatchSeatCredential,loadAuthorizedMatchSocketSeat} from "../lib/match-seat-auth";
import {hydrateManagedPresence} from "../lib/lobby-series-access";
import type {MatchState} from "../lib/game";

test("one-query seat authorization preserves active-series, lease and departure policy",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  const db={
    prepare(sql:string){
      const statement=sqlite.prepare(sql);
      let bound: (string|number|null)[]=[];
      const query={
        bind(...items:(string|number|null)[]){bound=items;return query;},
        async first<T>(){return (statement.get(...bound)??null) as T|null;},
        async all<T>(){return {results:statement.all(...bound) as T[]};},
        async run(){statement.run(...bound);return {meta:{changes:1}};},
      };
      return query;
    },
  };
  try{
    sqlite.exec(`
      PRAGMA foreign_keys=OFF;
      CREATE TABLE matches(code TEXT PRIMARY KEY);
      CREATE TABLE lobby_sessions(id TEXT PRIMARY KEY,current_series_id TEXT);
      CREATE TABLE lobby_series_bindings(id TEXT PRIMARY KEY,match_code TEXT,status TEXT);
      CREATE TABLE lobby_series_seats(series_id TEXT,player_id TEXT,membership_id TEXT);
      CREATE TABLE lobby_memberships(id TEXT PRIMARY KEY,lobby_id TEXT,identity_key TEXT,last_seen_at INTEGER,left_at INTEGER,expires_at INTEGER);
      CREATE TABLE lobby_series_departures(series_id TEXT,membership_id TEXT);
      INSERT INTO matches VALUES ('ABCDEF');
      INSERT INTO lobby_sessions VALUES ('lobby','series');
      INSERT INTO lobby_series_bindings VALUES ('series','ABCDEF','active');
      INSERT INTO lobby_series_seats VALUES ('series','alice','membership');
      INSERT INTO lobby_memberships VALUES ('membership','lobby','account:alice',1000,NULL,4102444800000);
    `);
    sqlite.exec("CREATE TABLE match_seats(code TEXT,player_id TEXT,capability_hash TEXT,capability_version INTEGER,controller_id TEXT,claimed_at INTEGER,created_at INTEGER,PRIMARY KEY(code,player_id))");
    sqlite.exec("INSERT INTO match_seats VALUES ('ABCDEF','alice','hash',2,'controller',1,1)");
    const credential=await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice");
    assert.equal(credential?.capability_version,2);
    assert.equal(credential?.controller_id,"controller");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","bob"),null);
    sqlite.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
      CREATE TABLE sessions(user_id TEXT,token_hash TEXT,expires_at INTEGER);
      CREATE TABLE account_bans(user_id TEXT);
      CREATE TABLE lobby_guest_identities(id TEXT,token_hash TEXT,expires_at INTEGER);
      INSERT INTO users VALUES ('alice');
      INSERT INTO sessions VALUES ('alice','proof',4102444800000);`);
    const identity={kind:"account" as const,id:"alice"};
    assert.equal((await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",identity,"proof"))?.capability_version,2);
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",identity,"invalid"),null);
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",{kind:"account",id:"bob"},"proof"),null);
    sqlite.exec("INSERT INTO account_bans VALUES ('alice')");
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",identity,"proof"),null,"a ban revokes an open socket");
    sqlite.exec("DELETE FROM account_bans; DELETE FROM sessions;");
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",identity,"proof"),null,"logout revokes an open socket");
    sqlite.exec("INSERT INTO sessions VALUES ('alice','proof',1)");
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",identity,"proof"),null,"expired account sessions are rejected");
    sqlite.exec("UPDATE lobby_memberships SET identity_key='guest:guest-1'; INSERT INTO lobby_guest_identities VALUES ('guest-1','guest-proof',4102444800000)");
    const guest={kind:"guest" as const,id:"guest-1"};
    assert.equal((await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",guest,"guest-proof"))?.capability_version,2);
    sqlite.exec("UPDATE lobby_guest_identities SET expires_at=1");
    assert.equal(await loadAuthorizedMatchSocketSeat(db as unknown as D1Database,"ABCDEF","alice",guest,"guest-proof"),null,"expired guest sessions are rejected");
    sqlite.exec("UPDATE lobby_memberships SET identity_key='account:alice'");
    const state={code:"ABCDEF",players:[{id:"alice",connected:false,lastSeen:0}]} as MatchState;
    assert.equal(await hydrateManagedPresence(db as unknown as D1Database,state,1001),true);
    assert.equal(state.players[0].connected,true);
    assert.equal(state.players[0].lastSeen,1000);
    sqlite.exec("UPDATE lobby_series_bindings SET status='completed'");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice"),null);
    const completed={code:"ABCDEF",players:[{id:"alice",connected:true,lastSeen:0}]} as MatchState;
    assert.equal(await hydrateManagedPresence(db as unknown as D1Database,completed,1001),true);
    assert.equal(completed.players[0].connected,false,"completed series cannot appear online");
    sqlite.exec("UPDATE lobby_series_bindings SET status='active'");
    sqlite.exec("UPDATE lobby_memberships SET expires_at=1");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice"),null);
    sqlite.exec("UPDATE lobby_memberships SET expires_at=4102444800000,left_at=5");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice"),null);
    sqlite.exec("UPDATE lobby_memberships SET left_at=NULL");
    sqlite.exec("INSERT INTO lobby_series_departures VALUES ('series','membership')");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice"),null);
    sqlite.exec("DELETE FROM lobby_series_departures");
    sqlite.exec("UPDATE lobby_sessions SET current_series_id=NULL");
    assert.equal(await loadMatchSeatCredential(db as unknown as D1Database,"ABCDEF","alice"),null);
  }finally{sqlite.close();}
});
