import { temporaryAmount } from "../lib/rules/temporary";
import {nextControlledTestDecision,testAiDecision} from "../lib/testing/ai";
import {runSimulation} from "../lib/testing/simulation";
import {regressionTestSource} from "../lib/testing/regression-model";
import {verifyTestRegression} from "../lib/testing/regression";
import {MotionRuntime} from "../components/gameplay/animation/core/motionRuntime";
import type {PresentationDiagnostic} from "../components/gameplay/animation/core/observation";
import test from "node:test";
import assert from "node:assert/strict";
import {createTestRecipe,writeTestSession,readTestSession} from "../lib/testing/session";
import {TestTimeline,type TestRuntimeView} from "../lib/testing/timeline";
import {CHANGE_LIMIT,TRACE_LIMIT,diffTestState,hitTestBreakpoint,recordTestTrace,TestCommandRejected,traceNewChoices} from "../lib/testing/diagnostics";
import {withEngineTrace,traceEngine} from "../lib/engine/execution-trace";
import {historyChildren,historyPath,normalizeTestCommand,validateTestHistory,TEST_HISTORY_LIMIT,type TestActor} from "../lib/testing/history";
import {openTestSession,simulateTestGames,type TestWorkerPort} from "../lib/testing/transport";
import type {TestWorkerRequest,TestWorkerResponse} from "../lib/testing/protocol";
import type {GameCommand} from "../lib/engine/types";
import {testActions} from "../components/testing/testActions";
import {scenarioFromOpening,changeScenarioPhase} from "../lib/testing/scenario-model";
import {CARDS} from "../lib/data";
import {reviewedRuleDefinitionForAuthoring,ruleDefinitionForCard} from "../lib/rules/catalogue";
import {CONTROLLED_CATALOGUE} from "../lib/content/catalogue";
import {createCardAuthoringBundle} from "../lib/content/card-authoring";
import {authoredRulesFromDefinition} from "../lib/content/rule-authoring-schema";
import {testDraftFromBundle} from "../lib/testing/draft-input";
import {prepareTestingHandoff,readTestingHandoff,retireTestingHandoff} from "../lib/testing/testing-handoff";
import {replayTestCheckpoint,validateReplayTestCheckpoint} from "../lib/testing/replay-checkpoint";
import {replayStateHash} from "../lib/engine/replay-codec";
import type {ReplayFrame} from "../lib/engine/replay-types";

const recipe=createTestRecipe("12345678-1234-4234-8234-123456789abc","execution-fixed");
const command=(t:TestTimeline,actor:TestActor,command:GameCommand)=>t.apply({type:"command",actor,command},t.view().revision);
const seek=(t:TestTimeline,node:number)=>t.apply({type:"seek",node},t.view().revision);
const drawBoth=(t:TestTimeline)=>{command(t,"test-a",{type:"DRAW_TURN_CARD"});return command(t,"test-b",{type:"DRAW_TURN_CARD"});};
const skipBoth=(t:TestTimeline)=>{command(t,"test-a",{type:"ENERGIZE"});return command(t,"test-b",{type:"ENERGIZE"});};
const actionTypes=(v:TestRuntimeView,actor:"test-a"|"test-b")=>testActions(v.frame.match,actor,v.frame.clock).map(a=>a.command.type);

test("each isolated command retains player-scoped presentation events across recovery",()=>{
 const timeline=new TestTimeline(recipe);
 const step=command(timeline,"test-a",{type:"DRAW_TURN_CARD"});
 assert.deepEqual(Object.keys(step.frame.eventsBySeat??{}),["test-a","test-b"]);
 assert.ok(Array.isArray(step.frame.eventsBySeat?.["test-a"]));
 assert.ok(Array.isArray(step.frame.eventsBySeat?.["test-b"]));
 const restored=new TestTimeline(recipe,step.history,timeline.opening.fingerprint);
 assert.deepEqual(restored.view().frame.eventsBySeat,step.frame.eventsBySeat);
});

