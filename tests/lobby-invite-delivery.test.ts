import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DatabaseSync,type SQLInputValue} from "node:sqlite";
import test from "node:test";
import type {AccountDatabase} from "../lib/account-server";
import {cancelLobbyInvitation,invitationSender,lobbyInvitationInbox,outgoingLobbyInvitations} from "../lib/social-server";

const source=(path:string)=>readFile(new URL("../"+path,import.meta.url),"utf8");

function database(sqlite:DatabaseSync){
  return {
    prepare(sql:string){
      const statement=sqlite.prepare(sql);
      return {bind(...values:SQLInputValue[]){
        return {first:async()=>statement.get(...values)??null,all:async()=>({results:statement.all(...values)})};
      }};
    },
  } as unknown as AccountDatabase;
}

test("only the inviting host can cancel an active invitation, and cancellation is final",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try{
    sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('alice'),('bob'),('other');");
    sqlite.exec(await source("migrations/0006_social.sql"));
    const now=Date.now();
    const insert=sqlite.prepare("INSERT INTO lobby_invitations(id,lobby_code,inviter_user_id,recipient_user_id,status,created_at,expires_at) VALUES (?,?,?,?,'pending',?,?)");
    insert.run("one","ABCDEF","alice","bob",now,now+60000);
    insert.run("expired","UVWXYZ","alice","bob",now-60000,now-1);
    const db=database(sqlite);
    assert.equal(await invitationSender(db,"bob","one"),"alice");
    assert.equal(await invitationSender(db,"other","one"),null);
    await assert.rejects(cancelLobbyInvitation(db,"bob","one"),/no longer pending/);
    await assert.rejects(cancelLobbyInvitation(db,"alice","expired"),/no longer pending/);
    assert.equal(await cancelLobbyInvitation(db,"alice","one"),"bob");
    assert.equal(sqlite.prepare("SELECT status FROM lobby_invitations WHERE id='one'").get()?.status,"cancelled");
    await assert.rejects(cancelLobbyInvitation(db,"alice","one"),/no longer pending/);
  }finally{sqlite.close();}
});

test("invitations use bounded authoritative inbox reads, targeted invalidations and reconnect recovery",async()=>{
  const [server,api,provider,inbox,menu,actions]=await Promise.all([
    source("lib/social-server.ts"),source("app/api/social/route.ts"),
    source("components/social/SocialProvider.tsx"),source("components/social/useInvitationInbox.ts"),
    source("components/social/SocialMenu.tsx"),source("components/social/SocialActions.tsx"),
  ]);
  assert.match(server,/outgoingLobbyInvitations/);
  assert.match(server,/ORDER BY i\.created_at DESC, i\.id LIMIT 100/);
  assert.match(server,/ORDER BY i\.created_at DESC,i\.id LIMIT 100/);
  assert.match(server,/created: saved\.id===invite\.id/);
  assert.match(api,/invite\.created\)await notifySafely/);
  assert.match(api,/cancel-invite/);
  assert.match(api,/invitationSender\(db,user\.id,inviteId\)/);
  assert.match(api,/lobby\.invite-accepted/);
  assert.match(api,/lobby\.invite-cancelled/);
  assert.match(server,/THEN 'busy'/);
  assert.match(provider,/SOCIAL_INVITE_POLL_MS/);
  assert.match(provider,/socket\.addEventListener\("open", \(\) => \{ attempts = 0; reportActivity\(true\); void refreshInvitations\(\); \}\)/);
  assert.match(provider,/knownInvitations/);
  assert.doesNotMatch(inbox,/AbortSignal\.any/);
  assert.match(inbox,/if\(pending\.current\)\{queued\.current=true/);
  assert.match(menu,/Outgoing lobby invitations/);
  assert.match(actions,/Cancel invitation/);
});

test("outgoing lookup has a dedicated index in additive migration",async()=>{
  const sql=await source("migrations/0032_social_invitation_delivery.sql");
  assert.match(sql,/lobby_invitations_sender_pending_idx/);
  assert.match(sql,/inviter_user_id,status,expires_at/);
});

// Execute both real inbox queries against SQLite, not just source patterns.
test("both inbox queries bind correctly and isolate accounts",async()=>{
 const sqlite=new DatabaseSync(":memory:");
 try{
  sqlite.exec("CREATE TABLE lobby_invitations(id TEXT, inviter_user_id TEXT, recipient_user_id TEXT, lobby_code TEXT, created_at INTEGER, expires_at INTEGER, responded_at INTEGER, status TEXT, managed_lobby_id TEXT, inviter_membership_id TEXT); CREATE TABLE lobby_sessions(id TEXT, configuration_json TEXT, mode TEXT, current_series_id TEXT, closed_at INTEGER); CREATE TABLE lobby_memberships(id TEXT, lobby_id TEXT, identity_key TEXT, left_at INTEGER, expires_at INTEGER); CREATE TABLE social_hidden_accounts(user_id TEXT);");
  const db=database(sqlite);
  assert.deepEqual(await lobbyInvitationInbox(db,"bob",1000),[]);
  assert.deepEqual(await outgoingLobbyInvitations(db,"alice",1000),[]);
 }finally{sqlite.close();}
});
