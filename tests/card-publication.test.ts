import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Miniflare} from "miniflare";
import type {AccountDatabase} from "../lib/account-server";
import {activeCardPublicationRevision,loadPublishedCards,loadCardPublicationRevision,publishCardRevision,storeCardPublicationRevision} from "../lib/card-publication-server";
import {prepareCardPublication} from "../lib/content/card-publication";
import {CONTROLLED_CATALOGUE} from "../lib/content/catalogue";
import {cardDraftFromCatalogue,validateCardDraft} from "../lib/content/card-authoring";
import {authoredRulesFromDefinition} from "../lib/content/rule-authoring-schema";
import {BASE_CARD_BY_ID,CARD_BY_ID,applyCardOverrides,makePlayer,STARTER_DECKS} from "../lib/data";
import {programForCard,ruleDefinitionForCard,validateCardAgainstRules} from "../lib/rules/catalogue";
import {compactReplayPlayer,expandReplayPlayer} from "../lib/engine/replay-codec";
import {createMatch,passPriority,playCard} from "../lib/game";
import {activePendingDraw,drawPendingCard} from "../lib/drawQueue";
import {getCardEditorRecord} from "../lib/administration-server";

function candidate(id:string, effect:string, cost:number){
 const base=CONTROLLED_CATALOGUE.find(card=>card.id===id)!;
 const draft={...cardDraftFromCatalogue(base),effect,cost};
 const generated=validateCardDraft(draft,{baseCardId:id}).generatedDefinition!;
 return prepareCardPublication(id,draft,authoredRulesFromDefinition(generated));
}

test("publish atomically, reject stale writes, preserve draft isolation, and pin card and rule definitions through replay",async()=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('ok')}}",d1Databases:["DB"],compatibilityDate:"2026-05-22"});
 try{
  const db=await mf.getD1Database("DB") as unknown as AccountDatabase;
  for(const file of ["0035_card_publication_revisions.sql","0036_card_publication_heads.sql","0037_card_import_candidates.sql"]){
    const sql=readFileSync("migrations/"+file,"utf8").replace(/^--.*$/gm,"").trim();
    await db.prepare(sql).run();
  }
  await db.prepare("CREATE TABLE users (id TEXT PRIMARY KEY,display_name TEXT)").run();
  const id="bb-93",base=BASE_CARD_BY_ID.get(id)!;
  const first=candidate(id,"Draw 2 cards.",1);
  const second=candidate(id,"Draw 3 cards.",2);
  assert.equal((await storeCardPublicationRevision(db,id,first,0,"admin")).revision,1);
  assert.equal(await activeCardPublicationRevision(db,id),0);
  assert.deepEqual(await loadPublishedCards(db),[]);
  assert.equal((await loadCardPublicationRevision(db,id,1)).definition.implementationStatus,"draft");
  const live=await publishCardRevision(db,id,first,1,0,"admin");
  assert.equal(live.revision,2);
  await assert.rejects(publishCardRevision(db,id,second,1,0,"admin"),/changed/);
  assert.equal(await activeCardPublicationRevision(db,id),2);
  applyCardOverrides([],await loadPublishedCards(db));
  const card=CARD_BY_ID.get(id)!;
  assert.equal(card.effect,"Draw 2 cards.");
  assert.equal(card.cost,1);
  assert.equal(validateCardAgainstRules(card),true);
  assert.ok(programForCard(card).instructions.some(i=>i.effects.some(e=>e.kind==="draw"&&e.amount===2)));
  assert.equal(ruleDefinitionForCard(base).sourceText,base.effect);
  const player=makePlayer("p","Player",STARTER_DECKS[0]);
  player.hand=[{...card,id:"physical-1"}];
  const replay=compactReplayPlayer(player);
  let match=createMatch("PUB","bo1",[player,makePlayer("op","Opponent",STARTER_DECKS[1])]);
  match.phase="power";match.turn=3;match.priority=player.id;
  match.players[0].energyZone=Array.from({length:5},(_,i)=>({...BASE_CARD_BY_ID.get("bb-1")!,id:"energy-"+i}));
  match.players[0].hand=[{...card,id:"physical-1"}];
  await publishCardRevision(db,id,second,2,2,"admin");
  applyCardOverrides([],await loadPublishedCards(db));
  assert.equal(CARD_BY_ID.get(id)?.effect,"Draw 3 cards.");
  assert.equal(ruleDefinitionForCard(player.hand[0]).sourceText,"Draw 2 cards.");
  assert.deepEqual(expandReplayPlayer(replay).hand[0],player.hand[0]);
  match=playCard(match,player.id,"physical-1");
  for(let i=0;i<5&&!activePendingDraw(match)&&match.batch.length;i++)match=passPriority(match,match.priority);
  let draws=0;
  while(activePendingDraw(match)&&draws<10){match=drawPendingCard(match,activePendingDraw(match)!.playerId);draws++;}
  assert.equal(draws,2,"An already-created match must execute revision 2 even when revision 3 is live.");
  const editor=await getCardEditorRecord(db,id);
  assert.equal(editor.publishedRevision,3);
  assert.equal(editor.card.effect,"Draw 3 cards.");
  assert.equal(editor.reviewed.sourceText,"Draw 3 cards.");
  assert.equal((await loadCardPublicationRevision(db,id,2)).card.effect,"Draw 2 cards.");
 }finally{applyCardOverrides([]);await mf.dispose();}
});