test("both test seats execute the real Draw, Energize, Selection and Roll flow",()=>{
 const t=new TestTimeline(recipe),original=t.view();
 assert.equal(original.frame.match.phase,"draw");
 assert.ok(actionTypes(original,"test-a").includes("DRAW_TURN_CARD"));
 const energized=drawBoth(t);assert.equal(energized.frame.match.phase,"energize");
 const selected=skipBoth(t);assert.equal(selected.frame.match.phase,"selection");
 for(const p of selected.frame.match.players)command(t,p.id as TestActor,{type:"SELECT_BAKUGAN",bakuganId:p.bakugan[0].id});
 assert.equal(t.view().frame.match.phase,"preRoll");
 for(let i=0;i<2;i++)command(t,t.view().frame.match.priority as TestActor,{type:"PASS_PRIORITY"});
 assert.equal(t.view().frame.match.phase,"target");
 const cells=t.view().frame.match.placements.map(p=>p.cell);
 command(t,"test-a",{type:"SELECT_ROLL_TARGET",cell:cells[0]});
 command(t,"test-b",{type:"SELECT_ROLL_TARGET",cell:cells[1]});
 command(t,"test-a",{type:"CONFIRM_ROLL"});
 const rolled=command(t,"test-b",{type:"CONFIRM_ROLL"});
 assert.ok(["power","target","reroll","retract"].includes(rolled.frame.match.phase));
 assert.equal(rolled.history.nodes.length,12);
 assert.ok(rolled.frame.clock>original.frame.clock);
 assert.equal(rolled.frame.match.players[0].deck+rolled.frame.match.players[0].hand.length,40);
 assert.deepEqual(t.opening.match,original.frame.match);
 const restored=new TestTimeline(recipe,rolled.history,t.opening.fingerprint);
 assert.deepEqual(restored.view().frame,rolled.frame);
});
test("seeking is non-destructive; different commands create retained independent branches",()=>{
 const t=new TestTimeline(recipe);drawBoth(t);
 const base=t.view(),card=base.frame.match.players[0].hand[0];
 const a=command(t,"test-a",{type:"ENERGIZE",cardId:card.id});
 t.apply({type:"checkpoint",name:"Energy in play"},a.revision);
 seek(t,2);
 const b=command(t,"test-a",{type:"ENERGIZE"});
 assert.equal(b.history.cursor,4);assert.deepEqual(historyChildren(b.history,2).map(n=>n.id),[3,4]);
 assert.deepEqual(historyPath(b.history).map(n=>n.id),[1,2,4]);assert.notEqual(a.frame.fingerprint,b.frame.fingerprint);
 assert.equal(seek(t,3).frame.fingerprint,a.frame.fingerprint);
 assert.equal(seek(t,4).frame.fingerprint,b.frame.fingerprint);
 const restored=new TestTimeline(recipe,t.view().history,t.opening.fingerprint);
 assert.equal(restored.view().frame.fingerprint,b.frame.fingerprint);
 assert.deepEqual(restored.view().history.checkpoints,[{node:3,name:"Energy in play"}]);
 const again=seek(restored,3);assert.equal(again.frame.fingerprint,a.frame.fingerprint);
 restored.apply({type:"remove-checkpoint",node:3},again.revision);assert.deepEqual(restored.view().history.checkpoints,[]);
});
test("stale revision, illegal action, forbidden system/lobby command and malformed history are atomic",()=>{
 const t=new TestTimeline(recipe),before=t.view();
 assert.throws(()=>t.apply({type:"seek",node:0},1),/state changed/);
 assert.throws(()=>command(t,"test-a",{type:"PLAY_CARD",cardId:"missing",choices:{}}),error=>{
  assert.ok(error instanceof TestCommandRejected);
  assert.equal(error.diagnostic.cursor,0);
  assert.equal(error.diagnostic.actor,"test-a");
  assert.equal(error.diagnostic.trace.entries[0].label,"PLAY_CARD");
  assert.equal(error.diagnostic.trace.boundaries.length,0);
  return true;
 });
 assert.throws(()=>command(t,"system",{type:"CONCEDE"}),/Unsupported system/);
 assert.throws(()=>command(t,"test-a",{type:"RESOLVE_DEADLINE"}),/Only the test clock/);
 assert.throws(()=>normalizeTestCommand({type:"JOIN_PLAYER",player:{id:"live-user"}},"test-a"),/not available/);
 assert.deepEqual(t.view(),before);
 const a=command(t,"test-a",{type:"DRAW_TURN_CARD"}),bad=structuredClone(a.history);
 bad.nodes[0].fingerprint="0000000000000000";assert.throws(()=>new TestTimeline(recipe,bad),/history mismatch/);
 bad.nodes[0].parent=1;assert.throws(()=>validateTestHistory(bad),/Invalid test history number/);
 assert.throws(()=>validateTestHistory({...a.history,nodes:Array(TEST_HISTORY_LIMIT+1).fill(a.history.nodes[0])}),/Invalid test history list/);
 assert.throws(()=>new TestTimeline(recipe,undefined,"0000000000000000"),/no longer matches/);
});
test("real Action play through staged announcement and Batch resolution is repeatable",()=>{
 const base=new TestTimeline(recipe),config=changeScenarioPhase(scenarioFromOpening(base.opening.match),"power");
 config.starting="A";config.priority="A";config.players.A.energy=10;
 const candidates=CARDS.filter(c=>c.type==="Action"&&typeof c.cost==="number"&&c.cost<=2&&/draw/i.test(c.effect)).filter(c=>{try{return !ruleDefinitionForCard(c).play.choices.some(c=>c.timing==="announce"||c.timing==="pay");}catch{return false;}});
 assert.ok(candidates.length);config.players.A.zones.hand[0]=candidates[0].catalogId;
 const custom=createTestRecipe(recipe.sessionId,recipe.seed,config),t=new TestTimeline(custom);
 const card=t.view().frame.match.players[0].hand[0];
 assert.ok(testActions(t.view().frame.match,"test-a",t.view().frame.clock).some(a=>a.cardId===card.id));
 const staged=command(t,"test-a",{type:"PREPARE_CARD_PLAY",cardId:card.id,choices:{}});
 assert.ok(staged.frame.match.batch.some(b=>b.card.id===card.id));
 assert.ok(staged.frame.match.players[0].energy<=10);
 for(let i=0;i<2;i++)command(t,t.view().frame.match.priority as TestActor,{type:"PASS_PRIORITY"});
 const latest=t.view();assert.ok(!latest.frame.match.batch.some(b=>b.card.id===card.id)||latest.frame.match.pendingChoice);
 const restored=new TestTimeline(custom,latest.history).view();
 assert.equal(restored.frame.fingerprint,latest.frame.fingerprint);
 assert.deepEqual(restored.diagnostics,latest.diagnostics);
 assert.ok(latest.diagnostics?.trace.entries.some(entry=>entry.kind==="action"));
 assert.ok(latest.diagnostics?.trace.entries.some(entry=>entry.kind==="effect"));
 assert.equal(hitTestBreakpoint(latest.diagnostics?.trace,["command","effect"]),"effect");
});
test("explicit deadline advances logical time; normal elapsed wall time does not mutate the snapshot",()=>{
 const t=new TestTimeline(recipe),before=t.view(),deadline=before.frame.match.deadline;
 assert.deepEqual(t.view(),before);
 const result=command(t,"system",{type:"RESOLVE_DEADLINE"});
 assert.ok(result.frame.clock>deadline);assert.equal(result.history.nodes[0].actor,"system");
 assert.equal(new TestTimeline(recipe,result.history).view().frame.fingerprint,result.frame.fingerprint);
});
test("recovery stores only a validated bounded recipe and command journal",()=>{
 const t=new TestTimeline(recipe);drawBoth(t);
 const data=new Map<string,string>(),store={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};
 const record={recipe,fingerprint:t.opening.fingerprint,history:t.view().history};
 assert.equal(writeTestSession(store,"admin",record),true);assert.deepEqual(readTestSession(store,"admin"),{kind:"ready",record});
 const raw=[...data.values()][0];assert.ok(!raw.includes("deckCards")&&!raw.includes("undoWindow")&&!raw.includes("__engine"));
 assert.deepEqual(readTestSession(store,"other"),{kind:"empty"});
});
test("persistent transport supports one in-flight request, recoverable engine rejection and explicit close",async()=>{
 let timeline:TestTimeline|undefined,terminated=0,held:TestWorkerRequest|undefined;
 const port:TestWorkerPort={onmessage:null,onerror:null,onmessageerror:null,terminate(){terminated++;},postMessage(req){
  if(req.type==="open"){timeline=new TestTimeline(req.recipe);deliver({type:"opened",requestId:req.requestId,opening:timeline.opening,view:timeline.view()});}
  else held=req;
 }};
 function deliver(message:TestWorkerResponse){port.onmessage?.({data:message} as MessageEvent<TestWorkerResponse>);}
 const handle=await openTestSession(()=>port,recipe,new AbortController().signal,500);
 const first=handle.operate({type:"command",actor:"test-a",command:{type:"DRAW_TURN_CARD"}},0);
 await assert.rejects(handle.operate({type:"seek",node:0},0),/already in progress/);
 const request=held!;assert.equal(request.type,"operate");if(request.type!=="operate")throw Error("wrong request");
 deliver({type:"updated",requestId:"stale",view:timeline!.view()});
 deliver({type:"updated",requestId:request.requestId,view:timeline!.apply(request.intent,request.expectedRevision)});
 const next=await first;assert.equal(next.history.cursor,1);assert.equal(terminated,0);
 const rejection=handle.operate({type:"seek",node:99},1);deliver({type:"error",requestId:held!.requestId,message:"Unknown test timeline position."});
 await assert.rejects(rejection,/Unknown test timeline/);assert.equal(handle.isClosed(),false);
 const illegal=handle.operate({type:"command",actor:"test-a",command:{type:"DRAW_TURN_CARD"}},1);
 const illegalRequest=held!;
 assert.equal(illegalRequest.type,"operate");
 if(illegalRequest.type!=="operate")throw Error("wrong request");
 try{
  timeline!.apply(illegalRequest.intent,illegalRequest.expectedRevision);
  assert.fail("Repeated draw was accepted");
 }catch(error){
  if(!(error instanceof TestCommandRejected))throw error;
  deliver({type:"error",requestId:illegalRequest.requestId,message:error.message,rejection:error.diagnostic});
 }
 await assert.rejects(illegal,error=>error instanceof TestCommandRejected&&error.diagnostic.cursor===1);
 assert.equal(timeline!.view().revision,1);
 assert.equal(handle.isClosed(),false);
 const closing=handle.operate({type:"seek",node:0},1);handle.close();await assert.rejects(closing,/cancelled/);
 assert.equal(terminated,1);assert.equal(handle.isClosed(),true);assert.equal(port.onmessage,null);
});

