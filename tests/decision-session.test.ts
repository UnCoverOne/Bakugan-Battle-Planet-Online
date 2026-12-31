import {createBoardChoiceStore} from "../components/gameplay/boardChoiceStore";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch} from "../lib/game";
import type {ChoiceField,PendingCardChoice} from "../lib/rules/choices";
import {canCancelCardDecision,canSubmitDecision,decisionFields,decisionPresentation,decisionWaiting,independentHandField,legalNumberOptions,localChoiceFields,moveDecisionId,nextDecisionField,orderedTriggerIdsForSubmission} from "../components/gameplay/decisionSessionState";
import {assignChoice,choiceValues,toggleChoice} from "../components/gameplay/targetingState";
import {reconcileHandSelection,reconcileChoiceAnswers} from "../components/gameplay/choiceSelectionContinuity";
import {renderableDeckInspectionField} from "../components/gameplay/deckInspectionPresentation";
import {handDiscardRequirement,visibleMatchHudActions} from "../components/gameplay/matchHudState";
const field=(patch:Partial<ChoiceField>={}):ChoiceField=>({id:"confirmed",kind:"confirm",label:"Activate?",chooserId:"p",visibility:"private",timing:"announce",minimum:1,maximum:1,required:true,options:[{id:"yes",label:"Yes"},{id:"no",label:"No"}],...patch});
function fixture(){
  const match=createMatch("DECISION","bo1",[makePlayer("p","Dan",STARTER_DECKS[0]),makePlayer("o","Magnus",STARTER_DECKS[1])]);
  const p=match.players[0],base=p.hand[0]??p.deckCards[0];
  p.hand=[{...base,id:"a"},{...base,id:"b"}];match.phase="preRoll";match.priority=p.id;match.triggerOrders=[];
  const hand=field({id:"discardCardIds",kind:"hand-cards",label:"Discard cards",options:[{id:"a",label:"A"},{id:"b",label:"B",disabled:true}]});
  const pending=(fields:ChoiceField[],patch:Partial<PendingCardChoice>={}):PendingCardChoice=>({id:"choice",kind:"forced-discard",controllerId:"p",cardId:"a",createdVersion:match.version,answers:{},schema:{id:"schema",sourceId:"a",sourceName:"Source",controllerId:"p",timing:"announce",fields,simultaneous:false},...patch});
  return {match,p,hand,pending};
}
test("native discard owns only a single noncancellable own-hand field",()=>{
  const {match,hand,pending}=fixture();match.pendingChoice=pending([hand]);
  assert.equal(independentHandField(match,"p"),hand);
  assert.deepEqual(handDiscardRequirement(match,"p")?.optionIds,["a"]);
  assert.deepEqual(decisionFields(match,"p"),[]);
  match.pendingChoice=pending([hand,field()]);
  assert.equal(independentHandField(match,"p"),undefined);
  assert.equal(handDiscardRequirement(match,"p"),null);
  assert.deepEqual(decisionFields(match,"p").map(f=>f.id),["discardCardIds","confirmed"]);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",decisionFields(match,"p"),{discardCardIds:["a"]}),false);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",decisionFields(match,"p"),{discardCardIds:["a"],confirmed:true}),true);
  const actions=visibleMatchHudActions({match,playerId:"p",mode:null,selectedCardId:"",selectionPending:false});
  assert.equal(Object.values(actions).some(Boolean),false);
});
test("cancellable hand costs stay in the decision controller",()=>{
  const {match,hand,pending}=fixture();match.pendingChoice=pending([hand],{kind:"card-play"});
  assert.equal(canCancelCardDecision(match.pendingChoice,"p"),true);
  assert.equal(independentHandField(match,"p"),undefined);
  assert.equal(decisionPresentation(decisionFields(match,"p")[0],match,"p"),"physical");
  assert.equal(canCancelCardDecision({...match.pendingChoice,irreversibleInformation:true},"p"),false);
});
test("private simultaneous choices never become opponent controls",()=>{
  const {match,hand,pending}=fixture();const other=field({chooserId:"o",visibility:"secret-until-reveal"});
  const p=pending([hand,other]);p.schema.simultaneous=true;match.pendingChoice=p;
  assert.deepEqual(localChoiceFields(p,"p"),[hand]);assert.deepEqual(localChoiceFields(p,"o"),[other]);
  p.answers.p={discardCardIds:["a"]};
  assert.deepEqual(localChoiceFields(p,"p"),[]);assert.equal(decisionWaiting(match,"p"),"Waiting for remaining decisions.");
});
test("numerical choices preserve explicit zero, gaps and legal selections",()=>{
  const f=field({id:"xValue",kind:"number",options:[{id:"5",label:"5"},{id:"0",label:"0"},{id:"2",label:"2",disabled:true}]});
  assert.deepEqual(legalNumberOptions(f),["0","5"]);
  const zero=assignChoice({},f,["0"]);assert.equal(zero.xValue,0);
  assert.deepEqual(choiceValues(toggleChoice(zero,f,"0"),f),[]);
  assert.deepEqual(reconcileChoiceAnswers({xValue:2},[f]),{});
  assert.equal(nextDecisionField([f],["xValue"],{}),f);
});
test("trigger resolution order submits the inverse, and rejects invalid permutations",()=>{
  assert.deepEqual(moveDecisionId(["a","b","c"],"c","a"),["c","a","b"]);
  assert.deepEqual(orderedTriggerIdsForSubmission(["c","a","b"],["a","b","c"]),["b","a","c"]);
  assert.equal(orderedTriggerIdsForSubmission(["a","a"],["a","b"]),null);
  assert.equal(orderedTriggerIdsForSubmission(["x","b"],["a","b"]),null);
});
test("hand selection continuity retains only legal distinct cards",()=>{
  assert.deepEqual(reconcileHandSelection(["b","a","b","c"],{optionIds:["a","b"],maximum:2}),["b","a"]);
  assert.deepEqual(reconcileHandSelection(["a"],null),[]);
});
test("deck browser does not take ownership of mixed choices or expose private decks",()=>{
  const {p,hand}=fixture();
  const deck=field({id:"deckCardId",kind:"deck-card",options:[{id:"a",label:"A",card:p.hand[0]}]});
  assert.equal(renderableDeckInspectionField([deck],"p"),deck);
  assert.equal(renderableDeckInspectionField([deck,hand],"p"),undefined);
  assert.equal(renderableDeckInspectionField([deck],"o"),undefined);
  const publicDeck={...deck,visibility:"public" as const};
  assert.equal(renderableDeckInspectionField([publicDeck],"o"),publicDeck);
});
test("only native decision surfaces remain and share guarded command ownership",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  for(const name of ["ChoiceQueueLayer.tsx","ChoiceQueueLayer.module.css","MatchDecisionLayer.tsx","MatchDecisionLayer.module.css"])assert.equal(existsSync(new URL("../components/gameplay/"+name,import.meta.url)),false);
  const client=read("GameplayClient.tsx");
  assert.match(client,/<MatchControls[\s\S]*submit=\{submitMatchAction\}/);
  const controls=read("MatchControls.tsx");
  assert.match(controls,/<DecisionSessionLayer[^>]*submit=\{submit\}/);
  assert.match(controls,/<DeckInspectionLayer[^>]*submit=\{submit\}/);
  assert.doesNotMatch(read("DecisionSessionLayer.tsx")+read("DeckInspectionLayer.tsx"),/fetch\(/);
});

