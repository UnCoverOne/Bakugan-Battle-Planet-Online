import assert from "node:assert/strict";
import test from "node:test";
import {CARD_BY_ID} from "../lib/data";
import {cardInteractionTarget,mergeInteractionTargets,selectedInteractionTargets,effectInteraction} from "../lib/gameplay-interactions";
import type {MatchState,GameCard,PendingEffect} from "../lib/game";
const card=(id:string,instance:string):GameCard=>({...CARD_BY_ID.get(id)!,id:instance});
test("target uses the visible top Evo, and recorded targets survive later destruction",()=>{
  const evo=card("bb-216","evo"),character=card("bb-282","char"),source=card("bb-1","source");
  const state={players:[{heroes:[],discard:[],bakugan:[{id:"b",open:true,character,evoStack:[evo]}]}],placements:[],batch:[]} as unknown as MatchState;
  const targets=selectedInteractionTargets(state,{targetBakuganId:"b"});
  assert.equal(targets[0]?.kind==="card"&&targets[0].card.id,"evo");
  const confirmed=mergeInteractionTargets(targets,[cardInteractionTarget(evo,"affected","destroyed")]);
  const effect={id:"one",card:source,choices:{},previewTargets:confirmed,kind:"card"} as PendingEffect;
  state.players[0].bakugan[0].evoStack=[];
  const history=effectInteraction(state,effect,"resolved");
  assert.equal(history?.targets[0].outcome,"destroyed");
  assert.equal(history?.targets[0].kind==="card"&&history.targets[0].card.id,"evo");
});
test("private cards and unrevealed cores do not enter public interaction metadata",()=>{
  const hidden=card("bb-216","hidden-card");
  const state={players:[{hand:[hidden],deckCards:[hidden],energyZone:[hidden],discard:[],heroes:[],bakugan:[]}],placements:[{cell:"a",core:{id:"private-core",art:"secret"},revealed:false}],batch:[]} as unknown as MatchState;
  assert.deepEqual(selectedInteractionTargets(state,{targetCardId:hidden.id,handCardIds:[hidden.id],deckCardId:hidden.id,coreCell:"a"}),[]);
});