test("diagnostics follow the branch parent and observe net stable card-zone changes",()=>{
 const t=new TestTimeline(recipe);
 const base=drawBoth(t),card=base.frame.match.players[0].hand[0];
 const energized=command(t,"test-a",{type:"ENERGIZE",cardId:card.id});
 assert.equal(energized.diagnostics?.diff.parent,base.history.cursor);
 assert.ok(energized.diagnostics?.diff.changes.some(change=>change.section==="Player A"&&change.path.join("/")===`hand/${card.id}`&&change.after===undefined));
 assert.ok(energized.diagnostics?.diff.changes.some(change=>change.section==="Player A"&&change.path.join("/")===`energyZone/${card.id}`&&change.before===undefined));
 seek(t,base.history.cursor);
 const skipped=command(t,"test-a",{type:"ENERGIZE"});
 assert.equal(skipped.diagnostics?.diff.parent,base.history.cursor);
 assert.ok(!skipped.diagnostics?.diff.changes.some(change=>change.path.includes(card.id)));
 assert.deepEqual(seek(t,energized.history.cursor).diagnostics,energized.diagnostics);
 assert.equal(seek(t,0).diagnostics,undefined);
});

test("bounded trace keeps safe breakpoint markers and restores the observer after a throw",()=>{
 const {trace,emit}=recordTestTrace();
 const detail={amount:1};
 assert.throws(()=>withEngineTrace(emit,()=>{
  traceEngine(()=>({kind:"modifier",label:"Modifier",detail}));
  detail.amount=9;
  for(let i=0;i<TRACE_LIMIT;i++)traceEngine(()=>({kind:"condition",label:"Condition"}));
  traceEngine(()=>({kind:"effect",label:"Effect"}),"effect");
  throw Error("Rejected");
 }),/Rejected/);
 traceEngine(()=>{throw Error("Observer leaked");},"command");
 assert.equal(trace.entries.length,TRACE_LIMIT);
 assert.equal(trace.omitted,2);
 assert.deepEqual(trace.entries[0].detail,{amount:1});
 assert.deepEqual(trace.boundaries,["effect"]);
 assert.equal(hitTestBreakpoint(trace,["command"]),undefined);
 assert.equal(hitTestBreakpoint(trace,["effect"]),"effect");

 const t=new TestTimeline(recipe);
 const before=t.view().frame,after=structuredClone(before);
 after.match.coinFlipResults=Object.fromEntries(Array.from({length:CHANGE_LIMIT+1},(_,i)=>["coin-"+i,"heads"]));
 const diff=diffTestState(0,before,after);
 assert.equal(diff.changes.length,CHANGE_LIMIT);
 assert.equal(diff.truncated,true);
});

