import assert from "node:assert/strict";
import test from "node:test";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch} from "../lib/game";
import {flipTieBreakCard,passPriorityWithTieBreak,manualTieBreakState,TIE_BREAK_PRESENTATION_MS} from "../lib/manualTieBreak";
import {tieBreakView,tieBreakPrompt,tieBreakCanFlip,tieBreakComparison,tieBreakCompletion,tieBreakMovementOwned,tieBreakLayout,tieBreakArrivalPose,tieBreakDeparturePose,TIE_BREAK_CARD_RATIO} from "../components/game-screen-v2/tieBreakPresentationState";
import {eventsOf,resolvePresentationTransition} from "../components/game-screen-v2/animation/events/presentationEvents";
import {tieBreakDefinition,tieBreakSceneDefinition} from "../components/game-screen-v2/animation/definitions/presentationDefinitions";
import {cardMovements} from "../components/game-screen-v2/animation/events/cardMovement";

function fixture(firstCosts:(number|"X")[]=[3,5],secondCosts:(number|"X")[]=[3,2],options:{byDamage?:boolean;bot?:boolean;emptyFirst?:boolean;emptySecond?:boolean}={}){
  const first=makePlayer("first","First",STARTER_DECKS[0]),second=makePlayer(options.bot?"training-bot":"second","Second",STARTER_DECKS[1]);
  const state=createMatch("TIE-NATIVE","bo1",[first,second]);
  state.turn=1;state.phase="power";state.startingPlayer=first.id;state.priority=second.id;state.passes=[first.id];
  state.victorByDamage=Boolean(options.byDamage);
  for(const player of state.players){
    const b=player.bakugan[0];state.selected[player.id]=b.id;b.open=true;b.bPower=500;b.character.bPower=500;b.damage=4;b.character.damage=4;
  }
  firstCosts.forEach((cost,i)=>{state.players[0].deckCards[i].cost=cost;});
  secondCosts.forEach((cost,i)=>{state.players[1].deckCards[i].cost=cost;});
  if(options.emptyFirst){state.players[0].deckCards=[];state.players[0].deck=0;}
  if(options.emptySecond){state.players[1].deckCards=[];state.players[1].deck=0;}
  return passPriorityWithTieBreak(state,second.id);
}
test("native view has stable perspective, no unrevealed card placeholders and legal independent flips",()=>{
  const start=fixture(),view=tieBreakView(start,"first")!;
  assert.deepEqual(view.sides.map(s=>s.owner),["opponent","player"]);
  assert.deepEqual(view.sides.map(s=>s.reveal),[undefined,undefined]);
  assert.equal(tieBreakCanFlip(start,"first"),true);
  assert.equal(tieBreakCanFlip(start,"second"),true);
  const first=flipTieBreakCard(start,"first");
  const revealed=tieBreakView(first,"first")!;
  assert.equal(revealed.sides[1].reveal?.cost,3);
  assert.equal(revealed.sides[0].reveal,undefined);
  assert.equal(tieBreakCanFlip(first,"first"),false);
  assert.equal(tieBreakPrompt(first,"first"),"Waiting for opponent.");
  assert.equal(tieBreakView(first,"second")?.sides[0].reveal?.cost,3);
});
test("equal-cost pair is retained only for an adjacent presentation, not on seek/reconnect",()=>{
  const start=fixture(),first=flipTieBreakCard(start,"first"),equal=flipTieBreakCard(first,"second");
  const view=tieBreakView(equal,"first",first)!;
  assert.equal(view.outcome,"equal");assert.equal(tieBreakComparison(view),"=");
  assert.equal(tieBreakView(equal,"first")?.outcome,"waiting");
  assert.equal(tieBreakView(equal,"first")?.sides.every(s=>!s.reveal),true);
  assert.equal(tieBreakPrompt(equal,"first"),"Flip the next card.");
  assert.equal(manualTieBreakState(equal)?.round,2);
  assert.doesNotMatch(equal.stepLabel,/round/i);
  const next=flipTieBreakCard(equal,"first"),result=flipTieBreakCard(next,"second");
  assert.equal(tieBreakView(result,"first")?.winnerId,"first");
  assert.equal(tieBreakComparison(tieBreakView(result,"first")!),"<");
  assert.equal(tieBreakCompletion(result,"first"),null);
  assert.equal(tieBreakCompletion(result,"second")?.deadline,manualTieBreakState(result)!.resolvedAt!+TIE_BREAK_PRESENTATION_MS);
});
test("exact tie reveal is excluded from ordinary Deck-to-Discard movement, unrelated cards are not",()=>{
  const before=fixture(),id=before.players[0].deckCards[0].id,after=flipTieBreakCard(before,"first");
  assert.equal(tieBreakMovementOwned(before,after,"first",id),true);
  assert.equal(tieBreakMovementOwned(before,after,"first","other"),false);
  assert.equal(tieBreakMovementOwned(before,after,"second",id),false);
  assert.equal(cardMovements(before,after,"first").some(m=>m.to.cardId===id),false);
});
test("responsive layout preserves original aspect ratio, equal sizes and available space",()=>{
  for(const [width,height,deck,dock] of [[1440,800,104,252],[1000,600,80,252],[390,500,40,108],[320,300,30,108],[700,240,40,108]]){
    const l=tieBreakLayout({left:0,top:0,width,height},deck,width,{left:width-dock,top:0,width:dock,height});
    assert.ok(l.player.width>0);assert.equal(l.player.width,l.opponent.width);
    assert.ok(Math.abs(l.player.width/l.player.height-TIE_BREAK_CARD_RATIO)<1e-8);
    assert.ok(l.opponent.left>=0);assert.ok(l.player.left+l.player.width<=width-dock);
    assert.ok(l.player.top+l.player.height+l.costHeight+l.resultHeight<=height);
    assert.ok(l.opponent.left+l.opponent.width<l.player.left);
  }
});
test("physical flight endpoints preserve Deck and Discard geometry and flip only on arrival",()=>{
  const deck={left:5,top:10,width:60,height:84,rotation:180},target={left:100,top:100,width:120,height:120/TIE_BREAK_CARD_RATIO};
  const from=tieBreakArrivalPose(deck,target,0),at=tieBreakArrivalPose(deck,target,1);
  assert.equal(from.left,deck.left);assert.equal(from.face,false);assert.equal(from.rotation,180);
  assert.equal(at.left,target.left);assert.equal(at.width,target.width);assert.equal(at.face,true);assert.equal(at.rotation,0);
  const discard=tieBreakDeparturePose(target,deck,1);
  assert.equal(discard.left,deck.left);assert.equal(discard.width,deck.width);assert.equal(discard.face,true);
});
test("Damage Rating Tie Break uses the same presentation and X resolves to zero",()=>{
  const start=fixture(["X"],[3],{byDamage:true});
  assert.equal(tieBreakView(start,"first")?.stat,"Damage Rating");
  const first=flipTieBreakCard(start,"first"),resolved=flipTieBreakCard(first,"second");
  const view=tieBreakView(resolved,"first")!;
  assert.equal(view.sides[1].reveal?.card.cost,"X");
  assert.equal(view.sides[1].reveal?.cost,0);
  assert.equal(view.winnerId,"second");
  assert.equal(tieBreakComparison(view),">");
});
test("training bot leaves acknowledgement to the human and pending choices take precedence",()=>{
  const start=fixture([5],[3],{bot:true});
  const blocked={...start,pendingChoice:{} as NonNullable<typeof start.pendingChoice>};
  assert.equal(tieBreakCanFlip(blocked,"first"),false);
  assert.equal(tieBreakPrompt(blocked,"first"),"");
  const first=flipTieBreakCard(start,"first"),result=flipTieBreakCard(first,"training-bot");
  assert.ok(tieBreakCompletion(result,"first"));
  assert.equal(tieBreakCompletion(result,"training-bot"),null);
});
test("single and simultaneous deck-out retire the visual sequence",()=>{
  const single=fixture([3],[3],{emptyFirst:true});
  assert.equal(single.phase,"result");assert.equal(single.winner,"second");assert.equal(tieBreakView(single,"first"),null);
  const double=fixture([3],[3],{emptyFirst:true,emptySecond:true});
  assert.equal(double.phase,"result");assert.equal(double.winner,"");assert.equal(tieBreakView(double,"first"),null);
});

