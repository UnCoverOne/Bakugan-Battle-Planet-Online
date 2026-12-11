import {reduceMatch} from "../engine/reducer";
import {canonicalJson} from "../engine/commands";
import {replayStateHash} from "../engine/replay-codec";
import {ENGINE_METADATA_KEY,type EngineBackedMatchState,type GameCommand} from "../engine/types";
import type {MatchState} from "../game";
import {createTestOpening,type TestOpening} from "./opening";
import type {TestRecipe} from "./session";
import {checkpointName,emptyTestHistory,historyPath,normalizeTestActor,normalizeTestCommand,validateTestHistory,TEST_HISTORY_LIMIT,TEST_CHECKPOINT_LIMIT,type TestActor,type TestHistory,type TestHistoryNode} from "./history";

export type TestFrame={match:MatchState;clock:number;fingerprint:string;fault?:string};
export type TestRuntimeView={revision:number;history:TestHistory;frame:TestFrame};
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
 private cache=new Map<number,TestFrame>();
 constructor(recipe:TestRecipe,recovery?:TestHistory,expectedFingerprint?:string){
  this.opening=createTestOpening(recipe);
  if(expectedFingerprint&&expectedFingerprint!==this.opening.fingerprint)throw Error("Saved test opening no longer matches the engine or catalogue.");
  this.history=recovery?validateTestHistory(recovery):emptyTestHistory();
  this.frame=frameFrom(this.opening.match,this.opening.clock);this.cache.set(0,this.frame);
  // Verify every branch on recovery; bounded cache prevents retaining a full
  // match snapshot for every command. No untrusted state is installed.
  for(const node of this.history.nodes)this.reconstruct(node.id);
  this.frame=this.reconstruct(this.history.cursor);
 }
 private remember(id:number,frame:TestFrame){
  if(id===0)return;this.cache.delete(id);this.cache.set(id,frame);
  while(this.cache.size>MAX_CACHE+1){const victim=[...this.cache.keys()].find(k=>k!==0);if(victim===undefined)break;this.cache.delete(victim);}
 }
 private execute(parent:TestFrame,actor:TestActor,command:GameCommand,depth:number):TestFrame{
  const clock=commandTime(parent,command),commandId="test-step-"+depth;
  const result=reduceMatch(parent.match,{gameId:parent.match.id,actorId:actor,command,commandId,expectedVersion:parent.match.version,issuedAt:clock,randomSeed:this.opening.recipe.seed+":"+commandId,requestHash:canonicalJson({actor,command,clock})});
  if(!result.changed||result.duplicate)throw Error("Command did not advance the test.");
  return frameFrom(result.state,clock);
 }
 private reconstruct(id:number):TestFrame{
  const hit=this.cache.get(id);if(hit)return hit;
  const path=historyPath(this.history,id);let parent=this.cache.get(0)!;let start=0;
  for(let i=path.length-1;i>=0;i--){const cached=this.cache.get(path[i].id);if(cached){parent=cached;start=i+1;break;}}
  for(let i=start;i<path.length;i++){
   const node=path[i],next=this.execute(parent,node.actor,node.command,i+1);
   if(next.fingerprint!==node.fingerprint||next.clock!==node.clock||next.match.phase!==node.phase||next.match.turn!==node.turn||next.fault!==node.fault)throw Error("Test history mismatch at step "+node.id+".");
   this.remember(node.id,next);parent=next;
  }
  return parent;
 }
 view():TestRuntimeView{return structuredClone({revision:this.revision,history:this.history,frame:this.frame});}
 apply(intent:TestIntent,expectedRevision:number):TestRuntimeView{
  if(expectedRevision!==this.revision)throw Error("Test state changed. Retry from the current timeline position.");
  if(intent.type==="seek"){
   if(!Number.isSafeInteger(intent.node)||intent.node<0||intent.node>this.history.nodes.length)throw Error("Unknown test timeline position.");
   const frame=this.reconstruct(intent.node);this.frame=frame;this.history={...this.history,cursor:intent.node};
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
   const next=this.execute(this.frame,actor,command,historyPath(this.history).length+1);
   const node:TestHistoryNode={id:this.history.nodes.length+1,parent:this.history.cursor,actor,command,fingerprint:next.fingerprint,clock:next.clock,phase:next.match.phase,turn:next.match.turn,...(next.fault?{fault:next.fault}:{})};
   const history=validateTestHistory({...this.history,cursor:node.id,nodes:[...this.history.nodes,node]});
   this.history=history;this.frame=next;this.remember(node.id,next);
  }else throw Error("Unknown test operation.");
  this.revision++;return this.view();
 }
}