test("choice breakpoints follow the active trigger ordering request",()=>{
 const base=new TestTimeline(recipe).view().frame.match;
 const first={id:"order-a",event:"test",controllerId:"test-a",triggerIds:["a1","a2"],triggers:[]};
 const second={id:"order-b",event:"test",controllerId:"test-b",triggerIds:["b1","b2"],triggers:[]};
 const staged={...base,triggerOrders:[first,second]};
 const initial=recordTestTrace();
 traceNewChoices(base,staged,initial.emit);
 assert.deepEqual(initial.trace.entries.map(entry=>entry.detail?.choiceId),["order-a"]);
 const next=recordTestTrace();
 traceNewChoices(staged,{...base,triggerOrders:[{...first,orderedIds:first.triggerIds},second]},next.emit);
 assert.deepEqual(next.trace.entries.map(entry=>entry.detail?.choiceId),["order-b"]);
 assert.equal(hitTestBreakpoint(next.trace,["choice"]),"choice");
});

function draftPrinting(id:string, newAmount?:number) {
 const card=CONTROLLED_CATALOGUE.find(candidate=>candidate.id===id)!;
 const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring(id));
 if(newAmount!==undefined){
  const instruction=rules.abilities[0].instructions[0];
  const action=instruction.actions[0];
  assert.equal(action.kind,"modify-stat");
  if(action.kind!=="modify-stat")throw Error("Expected a modifier");
  const sourceText="+"+newAmount+" [B].";
  const updated={...action,amount:newAmount};
  rules.abilities[0].instructions=[{...instruction,sourceText,actions:[updated],effects:[updated]}];
  return testDraftFromBundle(createCardAuthoringBundle({...card,effect:sourceText},id,rules));
 }
 return testDraftFromBundle(createCardAuthoringBundle(card,id,rules));
}

