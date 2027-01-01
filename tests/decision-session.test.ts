import {createBoardChoiceStore} from "../components/gameplay/boardChoiceStore";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch} from "../lib/game";
import type {ChoiceField,PendingCardChoice} from "../lib/rules/choices";
import {canCancelCardDecision,canSubmitDecision,completedChoiceAnswers,decisionFields,decisionPresentation,decisionWaiting,independentHandField,legalNumberOptions,localChoiceFields,moveDecisionId,nextDecisionField,orderedTriggerIdsForSubmission} from "../components/gameplay/decisionSessionState";
import {assignChoice,choiceValues,fieldRepresentation,toggleChoice} from "../components/gameplay/targetingState";
import {reconcileHandSelection,reconcileChoiceAnswers} from "../components/gameplay/choiceSelectionContinuity";
import {decisionDeckPresentationField,disclosedDeckOptions,disclosedDeckPreviewOption,observableMixedDeckField,orderedDisclosedDeckOptions,passiveDeckViewerIds,renderableDeckInspectionField} from "../components/gameplay/deckInspectionPresentation";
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

test("Scan placement displays the shared gallery without a redundant viewer step or a second choice owner",()=>{
  const {match,p,pending}=fixture();
  const viewer=field({id:"orderedCardIds",kind:"deck-order",label:"Inspect the top card",timing:"resolve",deckScope:{kind:"top",count:1},deckInteraction:"look",viewerOnly:true,minimum:0,maximum:1,required:false,options:[{id:"a",label:"A",card:p.hand[0]}]});
  const placement=field({id:"mode",kind:"mode",label:"Where should this card go?",timing:"resolve",options:[{id:"top",label:"Leave on top"},{id:"bottom",label:"Put on bottom"}]});
  match.pendingChoice=pending([viewer,placement],{kind:"resolution"});
  const fields=decisionFields(match,"p");
  assert.equal(renderableDeckInspectionField(fields,"p"),undefined);
  const answers=completedChoiceAnswers(fields,{});
  assert.deepEqual(answers.orderedCardIds,["a"]);
  const completed=passiveDeckViewerIds(fields,answers,"p");
  assert.deepEqual(completed,["orderedCardIds"]);
  assert.equal(nextDecisionField(fields,completed,answers),placement);
  assert.equal(decisionDeckPresentationField(fields,placement,completed,"p"),viewer);
  for(const mode of ["top","bottom"])assert.equal(canSubmitDecision(match.pendingChoice,"p",fields,{mode}),true);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",fields,{mode:"illegal"}),false);
  assert.equal(decisionDeckPresentationField(fields,placement,completed,"o"),undefined);
  assert.equal(observableMixedDeckField(fields,"o"),undefined);
});

test("inspection reaction stays with the card until a physical target must be selected",()=>{
  const {match,p,pending}=fixture();
  const viewer=field({id:"orderedCardIds",kind:"deck-order",deckScope:{kind:"top",count:1},viewerOnly:true,minimum:0,maximum:1,options:[{id:"a",label:"A",card:p.hand[0]}]});
  const confirm=field(),target=field({id:"targetBakuganId",kind:"bakugan",options:[{id:"legal-target",label:"Legal target"}]});
  match.pendingChoice=pending([viewer,confirm,target],{kind:"resolution"});
  const fields=decisionFields(match,"p"),answers=completedChoiceAnswers(fields,{});
  const completed=passiveDeckViewerIds(fields,answers,"p");
  assert.equal(renderableDeckInspectionField(fields,"p"),undefined);
  assert.equal(nextDecisionField(fields,completed,answers),confirm);
  assert.equal(decisionDeckPresentationField(fields,confirm,completed,"p"),viewer);
  assert.equal(decisionDeckPresentationField(fields,target,[...completed,"confirmed"],"p"),undefined);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",fields,{confirmed:false}),true);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",fields,{confirmed:true}),false);
  assert.equal(canSubmitDecision(match.pendingChoice,"p",fields,{confirmed:true,targetBakuganId:"legal-target"}),true);
  assert.deepEqual(passiveDeckViewerIds([viewer,target],completedChoiceAnswers([viewer,target],{}),"p"),[]);
});

test("deck presentation only uses disclosed faces, permits public observation, and preserves reorder permissions",()=>{
  const {p,hand}=fixture();
  const ordered=field({id:"orderedCardIds",kind:"deck-order",deckScope:{kind:"top",count:2},minimum:2,maximum:2,options:p.hand.map(card=>({id:card.id,label:card.name,card}))});
  assert.equal(renderableDeckInspectionField([ordered],"p"),ordered);
  assert.deepEqual(orderedDisclosedDeckOptions(ordered,["b","a"]).map(o=>o.id),["b","a"]);
  assert.deepEqual(orderedDisclosedDeckOptions({...ordered,viewerOnly:true},["b","a"]).map(o=>o.id),["a","b"]);
  assert.deepEqual(orderedDisclosedDeckOptions(ordered,["b","stale","b","a"]).map(o=>o.id),["b","a"]);
  assert.equal(decisionDeckPresentationField([ordered,hand],ordered,[],"p"),ordered);
  assert.equal(decisionDeckPresentationField([ordered,hand],hand,["orderedCardIds"],"p"),undefined);
  assert.equal(observableMixedDeckField([ordered,hand],"o"),undefined);
  assert.equal(disclosedDeckPreviewOption([ordered],"p","a"),ordered.options[0]);
  assert.equal(disclosedDeckPreviewOption([ordered],"o","a"),undefined);
  assert.equal(disclosedDeckPreviewOption([ordered],"p","stale"),undefined);
  const publicDeck={...ordered,visibility:"public" as const};
  assert.equal(observableMixedDeckField([publicDeck,hand],"o"),publicDeck);
  assert.equal(disclosedDeckPreviewOption([publicDeck],"o","a"),publicDeck.options[0]);
  assert.equal(observableMixedDeckField([publicDeck,{...hand,chooserId:"o"}],"o"),undefined);
  const concealed={...ordered,options:[{id:"a",label:"Hidden",card:{...p.hand[0],catalogId:"hidden"}},{id:"b",label:"Unknown"}]};
  assert.deepEqual(disclosedDeckOptions(concealed),[]);
  assert.equal(disclosedDeckPreviewOption([concealed],"p","a"),undefined);
  assert.equal(decisionDeckPresentationField([concealed],concealed,[],"p"),undefined);
  assert.equal(renderableDeckInspectionField([concealed],"p"),undefined);
  const representation={zone:"deck-browser" as const,identity:{kind:"card" as const,id:"a"},shape:"rect" as const};
  assert.equal(fieldRepresentation(ordered,[representation]),representation);
});

test("compound deck rendering uses the preview-capable shared browser and the existing submission controller",()=>{
  const source=readFileSync(new URL("../components/gameplay/DecisionSessionLayer.tsx",import.meta.url),"utf8");
  const browser=readFileSync(new URL("../components/gameplay/CardZoneBrowser.tsx",import.meta.url),"utf8");
  assert.match(source,/if\(deckView\)[\s\S]*?<CardZoneBrowser zone="deck"[\s\S]*?hudControlled/);
  assert.match(browser,/data-zone-kind=\{zone==="deck"\?"deck-browser"/);
  assert.match(browser,/<figure[^>]*data-card-id=\{card.id\}/);
  assert.doesNotMatch(source,/fetch\(/);
});
