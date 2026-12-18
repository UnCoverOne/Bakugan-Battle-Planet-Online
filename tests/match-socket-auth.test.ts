import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {lobbySocketSessionActive,lobbySocketSessionProof} from "../lib/lobby-identity-server";

function adapter(sqlite:DatabaseSync){
  return {
    prepare(sql:string){
      const statement=sqlite.prepare(sql);
      let bound:(string|number|null)[]=[];
      const query={
        bind(...items:(string|number|null)[]){bound=items;return query;},
        async first<T>(){return (statement.get(...bound)??null) as T|null;},
      };
      return query;
    },
  } as unknown as D1Database;
}
test("a hibernating socket holds only hashed session proof, and logout, expiry and ban revoke it",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try{
    sqlite.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
      CREATE TABLE sessions(user_id TEXT,token_hash TEXT,expires_at INTEGER);
      CREATE TABLE account_bans(user_id TEXT);
      CREATE TABLE lobby_guest_identities(id TEXT,token_hash TEXT,expires_at INTEGER);
      INSERT INTO users VALUES ('alice');`);
    const db=adapter(sqlite);
    const identity={kind:"account" as const,id:"alice"};
    const req=new Request("https://battleplanet.eu/api/game/socket",{headers:{cookie:"bbp_session=a-secret-session-cookie"}});
    const proof=await lobbySocketSessionProof(req,identity);
    assert.ok(proof);
    assert.notEqual(proof,"a-secret-session-cookie");
    assert.ok(!proof?.includes("secret"));
    sqlite.prepare("INSERT INTO sessions VALUES (?,?,?)").run("alice",proof!,4102444800000);
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),true);
    sqlite.exec("INSERT INTO account_bans VALUES ('alice')");
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),false,"a ban revokes the already-open socket");
    sqlite.exec("DELETE FROM account_bans");
    sqlite.exec("DELETE FROM sessions");
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),false,"logout revokes the socket");
    sqlite.prepare("INSERT INTO sessions VALUES (?,?,?)").run("alice",proof!,1);
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),false,"expired sessions cannot command");
    assert.equal(await lobbySocketSessionActive(db,identity,"wrong"),false);
  }finally{sqlite.close();}
});
test("guest sockets are bound to an unexpired hashed guest credential",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try{
    sqlite.exec(`CREATE TABLE lobby_guest_identities(id TEXT,token_hash TEXT,expires_at INTEGER);
      CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE sessions(user_id TEXT,token_hash TEXT,expires_at INTEGER);
      CREATE TABLE account_bans(user_id TEXT);`);
    const db=adapter(sqlite);
    const identity={kind:"guest" as const,id:"guest-1"};
    const req=new Request("https://battleplanet.eu/api/game/socket",{headers:{cookie:"bbp_lobby_guest="+"b".repeat(64)}});
    const proof=await lobbySocketSessionProof(req,identity);
    assert.ok(proof);
    assert.notEqual(proof,"b".repeat(64));
    sqlite.prepare("INSERT INTO lobby_guest_identities VALUES (?,?,?)").run(identity.id,proof!,4102444800000);
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),true);
    sqlite.exec("UPDATE lobby_guest_identities SET expires_at=1");
    assert.equal(await lobbySocketSessionActive(db,identity,proof!),false);
    assert.equal(await lobbySocketSessionProof(new Request(req.url),identity),null);
  }finally{sqlite.close();}
});