test("multiple draft printings execute authored rules and recover outside the live catalogue",()=>{
 const action=draftPrinting("bb-2",777),hero=draftPrinting("bb-187");
 const draftRecipe=createTestRecipe(recipe.sessionId,recipe.seed,undefined,{drafts:{cards:[action,hero],focus:action.card.id}});
 const t=new TestTimeline(draftRecipe);
 const first=t.opening.match.players[0];
 assert.equal(t.opening.match.phase,"power");
 assert.ok(first.hand.some(card=>card.catalogId===hero.card.id&&card.testingDraft===recipe.sessionId));
 const card=first.hand.find(card=>card.catalogId===action.card.id)!;
 assert.equal(card.effect,"+777 [B].");
 assert.throws(()=>ruleDefinitionForCard(card),/outside its testing session/);
 const played=command(t,"test-a",{type:"PREPARE_CARD_PLAY",cardId:card.id,choices:{}});
 assert.ok(played.frame.match.batch.some(object=>object.card.id===card.id));
 for(let pass=0;pass<2;pass++)command(t,t.view().frame.match.priority as TestActor,{type:"PASS_PRIORITY"});
 const latest=t.view();
 assert.equal(temporaryAmount(latest.frame.match, first.bakugan[0].id, "power"),777);
 assert.equal(new TestTimeline(draftRecipe,latest.history,t.opening.fingerprint).view().frame.fingerprint,latest.frame.fingerprint);
 const original=CARDS.find(candidate=>candidate.catalogId===action.card.id)!;
 assert.notEqual(ruleDefinitionForCard(original).sourceText,card.effect);
});

test("card presets prepare each card type with the corresponding legal rules window",()=>{
 for(const [id,phase] of [["bb-2","power"],["bb-138","damage"],["av-71","damage"],["bb-187","power"],["bb-216","power"],["av-86","power"],["bb-282","selection"]]){
  const draft=draftPrinting(id);
  const t=new TestTimeline(createTestRecipe(recipe.sessionId,recipe.seed,undefined,{drafts:{cards:[draft],focus:id}}));
  assert.equal(t.opening.match.phase,phase,id);
  const [a,b]=t.opening.match.players;
  for(const player of [a,b])assert.equal(player.deck+player.hand.length+player.energyZone.length+player.heroes.length,40);
  if(phase==="damage"){
   const reveal=command(t,"test-a",{type:"REVEAL_DAMAGE_FLIP"});
   assert.equal(reveal.frame.match.revealedFlip?.catalogId,id);
   const idToPlay=reveal.frame.match.revealedFlip!.id;
   const played=command(t,"test-a",{type:"PLAY_DAMAGE_FLIP",cardId:idToPlay,choices:{}});
   assert.ok(played.frame.match.pendingChoice||played.frame.match.batch.some(item=>item.card.id===idToPlay));
  } else if(phase==="selection")assert.equal(a.bakugan[0].character.catalogId,id);
 }
 const hero=draftPrinting("bb-187");
 const active=new TestTimeline(createTestRecipe(recipe.sessionId,recipe.seed,undefined,{drafts:{cards:[hero],focus:"bb-187",activeHero:true}}));
 assert.equal(active.opening.match.players[0].heroes[0].catalogId,"bb-187");
});