test("decision HUD publishes only semantic changes and rejects retired owners",()=>{
  const store=createBoardChoiceStore<{id:string;prompt:string;confirm:()=>void}>();
  const a=Symbol("session-a"),b=Symbol("session-b");
  let renders=0;
  const unsubscribe=store.subscribe(()=>{renders++;});
  const first={id:"choice",prompt:"Choose a Bakugan",confirm:()=>{}};
  store.publish(a,first,"revision-1");
  // A HUD subscriber rerender produces a different callback and object.
  store.publish(a,{...first,confirm:()=>{}},"revision-1");
  assert.equal(renders,1);assert.equal(store.getSnapshot(),first);
  store.publish(a,{...first,prompt:"Confirm selected Bakugan"},"revision-2");
  assert.equal(renders,2);
  store.publish(b,{...first},"revision-1");
  store.clear(a,"choice");
  assert.notEqual(store.getSnapshot(),null);
  assert.equal(renders,3);
  store.clear(b,"choice");store.clear(b,"choice");
  assert.equal(renders,4);assert.equal(store.getSnapshot(),null);
  unsubscribe();
  store.publish(a,first,"revision-3");assert.equal(renders,4);
});

test("decision HUD stores do not leak across live, replay or test sessions",()=>{
  const first=createBoardChoiceStore<{id:string}>(),second=createBoardChoiceStore<{id:string}>();
  const owner=Symbol("session");
  first.publish(owner,{id:"same-choice"},"1");
  assert.equal(second.getSnapshot(),null);
  second.publish(owner,{id:"same-choice"},"1");
  first.clear(owner,"same-choice");
  assert.equal(first.getSnapshot(),null);
  assert.equal(second.getSnapshot()?.id,"same-choice");
});
