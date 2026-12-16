import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {loadAccountHistoryChanges,syncAccountData} from "../lib/account-data-server";
import {enforceD1RateLimit} from "../lib/request-security";
import {packSocialSnapshot,unpackSocialSnapshot} from "../lib/social-snapshot-transport";
import {getSessionIdentity} from "../lib/account-server";
import type {SocialAccountSummary,SocialSnapshot} from "../lib/social";

function fixture(beforeMigration?:(sql:DatabaseSync)=>void){
  const sql=new DatabaseSync(":memory:");
  for(const name of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort()){
    if(name.startsWith("0031"))beforeMigration?.(sql);
    sql.exec(readFileSync("migrations/"+name,"utf8"));
  }
  const queries:{query:string;rows:number}[]=[];
  function prepare(query:string){
    let values:(string|number|null)[]=[];
    const statement={
      bind(...args:typeof values){values=args;return statement;},
      async all(){const rows=sql.prepare(query).all(...values);queries.push({query,rows:rows.length});return {results:rows,meta:{changes:Number(sql.prepare("SELECT changes() n").get()!.n)}};},
      async first(){return (await statement.all()).results[0]??null;},
      async run(){return statement.all();},
    };return statement;
  }
  const db={prepare,async batch(statements:ReturnType<typeof prepare>[]){sql.exec("BEGIN");try{const results=[];for(const stmt of statements)results.push(await stmt.all());sql.exec("COMMIT");return results;}catch(error){sql.exec("ROLLBACK");throw error;}}} as unknown as D1Database;
  return {sql,db,queries};
}
function user(sql:DatabaseSync,id="a"){
  sql.prepare("INSERT INTO users VALUES(?,?, 'hash','salt',1,?,'Pyrus',1,1)").run(id,id+"@test.invalid",id);
}
function save(sql:DatabaseSync,id:string,label=id){
  const data=JSON.stringify({id,at:"2026-12-16T00:00:00Z",log:[],label});
  sql.prepare(`INSERT INTO user_match_history VALUES('a',?,?,?,1) ON CONFLICT(user_id,event_id) DO UPDATE SET data_json=excluded.data_json`).run(id,data,"2026-12-16T00:00:00Z");
}

test("history migration backfills existing archives; deltas include edits and deletions",async t=>{
  const {sql,db,queries}=fixture(sql=>{user(sql);save(sql,"old");});t.after(()=>sql.close());
  const initial=await loadAccountHistoryChanges(db,"a",null);assert.deepEqual(initial.history.map(x=>x.id),["old"]);
  queries.length=0;const same=await loadAccountHistoryChanges(db,"a",initial.revision);
  assert.equal(same.revision,initial.revision);assert.deepEqual(same.history,[]);
  assert.equal(queries.find(x=>x.query.includes("c.event_id"))?.rows,0);
  save(sql,"old","edited");save(sql,"new");sql.exec("DELETE FROM user_match_history WHERE event_id='old'");
  const next=await loadAccountHistoryChanges(db,"a",initial.revision);
  assert.deepEqual(next.history.map(x=>x.id),["new"]);assert.deepEqual(next.removed,["old"]);
  assert.ok(next.revision>initial.revision);
  sql.exec("DELETE FROM user_match_history; INSERT INTO account_data_reset_versions VALUES('a',1,1)");
  const reset=await loadAccountHistoryChanges(db,"a",next.revision);assert.deepEqual(reset.removed,["new"]);assert.equal(reset.resetVersion,1);
  const restored=await loadAccountHistoryChanges(db,"a",999999);assert.equal(restored.incremental,false);
  sql.exec("DELETE FROM users WHERE id='a'");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM account_history_changes").get()?.n,0);
});

test("history revisions are isolated by account and roll back with failed transactions",async t=>{
  const {sql,db}=fixture();t.after(()=>sql.close());user(sql);user(sql,"b");save(sql,"one");
  const before=await loadAccountHistoryChanges(db,"a",null);
  sql.exec("BEGIN");save(sql,"rollback");sql.exec("ROLLBACK");
  assert.equal((await loadAccountHistoryChanges(db,"a",before.revision)).revision,before.revision);
  assert.deepEqual((await loadAccountHistoryChanges(db,"b",null)).history,[]);
});

