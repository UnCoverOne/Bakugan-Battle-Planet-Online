import {evaluateTestAssertion,validateTestAssertions,type TestAssertion} from "./assertions";
import type {nextControlledTestDecision,testAiDecision,TestSeat} from "./ai";
import {withIsolatedTestRules,type IsolatedDefinitions} from "../rules/isolated-definitions";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import {withEngineTrace,type EngineTraceSink} from "../engine/execution-trace";
import {diffTestState,recordTestTrace,TestCommandRejected,traceNewChoices,type TestStepDiagnostics} from "./diagnostics";
import {replayStateHash} from "../engine/replay-state-hash";
import {projectEventsForPlayer,type PublicGameEvent} from "../engine/projection";
import {EngineCommandError,EngineInvariantError,type GameCommand,type GameEvent} from "../engine/types";
import {executeTestTransition,testCommandTime,testFault} from "./transition";
import type {GameCard,MatchState} from "../game";
import {normalizeTestIntervention,type TestIntervention} from "./intervention-validation";
import {createTestOpening,type TestOpening} from "./opening-core";
import type {TestRecipe} from "./session";
import {validateTestRecipeCore} from "./session-validation";
import {checkpointName,emptyTestHistory,historyPath,normalizeTestActor,normalizeTestCommand,validateTestHistory,TEST_HISTORY_LIMIT,TEST_CHECKPOINT_LIMIT,type TestActor,type TestHistory,type TestHistoryNode} from "./history";

