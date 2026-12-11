import {withIsolatedTestRules,type IsolatedDefinitions} from "../rules/isolated-definitions";
import {testDraftRuntime} from "./draft-input";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import {withEngineTrace,type EngineTraceSink} from "../engine/execution-trace";
import {diffTestState,recordTestTrace,TestCommandRejected,traceNewChoices,type TestStepDiagnostics} from "./diagnostics";
import {reduceMatch} from "../engine/reducer";
import {canonicalJson} from "../engine/commands";
import {replayStateHash} from "../engine/replay-codec";
import {ENGINE_METADATA_KEY,EngineCommandError,EngineInvariantError,type EngineBackedMatchState,type GameCommand} from "../engine/types";
import type {MatchState} from "../game";
import {createTestOpening,type TestOpening} from "./opening";
import {validateTestRecipe,type TestRecipe} from "./session";
import {checkpointName,emptyTestHistory,historyPath,normalizeTestActor,normalizeTestCommand,validateTestHistory,TEST_HISTORY_LIMIT,TEST_CHECKPOINT_LIMIT,type TestActor,type TestHistory,type TestHistoryNode} from "./history";

export type TestFrame={match:MatchState;clock:number;fingerprint:string;fault?:string};
export type TestRuntimeView={revision:number;history:TestHistory;frame:TestFrame;diagnostics?:TestStepDiagnostics};
export type TestIntent={type:"command";actor:TestActor;command:GameCommand}|{type:"seek";node:number}|{type:"checkpoint";name:string}|{type:"remove-checkpoint";node:number};
const MAX_CACHE=8;
function frameFrom(match:MatchState,clock:number):TestFrame{
 const fault=(match as EngineBackedMatchState)[ENGINE_METADATA_KEY]?.fault?.code;
 return {match,clock,fingerprint:replayStateHash(match),...(fault?{fault}:{})};
}
/** Time advances only on a command. Animation gates are satisfied using the
 * engine's logical timestamps, never wall-clock waits. Deadlines are explicit. */
function commandTime(frame:TestFrame,command:GameCommand){
 let at=frame.clock+1000;const m=frame.match;
 if(command.type==="DRAW_TURN_CARD")at=Math.max(at,m.drawReadyAt??0);
 if(command.type==="BEGIN_CORE_PLACEMENT")at=Math.max(at,m.startingPlayerRevealedAt??0);
 if(command.type==="COMPLETE_COIN_FLIP")at=Math.max(at,m.pendingCoinFlip?.resolveAt??0);
 if(command.type==="NEXT_TURN"&&m.phase==="charge")at=Math.max(at,m.deadline);
 if(command.type==="RESOLVE_DEADLINE")at=Math.max(at,m.deadline+1,m.startingPlayerRevealedAt??0);
 if(!Number.isSafeInteger(at)||at>1900000000000)throw Error("Test logical clock exceeds its limit.");
 return at;
}
export class TestTimeline{
 readonly opening:TestOpening;
 private history:TestHistory;
 private frame:TestFrame;
 private revision=0;
 private diagnostics:TestStepDiagnostics|undefined;
 private cache=new Map<number,TestFrame>();
 private readonly definitions:IsolatedDefinitions;
 constructor(recipe:TestRecipe,recovery?:TestHistory,expectedFingerprint?:string,checkpoint?:ReplayTestCheckpoint){
  const validated=validateTestRecipe(recipe);
  const runtime=testDraftRuntime(validated.sessionId,validated.drafts?.cards);
  this.definitions=runtime.definitions;
  this.opening=createTestOpening(validated,checkpoint,runtime);
  if(expectedFingerprint&&expectedFingerprint!==this.opening.fingerprint)throw Error("Saved test opening no longer matches the engine or catalogue.");
  this.history=recovery?validateTestHistory(recovery):emptyTestHistory();
  this.frame=frameFrom(this.opening.match,this.opening.clock);this.cache.set(0,this.frame);
  // Verify every branch on recovery; bounded cache prevents retaining a full
  // match snapshot for every command. No untrusted state is installed.
  for(const node of this.history.nodes)this.reconstruct(node.id);
  this.moveTo(this.history.cursor);
 }
 private remember(id:number,frame:TestFrame){
  if(id===0)return;this.cache.delete(id);this.cache.set(id,frame);
  while(this.cache.size>MAX_CACHE+1){const victim=[...this.cache.keys()].find(k=>k!==0);if(victim===undefined)break;this.cache.delete(victim);}
 }
 private execute(parent:TestFrame,actor:TestActor,command:GameCommand,depth:number,emit?:EngineTraceSink):TestFrame{
  const clock=commandTime(parent,command),commandId=this.opening.recipe.replay?this.opening.recipe.sessionId+":"+depth:"test-step-"+depth;
  const actorId=actor==="system"?actor:parent.match.players[actor==="test-a"?0:1].id;
  const reduce=()=>withIsolatedTestRules(this.opening.recipe.sessionId,this.definitions,()=>reduceMatch(parent.match,{gameId:parent.match.id,actorId,command,commandId,expectedVersion:parent.match.version,issuedAt:clock,randomSeed:this.opening.recipe.seed+":"+commandId,requestHash:canonicalJson({actor,command,clock})}));
  emit?.({kind:"command",label:command.type,detail:{actor,command,clock,phase:parent.match.phase,priority:parent.match.priority}});
  const result=emit?withEngineTrace(emit,reduce):reduce();
  if(!result.changed||result.duplicate)throw new EngineCommandError("NO_STATE_CHANGE","Command did not advance the test.");
  if(emit){
   if(!result.faulted)traceNewChoices(parent.match,result.state,emit);
   emit({kind:"command",label:command.type,outcome:result.faulted?"faulted":"completed",detail:{phase:result.state.phase,version:result.state.version,...(result.faulted?{reason:"Engine suspended; partial changes discarded"}:{})}},"command");
  }
  return frameFrom(result.state,clock);
 }
 private reconstruct(id:number):TestFrame{
  const hit=this.cache.get(id);if(hit)return hit;
  const path=historyPath(this.history,id);let parent=this.cache.get(0)!;let start=0;
  for(let i=path.length-1;i>=0;i--){const cached=this.cache.get(path[i].id);if(cached){parent=cached;start=i+1;break;}}
  for(let i=start;i<path.length;i++){
   const node=path[i],next=this.execute(parent,node.actor,node.command,i+1);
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
  const next=this.execute(parent,node.actor,node.command,historyPath(this.history,id).length,emit);
  this.verify(node,next);
  const diff=diffTestState(node.parent,parent,next);
  if(next.fault)trace.boundaries=["command"];
  this.frame=next;this.diagnostics={trace,diff};this.remember(id,next);
 }
 view():TestRuntimeView{return structuredClone({revision:this.revision,history:this.history,frame:this.frame,...(this.diagnostics?{diagnostics:this.diagnostics}:{})});}
 apply(intent:TestIntent,expectedRevision:number):TestRuntimeView{
  if(expectedRevision!==this.revision)throw Error("Test state changed. Retry from the current timeline position.");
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
