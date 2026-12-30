import assert from "node:assert/strict";
import test from "node:test";
import { CARD_BY_ID, STARTER_DECKS, validateDeckForFormat } from "../lib/data";
import { deckConstructionIdentity } from "../lib/deck-validation";
import { trainingOpponentDeck } from "../lib/training-lobby";
import { initializePreparedSeries } from "../lib/lobby-prepared-start";
import { playerLobbyDeckFormat } from "../lib/lobby-config";
import { withDeterministicRuntime } from "../lib/engine/runtime";
import { canonicalLobbyDeck, deckProblem, rosterProblem, clearPreparationReadiness, emptyPreparation } from "../lib/lobby-preparation";
import { eligibleTrainingDecks, selectTrainingDeck, projectPreparation, type PreparationState } from "../lib/lobby-preparation-server";

const standard={structure:"bo1",format:"standard",meta:"unlimited"} as const;
test("canonical snapshots are independent of saved decks and duplicate Ranked lists are rejected",()=>{
  const saved=structuredClone(STARTER_DECKS[0]);
  const snapshot=canonicalLobbyDeck(saved,"a");
  saved.cardIds.length=0;
  assert.equal(snapshot.cardIds.length,40);
  const duplicate={...snapshot,id:"another-copy"};
  assert.equal(rosterProblem([snapshot,duplicate],"ranked",{...standard,structure:"bo3",format:"competitive"},null,false),"Already selected");
  const preparation={...emptyPreparation(),members:{a:{decks:[snapshot],ready:true}}};
  const reset=clearPreparationReadiness(preparation);
  assert.equal(reset.members.a.ready,false);
  assert.deepEqual(reset.members.a.decks,[snapshot]);
});
test("Ranked projection contains counts, never opposing deck identities or account keys",()=>{
  const deck=canonicalLobbyDeck(STARTER_DECKS[0],"b");
  deck.name="Secret opposing deck";
  const room:PreparationState={id:"room",code:"ABC234",mode:"ranked",version:3,configuration:{structure:"bo3",format:"competitive",meta:"unlimited"},
    preparation:{...emptyPreparation(),members:{b:{decks:[deck],ready:false}}},currentSeriesId:null,ownId:"a",
    members:[{id:"a",identity_key:"account:private-a",name:"A",last_seen_at:100000,expires_at:3700000},{id:"b",identity_key:"account:private-b",name:"B",last_seen_at:100000,expires_at:3700000}]};
  const ranked=projectPreparation(room,100001);
  assert.equal(ranked.seats[1].deckCount,1);
  assert.deepEqual(ranked.seats[1].decks,[]);
  assert.doesNotMatch(JSON.stringify(ranked),/Secret opposing deck|account:private/);
  const casual=projectPreparation({...room,mode:"casual",configuration:standard},100001);
  assert.match(JSON.stringify(casual.seats[1].decks),/Secret opposing deck/);
  assert.doesNotMatch(JSON.stringify(casual.seats[1].decks),/"cardIds"|"coreIds"/);
  const preview=casual.seats[1].decks[0];
  assert.ok("setName" in preview);
  assert.ok(Object.keys(preview.printingPreferences??{}).length<=4);
});

test("unranked Competitive uses the published rules without requiring a Ranked roster",()=>{
  const deck={...canonicalLobbyDeck(STARTER_DECKS[0],"a"),format:"competitive" as const};
  const configuration={...standard,format:"competitive" as const};
  const ruleset={version:2,deckSize:40,restrictions:[],publishedAt:1};
  assert.equal(deckProblem(deck,configuration,null),"Rules unavailable");
  assert.equal(deckProblem(deck,configuration,{...ruleset,deckSize:50}),"Incomplete deck");
  assert.equal(deckProblem(deck,configuration,ruleset),null);
  for(const mode of ["training","casual"] as const){
    assert.equal(rosterProblem([deck],mode,configuration,ruleset),null);
    assert.equal(rosterProblem([],mode,configuration,ruleset),"Incomplete selection");
  }
  assert.equal(rosterProblem([deck],"ranked",configuration,ruleset),"Incomplete selection");
  const pool=[{enabled:true,deck},{enabled:false,deck:{...deck,id:"disabled"}},{enabled:true,deck:STARTER_DECKS[0]}];
  assert.deepEqual(eligibleTrainingDecks(pool,configuration,ruleset),[deck,STARTER_DECKS[0]]);
  assert.deepEqual(eligibleTrainingDecks(pool,configuration,{...ruleset,deckSize:50}),[]);
  assert.deepEqual(eligibleTrainingDecks(pool,configuration,null),[]);
});