test("rate limit returns its own atomic increment and rejects the first excess request",async t=>{
  const {sql,db,queries}=fixture();t.after(()=>sql.close());
  await enforceD1RateLimit(db,"test",2,3600000);await enforceD1RateLimit(db,"test",2,3600000);
  await assert.rejects(enforceD1RateLimit(db,"test",2,3600000),/Too many|rate/i);
  assert.equal(queries.length,3);assert.ok(queries.every(x=>x.query.includes("RETURNING count")));
});

test("small sync reads only submitted entity JSON and retains conflict recovery",async t=>{
  const {sql,db,queries}=fixture();t.after(()=>sql.close());user(sql);
  sql.prepare("INSERT INTO user_data_entities VALUES('a','preferences','main',1,?,NULL,1)").run('{}');
  sql.prepare("INSERT INTO user_data_entities VALUES('a','collection','main',1,?,NULL,1)").run('{"large":"unrelated"}');
  const result=await syncAccountData(db,"a",{schemaVersion:2,resetVersion:0,entities:[{type:"preferences",id:"main",expectedRevision:1,data:{route:"decks"}}],history:[]});
  assert.deepEqual(result.errors,[]);assert.deepEqual(result.conflicts,[]);assert.equal(result.data,null);
  const reads=queries.filter(x=>x.query.includes("SELECT entity_type"));assert.ok(reads.length>=1);assert.ok(reads.every(x=>x.rows<=1));
  const conflict=await syncAccountData(db,"a",{schemaVersion:2,resetVersion:0,entities:[{type:"preferences",id:"main",expectedRevision:1,data:{route:"play"}}],history:[]});
  assert.ok(conflict.conflicts.includes("preferences:main"));assert.ok(conflict.data);
});

test("minimal session identity rejects expired and banned sessions",async t=>{
  const {sql,db}=fixture();t.after(()=>sql.close());user(sql);
  const token="a".repeat(64);const hash=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))).toString("base64url");
  sql.prepare("INSERT INTO sessions VALUES(?,'a',1,?)").run(hash,Date.now()+60000);
  const source=readFileSync("lib/account-server.ts","utf8");const cookie=source.match(/SESSION_COOKIE\s*=\s*"([^"]+)"/)![1];
  const request=new Request("https://example.test",{headers:{cookie:`${cookie}=${token}`}});
  assert.equal((await getSessionIdentity(request,db))?.id,"a");
  sql.exec("INSERT INTO account_bans(user_id,reason,banned_at) VALUES('a','test',1)");assert.equal(await getSessionIdentity(request,db),null);
  sql.exec("DELETE FROM account_bans;UPDATE sessions SET expires_at=1");assert.equal(await getSessionIdentity(request,db),null);
});

test("compact social refresh preserves account artwork and current presence without resending profiles",()=>{
  const account:SocialAccountSummary={userId:"b",displayName:"Brawler",faction:"Pyrus",avatar:"art",titleId:"title",rank:"rank",bp:1000,wins:1,losses:0,winRate:100,online:false,relationship:"none",presence:{kind:"offline"}};
  const snapshot:SocialSnapshot={friends:[],incomingRequests:[],outgoingRequests:[],onlineBrawlers:[],offlineBrawlers:[account],activeLobby:null,unreadCount:0};
  const first=unpackSocialSnapshot(packSocialSnapshot(snapshot,1,null),new Map());
  const active={...snapshot,offlineBrawlers:[],onlineBrawlers:[{...account,online:true,presence:{kind:"online" as const}}]};
  const packed=packSocialSnapshot(active,1,1);assert.equal(packed.accounts,undefined);
  assert.deepEqual(unpackSocialSnapshot(packed,first.accounts).snapshot,active);
  assert.throws(()=>unpackSocialSnapshot(packed,new Map()),/directory/);
});