export type TestFrame={match:MatchState;clock:number;fingerprint:string;fault?:string;eventsBySeat?:Record<string,PublicGameEvent[]>};
export type TestRuntimeView={revision:number;history:TestHistory;frame:TestFrame;diagnostics?:TestStepDiagnostics};
export type TestIntent={type:"command";actor:TestActor;command:GameCommand}|{type:"seek";node:number}|{type:"checkpoint";name:string}|{type:"remove-checkpoint";node:number}|{type:"intervene";edit:TestIntervention};
export type TestInterventionExecutor=(parent:MatchState,input:unknown,cards?:ReadonlyMap<string,GameCard>)=>MatchState;
const MAX_CACHE=8;
function frameFrom(match:MatchState,clock:number,events?:readonly GameEvent[]):TestFrame{
 const fault=testFault(match);
 const eventsBySeat=events?Object.fromEntries(match.players.map(player=>[player.id,projectEventsForPlayer(events,player.id)])):undefined;
 return {match,clock,fingerprint:replayStateHash(match),...(fault?{fault}:{}),...(eventsBySeat?{eventsBySeat}:{})};
}
export class TestTimeline{
 readonly opening:TestOpening;
 private history:TestHistory;
 private frame:TestFrame;
 private revision=0;
 private diagnostics:TestStepDiagnostics|undefined;
 private cache=new Map<number,TestFrame>();
 private readonly definitions:IsolatedDefinitions;
 private readonly cards:ReadonlyMap<string,GameCard>;
 private interventionExecutor?:TestInterventionExecutor;
 constructor(recipe:TestRecipe,recovery?:TestHistory,expectedFingerprint?:string,checkpoint?:ReplayTestCheckpoint,
  runtime?:{cards:ReadonlyMap<string,GameCard>;definitions:IsolatedDefinitions},interventionExecutor?:TestInterventionExecutor){
  const validated=validateTestRecipeCore(recipe, (value, catalogue) => {
   if(catalogue&&recipe.catalogueDrafts&&value===recipe.catalogueDrafts)return recipe.catalogueDrafts;
   if(!recipe.drafts||value!==recipe.drafts.cards)throw Error("Drafts must be fully validated before opening.");
   return recipe.drafts.cards;
  });
  if((validated.drafts||validated.catalogueDrafts?.length)&&!runtime)throw Error("Draft runtime is required.");
  const prepared=runtime??{cards:new Map<string,GameCard>(),definitions:new Map()};
  this.definitions=prepared.definitions;this.cards=prepared.cards;
  this.interventionExecutor=interventionExecutor;
  this.opening=createTestOpening(validated,checkpoint,prepared);
  if(expectedFingerprint&&expectedFingerprint!==this.opening.fingerprint)throw Error("Saved test opening no longer matches the engine or catalogue.");
  this.history=recovery?validateTestHistory(recovery):emptyTestHistory();
  this.frame=frameFrom(this.opening.match,this.opening.clock);this.cache.set(0,this.frame);
  // Verify every branch on recovery; bounded cache prevents retaining a full
  // match snapshot for every command. No untrusted state is installed.
  for(const node of this.history.nodes)this.reconstruct(node.id);
  this.moveTo(this.history.cursor);
 }
 /** Enable advanced state edits only after the optional execution module has loaded. */
 setInterventionExecutor(executor:TestInterventionExecutor){this.interventionExecutor=executor;}
 private remember(id:number,frame:TestFrame){
  if(id===0)return;this.cache.delete(id);this.cache.set(id,frame);
  while(this.cache.size>MAX_CACHE+1){const victim=[...this.cache.keys()].find(k=>k!==0);if(victim===undefined)break;this.cache.delete(victim);}
 }
 private execute(parent:TestFrame,actor:TestActor,command:GameCommand,depth:number,emit?:EngineTraceSink):TestFrame{
  const clock=testCommandTime(parent,command);
  const reduce=()=>executeTestTransition(parent,actor,command,depth,this.opening.recipe,this.definitions,clock);
  emit?.({kind:"command",label:command.type,detail:{actor,command,clock,phase:parent.match.phase,priority:parent.match.priority}});
  const result=emit?withEngineTrace(emit,reduce):reduce();
  if(emit){
   for(const event of result.events){
    if(event.type==="COMMAND_ACCEPTED"||event.type==="COMMAND_COMPLETED"||event.type==="LOG_ENTRY_ADDED")continue;
    emit({kind:"event",label:event.type,detail:{sequence:event.sequence,actor:event.actorId,clock}});
   }
   if(!result.faulted)traceNewChoices(parent.match,result.state,emit);
   emit({kind:"command",label:command.type,outcome:result.faulted?"faulted":"completed",detail:{phase:result.state.phase,version:result.state.version,...(result.faulted?{reason:"Engine suspended; partial changes discarded"}:{})}},"command");
  }
  return frameFrom(result.state,clock,result.events);
 }
 private executeNode(parent:TestFrame,node:TestHistoryNode,depth:number,emit?:EngineTraceSink):TestFrame{
  if(node.command.type==="TEST_INTERVENTION"){
   if(!node.intervention)throw Error("Missing test intervention at step "+node.id+".");
   return this.executeIntervention(parent,node.intervention,emit);
  }
  return this.execute(parent,node.actor,node.command,depth,emit);
 }
 private executeIntervention(parent:TestFrame,edit:TestIntervention,emit?:EngineTraceSink):TestFrame{
  const clock=parent.clock+1000;
  if(!Number.isSafeInteger(clock)||clock>1900000000000)throw Error("Test logical clock exceeds its limit.");
  emit?.({kind:"command",label:"Administrator intervention",detail:{label:edit.label,edits:edit.edits.length,clock}},"command");
  if(!this.interventionExecutor)throw Error("Administrator intervention executor has not loaded.");
  const execute=this.interventionExecutor;
   const match=withIsolatedTestRules(this.opening.recipe.sessionId,this.definitions,()=>execute(parent.match,edit,this.cards));
  emit?.({kind:"command",label:"Administrator intervention",outcome:"completed",detail:{phase:match.phase,version:match.version}},"command");
  return frameFrom(match,clock);
 }
 private reconstruct(id:number):TestFrame{
  const hit=this.cache.get(id);if(hit)return hit;
  const path=historyPath(this.history,id);let parent=this.cache.get(0)!;let start=0;
  for(let i=path.length-1;i>=0;i--){const cached=this.cache.get(path[i].id);if(cached){parent=cached;start=i+1;break;}}
  for(let i=start;i<path.length;i++){
   const node=path[i],next=this.executeNode(parent,node,i+1);
   this.verify(node,next);
   this.remember(node.id,next);parent=next;
  }
  return parent;
 }
 private verify(node:TestHistoryNode,frame:TestFrame){
  if(frame.fingerprint!==node.fingerprint||frame.clock!==node.clock||frame.match.phase!==node.phase||frame.match.turn!==node.turn||frame.fault!==node.fault)throw Error("Test history mismatch at step "+node.id+".");
 }
 private moveTo(id:number){
  const node=this.history.nodes[id-1];
  if(!node){
   this.frame=this.reconstruct(0);this.diagnostics=undefined;
   return;
  }
  const parent=this.reconstruct(node.parent),{trace,emit}=recordTestTrace();
  const next=this.executeNode(parent,node,historyPath(this.history,id).length,emit);
  this.verify(node,next);
  const diff=diffTestState(node.parent,parent,next);
  if(next.fault)trace.boundaries=["command"];
  this.frame=next;this.diagnostics={trace,diff};this.remember(id,next);
 }
 checkAssertions(assertions:TestAssertion[]){
  return validateTestAssertions(assertions,this.history).map(assertion=>evaluateTestAssertion(this.reconstruct(assertion.node).match,assertion));
 }
 inspectAi(actor:TestSeat,plan:typeof testAiDecision){
  if(actor!=="test-a"&&actor!=="test-b")throw Error("Choose an AI player.");
  return {node:this.history.cursor,...plan(this.frame,this.opening.recipe,this.definitions,actor,true)};
 }
 planAi(seats:TestSeat[],plan:typeof nextControlledTestDecision){
  if(this.frame.fault)throw Error("Engine suspended. Seek to an earlier step or reset.");
  return plan(this.frame,this.opening.recipe,this.definitions,seats);
 }
 view():TestRuntimeView{return structuredClone({revision:this.revision,history:this.history,frame:this.frame,...(this.diagnostics?{diagnostics:this.diagnostics}:{})});}
 assertRevision(expectedRevision:number){
  if(expectedRevision!==this.revision)throw Error("Test state changed. Retry from the current timeline position.");
 }
 apply(intent:TestIntent,expectedRevision:number):TestRuntimeView{
  this.assertRevision(expectedRevision);
  if(intent.type==="seek"){
   if(!Number.isSafeInteger(intent.node)||intent.node<0||intent.node>this.history.nodes.length)throw Error("Unknown test timeline position.");
   if(intent.node!==this.history.cursor){this.moveTo(intent.node);this.history={...this.history,cursor:intent.node};}
  }else if(intent.type==="checkpoint"){
   const name=checkpointName(intent.name),remaining=this.history.checkpoints.filter(c=>c.node!==this.history.cursor);
   if(remaining.length>=TEST_CHECKPOINT_LIMIT)throw Error("Checkpoint limit reached.");
   this.history={...this.history,checkpoints:[...remaining,{node:this.history.cursor,name}]};
  }else if(intent.type==="remove-checkpoint"){
   if(!this.history.checkpoints.some(c=>c.node===intent.node))throw Error("Checkpoint not found.");
   this.history={...this.history,checkpoints:this.history.checkpoints.filter(c=>c.node!==intent.node)};
  }else if(intent.type==="intervene"){
   if(this.frame.fault)throw Error("Seek before the engine fault to edit this test.");
   if(this.history.nodes.length>=TEST_HISTORY_LIMIT)throw Error("Timeline limit reached. Reset the test to continue.");
   const edit=normalizeTestIntervention(intent.edit);
   const {trace,emit}=recordTestTrace();
   const next=this.executeIntervention(this.frame,edit,emit);
   if(next.fingerprint===this.frame.fingerprint)throw Error("Intervention produced no state change.");
   const node:TestHistoryNode={id:this.history.nodes.length+1,parent:this.history.cursor,actor:"system",command:{type:"TEST_INTERVENTION"},intervention:edit,
    fingerprint:next.fingerprint,clock:next.clock,phase:next.match.phase,turn:next.match.turn,...(next.fault?{fault:next.fault}:{})};
   const history=validateTestHistory({...this.history,schema:2,cursor:node.id,nodes:[...this.history.nodes,node]});
   const diff=diffTestState(node.parent,this.frame,next);
   this.history=history;this.frame=next;this.diagnostics={trace,diff};this.remember(node.id,next);
  }else if(intent.type==="command"){
   if(this.frame.fault)throw Error("Engine suspended. Seek to an earlier step or reset.");
   if(this.history.nodes.length>=TEST_HISTORY_LIMIT)throw Error("Timeline limit reached. Reset the test to continue.");
   const actor=normalizeTestActor(intent.actor),command=normalizeTestCommand(intent.command,actor);
   const {trace,emit}=recordTestTrace();
   let next:TestFrame;
   try{
    next=this.execute(this.frame,actor,command,historyPath(this.history).length+1,emit);
   }catch(cause){
    const message=(cause instanceof Error?cause.message:"Test command failed.").slice(0,1024);
    const code=cause instanceof EngineCommandError||cause instanceof EngineInvariantError?cause.code:undefined;
    throw new TestCommandRejected({cursor:this.history.cursor,actor,command,message,code,trace});
   }
   const node:TestHistoryNode={id:this.history.nodes.length+1,parent:this.history.cursor,actor,command,fingerprint:next.fingerprint,clock:next.clock,phase:next.match.phase,turn:next.match.turn,...(next.fault?{fault:next.fault}:{})};
   const history=validateTestHistory({...this.history,cursor:node.id,nodes:[...this.history.nodes,node]});
   const diff=diffTestState(node.parent,this.frame,next);
   if(next.fault)trace.boundaries=["command"];
   this.history=history;this.frame=next;this.diagnostics={trace,diff};this.remember(node.id,next);
  }else throw Error("Unknown test operation.");
  this.revision++;return this.view();
 }
}