test("player and AI compatibility uses the selected format, not the saved label",()=>{
  const ruleset={version:2,deckSize:40,restrictions:[],publishedAt:1};
  const source=structuredClone(STARTER_DECKS[0]);
  const singleton=trainingOpponentDeck("singleton",source);
  const formats=["standard","singleton","competitive"] as const;
  for(const list of [source,singleton]){
    for(const savedFormat of formats){
      const saved={...list,format:savedFormat};
      for(const format of formats){
        const configuration={...standard,format};
        const legal=validateDeckForFormat(saved,format,ruleset.restrictions,ruleset.deckSize).isLegal;
        assert.equal(deckProblem(saved,configuration,ruleset)===null,legal);
        assert.equal(rosterProblem([saved],"casual",configuration,ruleset)===null,legal);
        assert.equal(eligibleTrainingDecks([{enabled:true,deck:saved}],configuration,ruleset).length,legal?1:0);
        if(legal){
          const ai=selectTrainingDeck([{enabled:true,deck:saved}],configuration,ruleset);
          assert.equal(ai?.format,format);
          assert.deepEqual(ai?.cardIds,saved.cardIds);
          assert.deepEqual(ai?.coreIds,saved.coreIds);
          assert.deepEqual(ai?.bakuganIds,saved.bakuganIds);
        }
        assert.equal(saved.format,savedFormat);
      }
    }
  }
  const eligible={enabled:true,deck:source};
  const configuration={...standard,format:"competitive" as const};
  const banned={...ruleset,restrictions:[{constructionIdentity:deckConstructionIdentity(CARD_BY_ID.get(source.cardIds[0])!),limit:0 as const}]};
  assert.equal(deckProblem(source,configuration,banned),null);
  const competitiveMeta={...configuration,meta:"competitive" as const};
  assert.equal(deckProblem(source,competitiveMeta,banned),"Restricted cards");
  assert.equal(selectTrainingDeck([eligible],competitiveMeta,banned),null);
  assert.equal(selectTrainingDeck([eligible],configuration,{...ruleset,deckSize:50}),null);
  assert.equal(selectTrainingDeck([eligible],configuration,null),null);
  assert.equal(selectTrainingDeck([{...eligible,enabled:false}],configuration,ruleset),null);
  const outside={...source,cardIds:["ps1-999",...source.cardIds.slice(1)]};
  assert.equal(deckProblem(outside,{...configuration,meta:"battle-brawlers"},ruleset),"Outside meta");
  assert.equal(selectTrainingDeck([{enabled:true,deck:outside}],{...configuration,meta:"battle-brawlers"},ruleset),null);
  assert.equal(deckProblem({...source,coreIds:[]} ,configuration,ruleset),"Incomplete deck");
  assert.equal(rosterProblem(STARTER_DECKS,"ranked",{...configuration,structure:"bo3"},ruleset),null);
  const fallback=selectTrainingDeck([eligible],{...standard,format:"singleton"},null);
  assert.equal(fallback?.format,"singleton");
  assert.ok(fallback&&validateDeckForFormat(fallback,"singleton").isLegal);
  const unchanged=selectTrainingDeck([eligible,{enabled:true,deck:{...singleton,format:"standard"}}],{...standard,format:"singleton"},null);
  assert.deepEqual(unchanged?.cardIds,singleton.cardIds);
});

test("prepared Competitive training starts with match-format copies of Standard decks",()=>{
  const human=structuredClone(STARTER_DECKS[0]),ai=structuredClone(STARTER_DECKS[1]);
  const now=100000;
  const room:PreparationState={id:"room",code:"ABC234",mode:"training",version:3,
    configuration:{...standard,format:"competitive"},
    preparation:{...emptyPreparation(),ruleset:{version:2,deckSize:40,restrictions:[],publishedAt:1},members:{a:{decks:[human],ready:true}},aiDeck:ai},
    currentSeriesId:null,ownId:"a",members:[{id:"a",identity_key:"guest:a",name:"Brawler",last_seen_at:now,expires_at:now+3600000}]};
  assert.equal(projectPreparation(room,now).canStart,true);
  const before=structuredClone(room.preparation);
  const result=withDeterministicRuntime({now,randomSeed:"prepared-format-test"},()=>initializePreparedSeries(room,"XYZ234","test-format",now,"prepared-format-test"));
  assert.deepEqual(result.state.players.map(playerLobbyDeckFormat),["competitive","competitive"]);
  assert.deepEqual(room.preparation,before);
  assert.equal(human.format,"standard");
  assert.equal(ai.format,"standard");
});
