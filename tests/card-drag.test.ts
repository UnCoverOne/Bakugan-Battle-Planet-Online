import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch,type GameCard,type MatchState} from "../lib/game";
import {dragThresholdReached,fitDropRect,handDragIdentity,handDragIdentityIsCurrent,handDropActions,handDropTargetAt,sameHandDropAction,type HandDropAction} from "../components/game-screen-v2/cardDragState";

function fixture(){
  const match=createMatch("DRAG","bo1",[makePlayer("local","Dan",STARTER_DECKS[0]),makePlayer("remote","Magnus",STARTER_DECKS[1])]);
  const [player,opponent]=match.players;
  const base=player.hand[0]??player.deckCards[0];
  const action:GameCard={...base,id:"action",type:"Action",effect:"",cost:0};
  const flip:GameCard={...base,id:"flip",type:"Flip",effect:"",cost:0};
  player.hand=[action,flip];match.phase="preRoll";match.priority=player.id;
  match.pendingChoice=undefined;match.pendingCoinFlip=undefined;match.pendingReroll=undefined;match.pendingEffectPlay=undefined;match.triggerOrders=[];
  match.drawRemainingByPlayer={};match.batch=[];
  return {match,player,opponent,action,flip};
}
test("a drag uses the current local hand and the same play versus Energize legality",()=>{
  const {match,player,opponent,action,flip}=fixture();
  assert.deepEqual(handDropActions(match,player.id,action.id),[{kind:"play",source:"hand"}]);
  assert.deepEqual(handDropActions(match,player.id,flip.id),[]);
  assert.deepEqual(handDropActions(match,opponent.id,action.id),[]);
  match.priority=opponent.id;
  assert.deepEqual(handDropActions(match,player.id,action.id),[]);
  match.phase="energize";player.energizedThisTurn=false;
  assert.deepEqual(handDropActions(match,player.id,flip.id),[{kind:"energize",source:"step"}]);
  player.energizedThisTurn=true;
  assert.deepEqual(handDropActions(match,player.id,flip.id),[]);
});
test("blocked presentations, trigger ordering, result and a removed card cannot expose targets",()=>{
  const {match,player,action}=fixture();
  assert.deepEqual(handDropActions(match,player.id,action.id,true),[]);
  match.triggerOrders=[{controllerId:player.id} as MatchState["triggerOrders"][number]];
  assert.deepEqual(handDropActions(match,player.id,action.id),[]);
  match.triggerOrders=[];match.phase="result";
  assert.deepEqual(handDropActions(match,player.id,action.id),[]);
  match.phase="preRoll";player.hand=[];
  assert.deepEqual(handDropActions(match,player.id,action.id),[]);
});
test("optional effect Energize is routed as a specific choice and cannot satisfy unrelated choices",()=>{
  const {match,player,action,flip}=fixture();
  match.pendingChoice={id:"energy-choice",controllerId:player.id,answers:{},schema:{fields:[{id:"handCardIds",kind:"hand-cards",chooserId:player.id,minimum:0,maximum:1,label:"Energize a card",options:[{id:flip.id}]}]}} as NonNullable<MatchState["pendingChoice"]>;
  const expected:HandDropAction={kind:"energize",source:"choice",choiceId:"energy-choice"};
  assert.deepEqual(handDropActions(match,player.id,flip.id),[expected]);
  assert.deepEqual(handDropActions(match,player.id,action.id),[]);
  assert.equal(sameHandDropAction(expected,{kind:"energize",source:"choice",choiceId:"different"}),false);
  assert.equal(sameHandDropAction(expected,{kind:"energize",source:"step"}),false);
  match.pendingChoice.schema.fields[0].label="Discard a card";
  assert.deepEqual(handDropActions(match,player.id,flip.id),[]);
});
test("a stale publication or changed match identity invalidates the gesture",()=>{
  const {match,player,opponent,action}=fixture();
  const id=handDragIdentity(match,player.id,action.id)!;
  assert.equal(handDragIdentityIsCurrent(id,match,player.id),true);
  assert.equal(handDragIdentityIsCurrent(id,match,opponent.id),false);
  assert.equal(handDragIdentityIsCurrent(id,{...match,version:match.version+1},player.id),false);
  assert.equal(handDragIdentityIsCurrent(id,{...match,gameNumber:match.gameNumber+1},player.id),false);
  player.hand=[];
  assert.equal(handDragIdentityIsCurrent(id,match,player.id),false);
});
test("threshold distinguishes click, touch and drag; geometry uses actual fitted zone and bounded tolerance",()=>{
  assert.equal(dragThresholdReached({x:0,y:0},{x:3,y:4},"mouse"),false);
  assert.equal(dragThresholdReached({x:0,y:0},{x:6,y:0},"mouse"),true);
  assert.equal(dragThresholdReached({x:0,y:0},{x:6,y:0},"touch"),false);
  assert.equal(dragThresholdReached({x:0,y:0},{x:9,y:0},"touch"),true);
  const board={left:0,top:0,width:400,height:300};
  const play:HandDropAction={kind:"play",source:"hand"},energy:HandDropAction={kind:"energize",source:"step"};
  const center=fitDropRect({left:100,top:0,width:200,height:300},100,100);
  assert.deepEqual(center,{left:100,top:50,width:200,height:200});
  const targets=[{action:play,rect:center},{action:energy,rect:{left:310,top:180,width:60,height:60}}];
  assert.equal(handDropTargetAt(targets,{x:200,y:150},board),play);
  assert.equal(handDropTargetAt(targets,{x:305,y:200},board),energy);
  assert.equal(handDropTargetAt(targets,{x:200,y:10},board),null);
  assert.equal(handDropTargetAt(targets,{x:385,y:200},board),null);
  assert.equal(handDropTargetAt(targets,{x:-1,y:200},board),null);
});
test("drag is live-only and delegates to established handlers rather than a new engine command",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/game-screen-v2/"+name,import.meta.url),"utf8");
  const layer=read("CardDragInteractionLayer.tsx"),client=read("GameplayClient.tsx"),hand=read("CardHandLayer.tsx");
  assert.match(hand,/dragEnabled = false/);
  assert.match(client,/await playHandCard\(identity.cardId,\{\}\)/);
  assert.match(client,/await discardSelectedCards\(\[identity.cardId\]\)/);
  assert.match(client,/await energizeHandCard\(identity.cardId\)/);
  assert.match(layer,/setPointerCapture/);assert.match(layer,/lostpointercapture/);assert.match(layer,/pointercancel/);
  assert.match(layer,/event.key==="Escape"/);assert.match(layer,/stopImmediatePropagation/);
  assert.doesNotMatch(layer,/fetch\(|dispatchLocalGameAction|draggable=\{true\}/);
});