test("replay checkpoint preserves real seat IDs, deck order and immutable source state",()=>{
 const baseline=new TestTimeline(recipe);
 const pre=baseline.opening.match;
 // Keep realistic, non-test seat IDs throughout the recorded battlefield.
 const recorded=JSON.parse(JSON.stringify(pre).replaceAll("test-a","recorded-a").replaceAll("test-b","recorded-b")) as typeof pre;
 const next=command(baseline,"test-a",{type:"DRAW_TURN_CARD"});
 const frame:ReplayFrame={index:0,at:baseline.opening.clock,commandType:"CREATE_MATCH",label:"Gameplay begins",state:recorded};
 const following:ReplayFrame={index:1,at:next.frame.clock,commandType:"DRAW_TURN_CARD",label:"Draw turn card",state:{...recorded,version:next.frame.match.version}};
 const reference={id:recorded.id,storage:"server" as const,before:recorded.version,after:following.state.version,command:following.commandType};
 const evidence={a:"recorded-a",t:following.at,s:"recorded-seed",c:{type:"DRAW_TURN_CARD" as const}};
 const checkpoint=replayTestCheckpoint([frame,following],reference,[evidence]);
 assert.throws(()=>replayTestCheckpoint([frame,following],reference,[]),/cannot be matched to a recorded command/);
 assert.throws(()=>replayTestCheckpoint([frame,following],reference,[evidence,evidence]),/cannot be matched to a recorded command/);
 const exact=structuredClone(recorded);
 const r=createTestRecipe(recipe.sessionId,recipe.seed,undefined,{replay:reference});
 const t=new TestTimeline(r,undefined,undefined,checkpoint);
 assert.deepEqual(t.opening.match,exact);
 assert.ok(testActions(t.opening.match,"test-a",t.opening.clock).some(action=>action.command.type==="DRAW_TURN_CARD"));
 const played=command(t,"test-a",{type:"DRAW_TURN_CARD"});
 assert.equal(played.frame.match.players[0].id,"recorded-a");
 assert.equal(played.frame.match.players[0].hand.at(-1)?.id,exact.players[0].deckCards[0].id);
 assert.deepEqual(recorded,exact);
 assert.equal(new TestTimeline(r,played.history,t.opening.fingerprint,checkpoint).view().frame.fingerprint,played.frame.fingerprint);
 assert.throws(()=>new TestTimeline(r),/complete playable checkpoint/);
 assert.throws(()=>replayTestCheckpoint([frame,{...following,label:"Replay gap — recovered"}],reference),/no exact checkpoint/);
 const redacted=structuredClone(recorded);
 redacted.players[1].deckCards=[];
 assert.throws(()=>validateReplayTestCheckpoint({...checkpoint,match:redacted,fingerprint:replayStateHash(redacted)},reference),/Private deck order/);
});

test("handoffs scope draft and replay inputs to the account and carry versioned recipes",()=>{
 const data=new Map<string,string>(),storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value),removeItem:(key:string)=>data.delete(key)};
 const draft=draftPrinting("bb-2");
 const url=prepareTestingHandoff(storage,"admin",{draft},recipe.sessionId,1000);
 assert.equal(url,"/admin/testing?handoff="+recipe.sessionId);
 assert.ok("draft" in readTestingHandoff(storage,"admin",recipe.sessionId,1000));
 assert.throws(()=>readTestingHandoff(storage,"other",recipe.sessionId,1000),/unavailable/);
 assert.throws(()=>readTestingHandoff(storage,"admin",recipe.sessionId,90_000_000),/expired/);
 const replacement="12345678-4321-4321-8321-123456789abc";
 prepareTestingHandoff(storage,"admin",{draft},replacement,2000);
 prepareTestingHandoff(storage,"other",{draft},replacement,2000);
 retireTestingHandoff(storage,"admin",recipe.sessionId);
 assert.ok("draft" in readTestingHandoff(storage,"admin",replacement,2000));
 retireTestingHandoff(storage,"admin",replacement);
 retireTestingHandoff(storage,"admin",replacement);
 assert.throws(()=>readTestingHandoff(storage,"admin",replacement,2000),/unavailable/);
 assert.ok("draft" in readTestingHandoff(storage,"other",replacement,2000));
 assert.throws(()=>createTestRecipe(recipe.sessionId,recipe.seed,undefined,{drafts:{cards:[draft,draft],focus:"bb-2"}}),/one draft per printing/);
});

