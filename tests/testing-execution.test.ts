import test from "node:test";
import assert from "node:assert/strict";
import {createTestRecipe,writeTestSession,readTestSession} from "../lib/testing/session";
import {TestTimeline,type TestRuntimeView} from "../lib/testing/timeline";
import {CHANGE_LIMIT,TRACE_LIMIT,diffTestState,hitTestBreakpoint,recordTestTrace,TestCommandRejected,traceNewChoices} from "../lib/testing/diagnostics";
import {withEngineTrace,traceEngine} from "../lib/engine/execution-trace";
import {historyChildren,historyPath,normalizeTestCommand,validateTestHistory,TEST_HISTORY_LIMIT,type TestActor} from "../lib/testing/history";
import {openTestSession,type TestWorkerPort} from "../lib/testing/transport";
import type {TestWorkerRequest,TestWorkerResponse} from "../lib/testing/protocol";
import type {GameCommand} from "../lib/engine/types";
import {testActions} from "../components/testing/testActions";
import {scenarioFromOpening,changeScenarioPhase} from "../lib/testing/scenario-model";
import {CARDS} from "../lib/data";
import {ruleDefinitionForCard} from "../lib/rules/catalogue";

const recipe=createTestRecipe("12345678-1234-4234-8234-123456789abc","execution-fixed");
const command=(t:TestTimeline,actor:TestActor,command:GameCommand)=>t.apply({type:"command",actor,command},t.view().revision);
const seek=(t:TestTimeline,node:number)=>t.apply({type:"seek",node},t.view().revision);
const drawBoth=(t:TestTimeline)=>{command(t,"test-a",{type:"DRAW_TURN_CARD"});return command(t,"test-b",{type:"DRAW_TURN_CARD"});};
const skipBoth=(t:TestTimeline)=>{command(t,"test-a",{type:"ENERGIZE"});return command(t,"test-b",{type:"ENERGIZE"});};
const actionTypes=(v:TestRuntimeView,actor:"test-a"|"test-b")=>testActions(v.frame.match,actor,v.frame.clock).map(a=>a.command.type);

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