test("ordinary Deck-to-Discard movement survives older and partial snapshots without trigger orders",()=>{
  const before=fixture();before.phase="draw";
  Reflect.deleteProperty(before,"triggerOrders");
  const after=structuredClone(before);after.version++;
  const player=after.players[0],card=player.deckCards.shift()!;player.deck--;player.discard.push(card);
  assert.equal(tieBreakMovementOwned(before,after,player.id,card.id),false);
  assert.equal(cardMovements(before,after,player.id).some(move=>move.from.zone==="deck"&&move.to.zone==="discard"&&move.to.cardId===card.id),true);
});

test("semantic tie transition retains equal comparison separately from next waiting state",()=>{
 const start=fixture(),first=flipTieBreakCard(start,"first"),equal=flipTieBreakCard(first,"second");
 const options={viewerId:"first",mode:"live",now:100} as const;
 const transition=resolvePresentationTransition(first,equal,options),event=eventsOf(transition,"tie-break")[0];
 assert.ok(event);assert.equal(event.payload.outcome,"equal");
 assert.equal(event.payload.cardIds.length,2);
 assert.equal(transition.tieBreak?.payload.outcome,"waiting");
 assert.equal(transition.tieBreak?.payload.cardIds.length,0);
 assert.equal(resolvePresentationTransition(null,equal,options).events.length,0);
 assert.equal(tieBreakDefinition(850).plan(event,{reduced:false})?.blocking,true);
 const retained=tieBreakSceneDefinition("scene").plan(event,{reduced:false})!;
 assert.equal(retained.duration,null);assert.equal(retained.resources?.length,2);
 assert.equal(retained.blocking,undefined);
 assert.ok(event.payload.view.sides.every(side=>!side.reveal||!("effect" in side.reveal.card)));
});