test("AI inspection is read-only and candidate diagnostics use the authoritative planner",()=>{
 const t=new TestTimeline(recipe);
 const opening=t.view();
 const draw=t.inspectAi("test-a",testAiDecision);
 assert.equal(draw.ready,true);
 assert.equal(draw.command?.type,"DRAW_TURN_CARD");
 assert.deepEqual(t.view(),opening);
 const power=changeScenarioPhase(scenarioFromOpening(t.opening.match),"power");
 power.priority="A";power.players.A.energy=10;
 const tactical=new TestTimeline(createTestRecipe(recipe.sessionId,recipe.seed,power));
 const before=tactical.view(),plan=tactical.inspectAi("test-a",testAiDecision);
 assert.ok(plan.diagnostics?.beforeFilter.length);
 assert.equal(plan.metrics?.matchVersion,before.frame.match.version);
 assert.ok(plan.command);
 assert.deepEqual(tactical.view(),before);
 assert.equal(tactical.inspectAi("test-b",testAiDecision).ready,false);
});

test("AI roll inspection reports actual ranked forecasts",()=>{
 const config=changeScenarioPhase(scenarioFromOpening(new TestTimeline(recipe).opening.match),"target");
 const t=new TestTimeline(createTestRecipe(recipe.sessionId,recipe.seed,config));
 const inspection=t.inspectAi("test-a",testAiDecision);
 assert.equal(inspection.command?.type,"SELECT_ROLL_TARGET");
 if(inspection.command?.type!=="SELECT_ROLL_TARGET")throw Error("Roll target not selected.");
 assert.equal(inspection.diagnostics?.rollTargets?.[0].cell,inspection.command.cell);
 assert.ok((inspection.diagnostics?.rollTargets?.length??0)>1);
});

test("cancelling simulation terminates just its worker and ignores late reports",async()=>{
 const signal=new AbortController();
 let terminated=0,request:TestWorkerRequest|undefined;
 const port:TestWorkerPort={onmessage:null,onerror:null,onmessageerror:null,terminate(){terminated++;},postMessage(message){request=message;}};
 const running=simulateTestGames(()=>port,recipe,{seed:"test",runs:2,maxCommands:20},signal.signal,()=>assert.fail("Unexpected progress"));
 assert.equal(request?.type,"simulate");
 signal.abort();
 await assert.rejects(running,/cancelled/);
 assert.equal(terminated,1);
 assert.equal(port.onmessage,null);
});

test("seeded simulation reports completed games and deterministic budget stops",()=>{
 const actual=runSimulation(recipe,"verification:1",300);
 assert.ok(["A","B","other-result"].includes(actual.outcome),JSON.stringify(actual));
 assert.ok(actual.commands>20&&actual.logicalMs>0);
 const bounded=runSimulation(recipe,"repeated:1",10);
 const repeated=runSimulation(recipe,"repeated:1",10);
 assert.equal(bounded.outcome,"command-limit");
 assert.deepEqual({...bounded,durationMs:0},{...repeated,durationMs:0});
});

