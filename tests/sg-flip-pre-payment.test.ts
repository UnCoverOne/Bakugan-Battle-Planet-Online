import assert from "node:assert/strict";
import test from "node:test";
import sg from "../content/imports/sg.json";
import { CARD_BY_ID, STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch, submitCardChoice, type GameCard } from "../lib/game";
import { flipDamageCard, resolveManualDamage } from "../lib/manualDamage";
import { authorRuleDefinitionForCard, ruleDefinitionForCard } from "../lib/rules/catalogue";
import { cardCostBreakdown } from "../lib/rules/costs";

// Emulate the immutable rules snapshot after publication without publishing
// any of the review candidates in the actual game catalogue.
function imported(id: string): GameCard {
  const record=sg.find(card=>card.id===id)!;
  const card={...record,id:"instance:"+id,catalogId:id} as GameCard;
  const definition=authorRuleDefinitionForCard(card);
  return {...card,publication:{revision:1,definition:{...definition,implementationStatus:"complete",provenance:{...definition.provenance,reviewed:true}}}};
}
const known=(id:string,instance:string)=>({...structuredClone(CARD_BY_ID.get(id)!),id:instance});
function scenario(top?:GameCard, remaining=5){
  const loser=makePlayer("loser","Loser",STARTER_DECKS[0]);
  const winner=makePlayer("winner","Winner",STARTER_DECKS[1]);
  const flip=imported("sg-126");
  const state=createMatch("SG_PRE_PAYMENT","bo1",[loser,winner]);
  const owner=state.players[0];
  owner.deckCards=[flip,...(top?[top]:[])]; owner.deck=owner.deckCards.length;
  owner.energyZone=[known("bb-1","energy-1"),known("bb-1","energy-2")];
  owner.energy=2; owner.discard=[];
  Object.assign(state,{phase:"damage",pendingLoser:loser.id,pendingDamage:remaining,damageOrigin:winner.bakugan[0].id,priority:loser.id});
  return {state,flip};
}
test("Darkus Treasures privately inspects before payment and binds its discount to the current Flip",()=>{
  const {state:before,flip}=scenario(imported("sg-135"));
  let state=flipDamageCard(before,"loser");
  assert.equal(state.pendingChoice?.schema.fields.find(f=>f.id==="orderedCardIds")?.visibility,"private");
  assert.throws(()=>resolveManualDamage(state,"loser"),/Complete/);
  assert.throws(()=>submitCardChoice(state,"winner",{confirmed:true}),/another player/);
  state=submitCardChoice(state,"loser",{confirmed:true});
  assert.equal(state.flipPrePayment?.ready,true);
  assert.equal(state.flipPrePayment?.reduction,3);
  assert.equal(cardCostBreakdown(state,"loser",flip).reductions,3);
  assert.equal(state.players[0].deckCards[0].catalogId,"sg-135");
  state=resolveManualDamage(state,"loser",flip.id);
  assert.equal(state.flipPrePayment,undefined);
  assert.equal(state.phase,"postDamage");
});
test("Scrounge cannot reduce the cost for an Action, but still presents inspection",()=>{
  const {state:before,flip}=scenario(imported("sg-20"));
  let state=flipDamageCard(before,"loser");
  assert.equal(state.pendingChoice?.schema.fields.find(f=>f.id==="confirmed")?.options.find(o=>o.id==="yes")?.disabled,true);
  state=submitCardChoice(state,"loser",{confirmed:false});
  assert.equal(cardCostBreakdown(state,"loser",flip).reductions,0);
  assert.equal(state.flipPrePayment?.ready,true);
  state=resolveManualDamage(state,"loser");
  assert.equal(state.flipPrePayment,undefined);
});
test("an Action inspection reaction is independent from the failed discount",()=>{
  const {state:before}=scenario(imported("sg-59"));
  let state=flipDamageCard(before,"loser");
  assert.equal(state.pendingChoice?.schema.fields.find(f=>f.id==="confirmed")?.label,"Use inspection reaction?");
  const target=state.pendingChoice?.schema.fields.find(f=>f.id==="targetBakuganId")?.options.find(o=>!o.disabled);
  assert.ok(target);
  state=submitCardChoice(state,"loser",{confirmed:true,targetBakuganId:target.id});
  assert.equal(state.pendingChoice?.schema.fields.find(f=>f.id==="confirmed")?.options.find(o=>o.id==="yes")?.disabled,true);
  state=submitCardChoice(state,"loser",{confirmed:false});
  assert.equal(state.flipPrePayment?.ready,true);
  assert.equal(state.flipPrePayment?.reduction,0);
});
test("empty deck inspection completes without reduction even on the last damage card",()=>{
  const {state:before}=scenario(undefined,1);
  let state=flipDamageCard(before,"loser");
  assert.equal(state.pendingChoice,undefined);
  assert.equal(state.flipPrePayment?.ready,true);
  state=resolveManualDamage(state,"loser");
  assert.equal(state.phase,"postDamage");
});
test("Hyper Demorc Ultra evolves from the exact SG-271 Haos printing",()=>{
  assert.deepEqual(ruleDefinitionForCard(imported("sg-217-hyper-demorc-ultra")).play.evolvesFrom,["sg-271"]);
});
