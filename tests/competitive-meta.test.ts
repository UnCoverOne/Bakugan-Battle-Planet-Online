import test from "node:test";
import assert from "node:assert/strict";
import { LOBBY_METAS, META_SET_CODES, deckAllowedInMeta, availableMetaSets, metaName, normalizeMeta, validMetaSets } from "../lib/meta-formats";
import { rankedEnabledSets } from "../lib/ranked";
import { CARD_BY_ID, STARTER_DECKS } from "../lib/data";
import { deckConstructionIdentity } from "../lib/deck-validation";
import { deckProblem } from "../lib/lobby-preparation";
import type { LobbyConfiguration } from "../lib/lobby-session";

test("Meta menu order and legacy season compatibility",()=>{
  assert.deepEqual(LOBBY_METAS.map(m=>m.id),["unlimited","geogan-rising","armored-alliance","battle-planet","competitive","custom"]);
  assert.equal(metaName("battle-brawlers"),"Battle Planet");
  assert.equal(normalizeMeta("battle-brawlers"),"battle-planet");
  assert.deepEqual(rankedEnabledSets({meta:"battle-brawlers"}),["BB","BR","AA","EX"]);
  assert.deepEqual(rankedEnabledSets({meta:"unlimited"}),[...META_SET_CODES]);
  assert.deepEqual(rankedEnabledSets({meta:"competitive",enabledSets:["SG"]}),["SG"]);
  assert.equal(validMetaSets(["SG","BB"]),true);
  assert.equal(validMetaSets([]),false);
  assert.equal(validMetaSets(["SG","SG"]),false);
  assert.equal(validMetaSets(["invalid"]),false);
});
test("custom Meta independently excludes sets and fails closed without configuration",()=>{
  const deck={bakuganIds:["bb-1"],cardIds:["sg-1"]};
  assert.equal(deckAllowedInMeta("custom",deck,["BB","SG"]),true);
  assert.equal(deckAllowedInMeta("custom",deck,["SG"]),false);
  assert.equal(deckAllowedInMeta("custom",deck),false);
  assert.equal(deckAllowedInMeta("competitive",deck,["BB"]),false);
});
test("Competitive format and Meta independently enforce rules and card limits",()=>{
  const deck=STARTER_DECKS[0];
  const identity=deckConstructionIdentity(CARD_BY_ID.get(deck.cardIds[0])!);
  const ruleset={version:2,deckSize:40,copyLimit:3,meta:"competitive" as const,enabledSets:[...META_SET_CODES],restrictions:[{constructionIdentity:identity,limit:0}],publishedAt:1};
  const config:LobbyConfiguration={structure:"bo1",format:"standard",meta:"competitive"};
  assert.equal(deckProblem(deck,config,ruleset),"Restricted cards");
  assert.equal(deckProblem(deck,{...config,format:"competitive",meta:"unlimited"},ruleset),null);
  assert.equal(deckProblem(deck,{...config,meta:"custom",enabledSets:[...META_SET_CODES]},ruleset),null);
  assert.equal(deckProblem(deck,config,{...ruleset,enabledSets:["SG"]}),"Outside meta");
  assert.equal(deckProblem(deck,config,null),"Rules unavailable");
});

test("player-visible set lists include only published catalogue sets in canonical order",()=>{
  assert.deepEqual(availableMetaSets(["sg-12","bb-1","bb-2","cp-5","unknown-1"]),["BB","SG","CP"]);
  assert.deepEqual(availableMetaSets([]),[]);
  assert.deepEqual(availableMetaSets(["gg-1","gr-1"]),["GR","GG"]);
});

import {constructionIdentityForCard,replaceLivePrintingIndex,importedConstructionIdentity,legacyConstructionIdentity,canonicalRestrictionIdentities} from "../lib/content/construction-identity";
import {canonicalDeckRestrictions} from "../lib/deck-validation";
import {CARDS} from "../lib/data";
import sgImport from "../content/imports/sg.json";

test("published reprints inherit meta eligibility bidirectionally, without unlocking pending candidates",()=>{
  const original=CARD_BY_ID.get("br-6")!;
  const reprint=sgImport.find(card=>card.id==="sg-1")!;
  assert.equal(constructionIdentityForCard(original),constructionIdentityForCard(reprint));
  try{
    replaceLivePrintingIndex([original]);
    assert.equal(deckAllowedInMeta("custom",{bakuganIds:[],cardIds:["br-6"]},["SG"]),false);
    replaceLivePrintingIndex([original,reprint]);
    assert.equal(deckAllowedInMeta("battle-planet",{bakuganIds:[],cardIds:["sg-1"]}),true);
    assert.equal(deckAllowedInMeta("custom",{bakuganIds:[],cardIds:["br-6"]},["SG"]),true);
  }finally{replaceLivePrintingIndex(CARDS);}
});

test("canonical identity is permanent, distinct Character profiles stay separate and legacy limits merge strictly",()=>{
  for(const [originalId,reprintId] of [["br-6","sg-1"],["bb-134","sg-52"],["bb-158","sg-109"],["bb-180","sg-115"]]){
    const original=CARD_BY_ID.get(originalId)!;
    const reprint=sgImport.find(card=>card.id===reprintId)!;
    const identity=constructionIdentityForCard(original);
    assert.equal(constructionIdentityForCard(reprint),identity);
    assert.equal(constructionIdentityForCard({...reprint,effect:"Corrected text"}),identity);
    assert.deepEqual(canonicalDeckRestrictions([{constructionIdentity:legacyConstructionIdentity(original),limit:2},{constructionIdentity:legacyConstructionIdentity(reprint),limit:0}]),[{constructionIdentity:identity,limit:0}]);
  }
  assert.notEqual(constructionIdentityForCard(CARD_BY_ID.get("bb-283")!),constructionIdentityForCard(CARD_BY_ID.get("av-160")!));
  const original=CARD_BY_ID.get("br-6")!;
  const novel={...original,id:"sg-999",catalogId:"sg-999",constructionIdentity:undefined,effect:"Different wording"};
  assert.notEqual(importedConstructionIdentity(novel,[original]),constructionIdentityForCard(original));
  assert.equal(importedConstructionIdentity(novel,[original],original.catalogId),constructionIdentityForCard(original));
  assert.throws(()=>importedConstructionIdentity({...novel,cost:99},[original],original.catalogId));
});


import identityLock from "../content/card-identity-registry.lock.json";

test("compact identity registry preserves every historical alias without live publications",()=>{
  try{
    replaceLivePrintingIndex([]);
    for(const [key,value] of Object.entries(identityLock.legacy as Record<string,string|string[]>)){
      const expected=(Array.isArray(value)?value:[value]).map(id=>constructionIdentityForCard({id}));
      const actual=canonicalRestrictionIdentities(key);
      for(const identity of expected)assert.ok(actual.includes(identity),"Missing historical identity: "+identity);
    }
    const original=CARD_BY_ID.get("br-6")!;
    const legacy=legacyConstructionIdentity(original);
    replaceLivePrintingIndex([{...original,effect:"Updated wording"}]);
    assert.ok(canonicalRestrictionIdentities(legacy).includes(constructionIdentityForCard(original)));
  }finally{replaceLivePrintingIndex(CARDS);}
});