test("checkpoint assertions and regression exports verify branches without changing the selected step",()=>{
 const t=new TestTimeline(recipe);
 const dealt=t.opening.match.players[0].deckCards[0].catalogId;
 command(t,"test-a",{type:"DRAW_TURN_CARD"});
 seek(t,0);
 const current=t.view();
 const assertions=[
  {node:0,field:"phase",operator:"equal",expected:"draw"},
  {node:1,field:"hand-card",seat:"A",operator:"equal",cardId:dealt,expected:"Yes"},
  {node:1,field:"pending",operator:"equal",expected:"No"},
 ] as const;
 assert.throws(()=>t.checkAssertions([...assertions] as Parameters<TestTimeline["checkAssertions"]>[0]),/Invalid assertion/);
 const valid=[
  assertions[0],assertions[1],{node:1,field:"hand",seat:"A",operator:"equal",expected:0} as const,
 ];
 assert.deepEqual(t.checkAssertions(valid).map(result=>result.passed),[true,true,false]);
 assert.deepEqual(t.view(),current);
 const fixture={schema:1 as const,recipe,fingerprint:t.opening.fingerprint,history:current.history,assertions:valid};
 assert.deepEqual(verifyTestRegression(JSON.parse(JSON.stringify(fixture))).assertions,t.checkAssertions(valid));
 assert.match(regressionTestSource(fixture),/verifyTestRegression\(fixture\)/);
 const storageData=new Map<string,string>();
 const storage={getItem:(key:string)=>storageData.get(key)??null,setItem:(key:string,value:string)=>storageData.set(key,value),removeItem:(key:string)=>storageData.delete(key)};
 assert.equal(writeTestSession(storage,"test-admin",fixture),true);
 const recovered=readTestSession(storage,"test-admin");
 assert.equal(recovered.kind,"ready");
 if(recovered.kind==="ready")assert.deepEqual(recovered.record.assertions,valid);
});

test("presentation observations capture timing, cancellation and scoped cleanup",()=>{
 let now=0,cleaned=0;
 const diagnostics:PresentationDiagnostic[]=[];
 const runtime=new MotionRuntime({
  now:()=>now,request:()=>1,cancel:()=>{},timeout:()=>1,clearTimeout:()=>{},
 },undefined,event=>diagnostics.push(event));
 runtime.schedule({id:"test-motion",resource:"hand",duration:450,blocking:true,acquire:scope=>scope.own(()=>{cleaned++;}),onFrame:()=>{}});
 assert.equal(runtime.inspect().blocking,1);
 now=65;
 runtime.cancelAll("Manual cancellation");
 assert.equal(cleaned,1);
 assert.deepEqual(diagnostics.map(item=>item.status),["scheduled","started","cancelled","cleared"]);
 assert.equal(diagnostics[2].elapsedMs,65);
 assert.equal(diagnostics[2].detail?.cleanups,1);
 assert.equal(diagnostics[3].detail?.active,0);
 assert.equal(diagnostics[3].detail?.blocking,0);
});

test("interactive AI plans only for enabled seats, journals commands and restores deterministically",()=>{
 const timeline=new TestTimeline(recipe),before=timeline.view();
 assert.equal(timeline.planAi([],nextControlledTestDecision),null);
 assert.throws(()=>timeline.planAi(["test-b","test-b"],nextControlledTestDecision),/Invalid AI controllers/);
 const first=timeline.planAi(["test-b"],nextControlledTestDecision);
 assert.deepEqual(first,{actor:"test-b",command:{type:"DRAW_TURN_CARD"}});
 assert.deepEqual(timeline.view(),before);
 const drawn=command(timeline,first!.actor,first!.command!);
 assert.equal(drawn.history.nodes[0].actor,"test-b");
 assert.equal(timeline.planAi(["test-b"],nextControlledTestDecision),null);
 const restored=new TestTimeline(recipe,drawn.history,timeline.opening.fingerprint);
 assert.equal(restored.view().frame.fingerprint,drawn.frame.fingerprint);
 const next=restored.planAi(["test-a","test-b"],nextControlledTestDecision);
 assert.deepEqual(next,{actor:"test-a",command:{type:"DRAW_TURN_CARD"}});
 command(restored,next!.actor,next!.command!);
 assert.equal(restored.view().frame.match.phase,"energize");
 seek(restored,0);
 assert.deepEqual(restored.planAi(["test-b"],nextControlledTestDecision),first);
});

test("interactive AI leaves a manual priority decision untouched",()=>{
 const base=new TestTimeline(recipe);
 const config=changeScenarioPhase(scenarioFromOpening(base.opening.match),"power");
 config.priority="A";config.players.A.energy=10;
 const timeline=new TestTimeline(createTestRecipe(recipe.sessionId,recipe.seed,config)),before=timeline.view();
 assert.equal(timeline.planAi(["test-b"],nextControlledTestDecision),null);
 const plan=timeline.planAi(["test-a","test-b"],nextControlledTestDecision);
 assert.equal(plan?.actor,"test-a");
 assert.ok(plan?.command);
 assert.deepEqual(timeline.view(),before);
});
