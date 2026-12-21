import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import test from "node:test";
import {activeLobbySocketMember} from "../lib/lobby-realtime-access";

const source=(path:string)=>readFileSync(path,"utf8");
const fixture=()=>{
  const sql=new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE lobby_sessions(id TEXT PRIMARY KEY, closed_at INTEGER, current_series_id TEXT);
    CREATE TABLE lobby_memberships(id TEXT PRIMARY KEY,lobby_id TEXT,identity_key TEXT,left_at INTEGER,expires_at INTEGER);
    CREATE TABLE lobby_series_departures(series_id TEXT,membership_id TEXT);
    INSERT INTO lobby_sessions VALUES('room',NULL,NULL);
    INSERT INTO lobby_sessions VALUES('other',NULL,NULL);
    INSERT INTO lobby_memberships VALUES('seat','room','guest:alice',NULL,10000);`);
  const database={prepare(query:string){return{bind(...values:(string|number|null)[]){return{async first(){return sql.prepare(query).get(...values)??null;}};}};}} as unknown as D1Database;
  return {sql,database};
};

test("live lobby sockets accept only an active membership in exactly the right room and identity",async t=>{
  const {sql,database}=fixture();t.after(()=>sql.close());
  const alice={kind:"guest" as const,id:"alice"};
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",1000),true);
  assert.equal(await activeLobbySocketMember(database,alice,"other","seat",1000),false);
  assert.equal(await activeLobbySocketMember(database,{kind:"guest",id:"bob"},"room","seat",1000),false);
  assert.equal(await activeLobbySocketMember(database,{kind:"account",id:"alice"},"room","seat",1000),false);
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",10000),false);
  sql.exec("UPDATE lobby_memberships SET left_at=1001 WHERE id='seat'");
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",2000),false);
  sql.exec("UPDATE lobby_memberships SET left_at=NULL;UPDATE lobby_sessions SET closed_at=1000 WHERE id='room'");
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",2000),false);
});

test("series departure revokes lobby invalidations while other room members remain authorized",async t=>{
  const {sql,database}=fixture();t.after(()=>sql.close());
  const alice={kind:"guest" as const,id:"alice"};
  sql.exec("UPDATE lobby_sessions SET current_series_id='series' WHERE id='room'");
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",2000),true);
  sql.exec("INSERT INTO lobby_series_departures VALUES('series','seat')");
  assert.equal(await activeLobbySocketMember(database,alice,"room","seat",2000),false);
});

test("lobby socket upgrades verify cookies, current membership, proof and origin",()=>{
  const worker=source("worker/index.ts");
  const upgrade=worker.split('if (url.pathname === "/api/lobby/socket") {')[1]?.split('if (url.pathname === "/api/social/socket")')[0];
  assert.ok(upgrade);
  assert.match(upgrade,/assertSameOrigin\(sanitizedRequest\)/);
  assert.match(upgrade,/resolveLobbyIdentities\(env.DB,sanitizedRequest\)/);
  assert.match(upgrade,/service.activeMembership\(identity\)/);
  assert.match(upgrade,/service.heartbeat\(identity,member.id\)/);
  assert.match(upgrade,/lobbySocketSessionProof\(sanitizedRequest,identity\)/);
  assert.match(upgrade,/lobbySocketSessionActive\(env.DB,identity,proof\)/);
  const channel=worker.split("export class LobbyRoom {")[1]?.split("const FORWARDED_MATCH_URL_HEADER")[0];
  assert.ok(channel);
  assert.match(channel,/activeLobbySocketMember\(/);
  assert.match(channel,/lobbySocketSessionActive\(/);
  assert.match(channel,/socket.send\(JSON.stringify\(\{type\}\)\)/);
  assert.doesNotMatch(channel,/preparation_json|controllerId|capabilityHash|deckPreview/);
});

test("production and preview share the new hibernating Durable Object migration",()=>{
  const config=JSON.parse(source("wrangler.jsonc"));
  assert.equal(config.durable_objects.bindings.find((binding:{name:string})=>binding.name==="LOBBY_ROOMS")?.class_name,"LobbyRoom");
  assert.equal(config.previews.durable_objects.bindings.find((binding:{name:string})=>binding.name==="LOBBY_ROOMS")?.class_name,"LobbyRoom");
  assert.deepEqual(config.migrations.at(-1),{tag:"v3",new_sqlite_classes:["LobbyRoom"]});
});

test("all lobby and chat writes invalidate peers after committing, with a slow HTTP fallback",()=>{
  const session=source("app/api/lobby/session/route.ts");
  const chat=source("app/api/lobby/chat/route.ts");
  const social=source("app/api/social/route.ts");
  const provider=source("components/application/LobbySessionProvider.tsx");
  const chatProvider=source("components/application/LobbyChatProvider.tsx");
  assert.match(session,/heartbeat-only/);
  assert.match(session,/await scheduleLobbySignal\(roomId,"lobby.changed"\)/);
  assert.match(chat,/await scheduleLobbySignal\(page.lobbyId,"lobby.chat-changed"\)/);
  assert.match(social,/await scheduleLobbySignal\(room.id,"lobby.changed"\)/);
  assert.match(provider,/SOCKET_RECONCILE_MS=45000/);
  assert.match(provider,/window.dispatchEvent\(new Event\("bbp:lobby-chat-changed"\)\)/);
  assert.match(provider,/realtimeRef.current/);
  assert.match(provider,/commandRevision.current/);
  assert.match(provider,/queuedRefresh.current/);
  assert.match(provider,/heartbeatPending.current/);
  assert.match(chatProvider,/realtimeRef.current\?30000:views.current>0\?3000:12000/);
});
