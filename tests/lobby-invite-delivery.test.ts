import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import test from "node:test";
import type { AccountDatabase } from "../lib/account-server";
import { acceptLobbyInvitation, createLobbyInvitation, readLobbyInvitations, resolveLobbyInvitation } from "../lib/lobby-invitations-server";

const now=1_000_000;
const config=JSON.stringify({structure:"bo1",format:"standard",meta:"unlimited"});
function fixture(){
  const sqlite=new DatabaseSync(":memory:");
  for(const name of readdirSync("migrations").filter(name=>name.endsWith(".sql")).sort())
    sqlite.exec(readFileSync("migrations/"+name,"utf8"));
  for(const id of ["host","bob","carol","other"])sqlite.prepare("INSERT INTO users(id,email,password_hash,password_salt,password_iterations,display_name,faction,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(id,id+"@example.invalid","hash","salt",1,id,"Pyrus",now,now);
  const room=(id:string,code:string,identity:string,mode="casual")=>{
    sqlite.prepare("INSERT INTO lobby_sessions(id,code,mode,configuration_json,created_at) VALUES(?,?,?,?,?)").run(id,code,mode,config,now);
    sqlite.prepare("INSERT INTO lobby_memberships(id,lobby_id,identity_key,joined_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)")
      .run(id+"-seat",id,identity,now,now,now+3600000);
  };
  room("room","ABC234","account:host");
  const prepare=(sql:string)=>{
    const statement=sqlite.prepare(sql);
    const bind=(...args:SQLInputValue[])=>({
      first:async()=>statement.get(...args)??null,
      all:async()=>({results:statement.all(...args)}),
      run:async()=>({meta:{changes:Number(statement.run(...args).changes)}}),
      execute:()=>({meta:{changes:Number(statement.run(...args).changes)}}),
    });
    return {bind,...bind()};
  };
  // Execute the entire batch synchronously under a transaction, like D1.
  const db={prepare,batch:async(stmts:{execute():unknown}[])=>{
    sqlite.exec("BEGIN");try{const results=stmts.map(stmt=>stmt.execute());sqlite.exec("COMMIT");return results;}
    catch(error){sqlite.exec("ROLLBACK");throw error;}
  }} as unknown as AccountDatabase;
  const send=(recipient="bob",at=now)=>createLobbyInvitation(db,"host",recipient,"ABC234",at);
  const read=(account:string,guest?:string,at=now)=>readLobbyInvitations(db,account,guest,at);
  const status=(id:string)=>sqlite.prepare("SELECT status FROM lobby_invitations WHERE id=?").get(id)?.status;
  return {sqlite,db,room,send,read,status};
}

test("real migrated database: send, duplicate, offline delivery, participant isolation and atomic acceptance",async()=>{
  const {sqlite,db,send,read,status}=fixture();
  try{
    const first=await send();
    assert.equal(first.created,true);
    const id=first.invitation.id;
    assert.equal(first.invitation.recipient.displayName,"bob");
    assert.equal(first.invitation.recipient.bp,1000);
    const duplicate=await send();
    assert.equal(duplicate.created,false);
    assert.equal(duplicate.invitation.id,id);
    const [host,bob,other]=await Promise.all([read("host"),read("bob"),read("other")]);
    assert.deepEqual(host.outgoing,[first.invitation]);
    assert.equal(bob.invitations[0].id,id);
    assert.equal(bob.invitations[0].inviter.userId,"host");
    assert.deepEqual(other,{invitations:[],outgoing:[]});
    await assert.rejects(acceptLobbyInvitation(db,"other",id,undefined,now),/unavailable/);
    const result=await acceptLobbyInvitation(db,"bob",id,undefined,now);
    assert.equal(result.lobby.code,"ABC234");
    assert.equal(result.created,true);
    assert.equal(status(id),"accepted");
    assert.equal((await acceptLobbyInvitation(db,"bob",id,undefined,now)).created,false);
    assert.deepEqual(await read("host"),{invitations:[],outgoing:[]});
    assert.deepEqual(await read("bob"),{invitations:[],outgoing:[]});
  }finally{sqlite.close();}
});

test("banned, disabled or nonexistent accounts cannot create invitations",async()=>{
  const {sqlite,send,read}=fixture();
  try{
    sqlite.prepare("INSERT INTO account_bans(user_id,banned_at) VALUES(?,?)").run("bob",now);
    await assert.rejects(send(),/accepting/);
    sqlite.exec("DELETE FROM account_bans");
    sqlite.prepare("INSERT INTO social_preferences(user_id,allow_lobby_invites,updated_at) VALUES(?,0,?)").run("bob",now);
    await assert.rejects(send(),/accepting/);
    await assert.rejects(send("missing"),/accepting/);
    assert.deepEqual(await read("host"),{invitations:[],outgoing:[]});
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM lobby_invitations").get()?.n,0);
  }finally{sqlite.close();}
});

test("bans and preferences revoke pending invitations, including direct admission attempts",async()=>{
  const {sqlite,db,send,read,status}=fixture();
  try{
    for(const [restriction,reset] of [
      ["INSERT INTO account_bans(user_id,banned_at) VALUES('host',1000001)","DELETE FROM account_bans"],
      ["INSERT INTO social_preferences(user_id,allow_lobby_invites,updated_at) VALUES('bob',0,1000001)","DELETE FROM social_preferences"],
    ]){
      const {invitation}=await send();
      sqlite.exec(restriction);
      assert.equal(status(invitation.id),"cancelled");
      assert.deepEqual(await read("host"),{invitations:[],outgoing:[]});
      assert.deepEqual(await read("bob"),{invitations:[],outgoing:[]});
      await assert.rejects(acceptLobbyInvitation(db,"bob",invitation.id,undefined,now),/unavailable/);
      sqlite.exec(reset);
    }
  }finally{sqlite.close();}
});

test("directory-only privacy: hidden senders and recipients can deliver, respond and join",async()=>{
  for(const hidden of [["host"],["bob"],["host","bob"]]){
    const {sqlite,db,send,read,status}=fixture();
    try{
      for(const id of hidden)sqlite.prepare("INSERT INTO social_hidden_accounts VALUES(?,?)").run(id,now);
      const {invitation}=await send();
      assert.equal((await read("host")).outgoing[0].id,invitation.id);
      assert.equal((await read("bob")).invitations[0].id,invitation.id);
      assert.deepEqual(await read("other"),{invitations:[],outgoing:[]});
      assert.equal((await acceptLobbyInvitation(db,"bob",invitation.id,undefined,now)).lobby.joined,true);
      assert.equal(status(invitation.id),"accepted");
    }finally{sqlite.close();}
  }
});

test("hiding either participant after creation never revokes an invitation",async()=>{
  const {sqlite,db,send,read,status}=fixture();
  try{
    const {invitation}=await send();
    for(const id of ["host","bob"])sqlite.prepare("INSERT INTO social_hidden_accounts VALUES(?,?)").run(id,now+1);
    assert.equal(status(invitation.id),"pending");
    assert.equal((await read("bob")).invitations[0].id,invitation.id);
    assert.equal((await read("host")).outgoing[0].id,invitation.id);
    assert.equal(await resolveLobbyInvitation(db,"bob",invitation.id,"decline",now+2),"host");
    assert.equal(status(invitation.id),"declined");
  }finally{sqlite.close();}
});

test("cancel, decline, expiry and host departure transition durable records",async()=>{
  const {sqlite,db,send,read,status}=fixture();
  try{
    const first=(await send()).invitation;
    await assert.rejects(resolveLobbyInvitation(db,"bob",first.id,"cancel",now),/pending/);
    assert.equal(await resolveLobbyInvitation(db,"host",first.id,"cancel",now),"bob");
    assert.equal(status(first.id),"cancelled");
    const second=(await send()).invitation;
    await assert.rejects(resolveLobbyInvitation(db,"host",second.id,"decline",now),/pending/);
    assert.equal(await resolveLobbyInvitation(db,"bob",second.id,"decline",now),"host");
    assert.equal(status(second.id),"declined");
    const third=(await send()).invitation;
    assert.deepEqual(await read("host",undefined,third.expiresAt),{invitations:[],outgoing:[]});
    await assert.rejects(acceptLobbyInvitation(db,"bob",third.id,undefined,third.expiresAt),/unavailable/);
    assert.notEqual((await send("bob",third.expiresAt)).invitation.id,third.id);
    assert.equal(status(third.id),"expired");
    sqlite.exec("UPDATE lobby_memberships SET left_at=1400000,departure_reason='left' WHERE id='room-seat'");
    assert.deepEqual(await read("bob"),{invitations:[],outgoing:[]});
  }finally{sqlite.close();}
});

test("competing acceptances, full and guest occupancy are authoritative",async()=>{
  const {sqlite,db,room,send,read}=fixture();
  try{
    const first=(await send()).invitation;
    const second=(await send("carol")).invitation;
    room("guest-room","ABC235","guest:browser");
    assert.equal((await read("bob","browser")).invitations[0].availability,"busy");
    await assert.rejects(acceptLobbyInvitation(db,"bob",first.id,"browser",now),/unavailable/);
    const outcomes=await Promise.allSettled([acceptLobbyInvitation(db,"bob",first.id,undefined,now),acceptLobbyInvitation(db,"carol",second.id,undefined,now)]);
    assert.equal(outcomes.filter(item=>item.status==="fulfilled").length,1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM lobby_memberships WHERE lobby_id='room' AND left_at IS NULL").get()?.n,2);
    const pending=(await read("host")).outgoing;
    assert.equal(pending.length,1);
    assert.equal(pending[0].availability,"full");
  }finally{sqlite.close();}
});

test("ranked invitation and start cancellation",async()=>{
  const {sqlite,db,room,read,status}=fixture();
  try{
    room("ranked","ABC236","account:other","ranked");
    const {invitation}=await createLobbyInvitation(db,"other","bob","ABC236",now);
    assert.equal((await read("bob")).invitations[0].mode,"ranked");
    sqlite.exec("UPDATE lobby_sessions SET current_series_id='series' WHERE id='ranked'");
    assert.equal(status(invitation.id),"cancelled");
    await assert.rejects(acceptLobbyInvitation(db,"bob",invitation.id,undefined,now),/unavailable/);
  }finally{sqlite.close();}
});

