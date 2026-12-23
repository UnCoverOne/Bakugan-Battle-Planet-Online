import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare} from "miniflare";
import {ensureAuditSchema,auditStatement,listAuditEvents} from "../lib/admin-audit-server";
import {auditDifferences} from "../lib/admin-audit-diff";
import {availableDefaultDecks,mutateDefaultDeck} from "../lib/administration-server";
import {addDefaultDeckCopies} from "../lib/default-decks";
import {beginMusicUpload,storeMusicUploadObject,finalizeMusicUpload,musicTrackResponse,updateMusicTrack,deleteMusicTrack} from "../lib/music-server";
import {STARTER_DECKS} from "../lib/data";
import type {AccountDatabase} from "../lib/account-server";

test("Control Center persists independent deck templates, audit transactions and music storage",async()=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('ok')}}",d1Databases:["DB"],r2Buckets:["MUSIC_BUCKET"],compatibilityDate:"2026-05-22"});
 try{
  const db=await mf.getD1Database("DB") as unknown as AccountDatabase;
  const bucket=await mf.getR2Bucket("MUSIC_BUCKET") as unknown as R2Bucket;
  await db.batch([db.prepare("CREATE TABLE users (id TEXT PRIMARY KEY,display_name TEXT NOT NULL)"),db.prepare("INSERT INTO users VALUES ('admin','Test Administrator')")]);
  for(const name of ["0035_card_publication_revisions.sql","0036_card_publication_heads.sql"])await db.prepare(readFileSync("migrations/"+name,"utf8").replace(/^--.*$/gm,"").trim()).run();
  await ensureAuditSchema(db);
  const event={actorId:"admin",category:"Test",action:"Rename",resourceId:"admin",resourceName:"Administrator",before:{name:"Test Administrator"},after:{name:"Renamed"}};
  await db.batch([db.prepare("UPDATE users SET display_name='Renamed' WHERE id='admin'"),auditStatement(db,event,true)]);
  await db.batch([db.prepare("UPDATE users SET display_name='Missing' WHERE id='missing'"),auditStatement(db,event,true)]);
  assert.equal((await listAuditEvents(db,new URLSearchParams("category=Test"))).total,1);
  const defaults=await availableDefaultDecks(db);
  assert.ok(defaults.length>0);
  const created=await mutateDefaultDeck(db,"add","",{...STARTER_DECKS[0],name:"Integration Default"},true,"admin");
  const copies=addDefaultDeckCopies([], [created.deck]);
  assert.notEqual(copies[0].id,created.deck.id);
  assert.equal(copies[0].visibility,"Private");
  assert.notEqual(copies[0].cardIds,created.deck.cardIds);
  await mutateDefaultDeck(db,"toggle",created.id,null,false,"admin");
  assert.ok(!(await availableDefaultDecks(db)).some(item=>item.id===created.id));
  const card=STARTER_DECKS[0].cardIds[0];
  assert.deepEqual(auditDifferences({cardIds:[card]},{cardIds:[card,card]}).map(({before,after})=>[before,after]),[[1,2]]);
  // Test storage and byte-range transport, not codec decoding.
  const bytes=new Uint8Array(2048);bytes.set(new TextEncoder().encode("OggS"));
  const {uploadId}=await beginMusicUpload(db,bucket,{fileName:"fixture.opus",byteLength:bytes.length,metadata:{name:"Integration track",categories:["menu"],durationMs:1000,enabled:false}},"admin");
  await storeMusicUploadObject(db,bucket,uploadId,bytes.buffer,bytes.length,"admin");
  const track=await finalizeMusicUpload(db,bucket,uploadId,"admin");
  assert.equal(track.enabled,false);
  const request=new Request("https://test.invalid/api/music",{headers:{range:"bytes=0-31"}});
  assert.equal((await musicTrackResponse(db,bucket,track.id,request)).status,404);
  const preview=await musicTrackResponse(db,bucket,track.id,request,true);
  assert.equal(preview.status,206);
  assert.equal((await preview.arrayBuffer()).byteLength,32);
  await updateMusicTrack(db,track.id,{enabled:true},"admin");
  assert.equal((await musicTrackResponse(db,bucket,track.id,request)).status,206);
  await deleteMusicTrack(db,bucket,track.id,"admin");
  assert.equal(await bucket.head("tracks/"+track.id+".opus"),null);
  const audit=await listAuditEvents(db,new URLSearchParams("category=Music"));
  assert.equal(audit.total,3);
 }finally{await mf.dispose();}
});
