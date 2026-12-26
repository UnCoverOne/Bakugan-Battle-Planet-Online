import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import {CHANGE_LIMIT,TRACE_LIMIT,TestCommandRejected} from "./diagnostics";
import type {TestOpening} from "./opening";
import type {TestAnalysis,TestQuery,TestWorkerRequest,TestWorkerResponse} from "./protocol";
import {validateBrowserTestRecipe} from "./browser-session";
import type {TestRecipe} from "./session-core";
import {validateTestHistory,type TestHistory} from "./history";
import type {TestIntent,TestRuntimeView} from "./timeline";
import {validateSimulationOptions,type SimulationOptions,type SimulationRun} from "./simulation-model";

export type TestWorkerPort={
 onmessage:((event:MessageEvent<TestWorkerResponse>)=>void)|null;
 onerror:((event:ErrorEvent)=>void)|null;
 onmessageerror:((event:MessageEvent)=>void)|null;
 postMessage:(request:TestWorkerRequest)=>void;
 terminate:()=>void;
};
export const TEST_OPEN_TIMEOUT_MS=60000;
type Response=Extract<TestWorkerResponse,{type:"opened"|"updated"|"analysis"}>;
type SessionRequest = TestWorkerRequest extends infer R ? R extends {type:"open"|"operate"|"analyze"} ? Omit<R,"requestId"> : never : never;
export type TestRuntimeHandle={opening:TestOpening;view:TestRuntimeView;operate:(intent:TestIntent,revision:number)=>Promise<TestRuntimeView>;analyze:(query:TestQuery,revision:number)=>Promise<TestAnalysis>;close:()=>void;isClosed:()=>boolean};
function validateView(view:TestRuntimeView,seatIds:readonly string[]){
 const history=validateTestHistory(view.history),frame=view.frame;
 if(!Number.isSafeInteger(view.revision)||view.revision<0||!frame||!Number.isSafeInteger(frame.clock)||!/^[a-f0-9]{16}$/.test(frame.fingerprint)||frame.match?.players.length!==2||seatIds.some((id,i)=>frame.match.players[i]?.id!==id))throw Error("Invalid test worker snapshot.");
 const node=history.nodes[history.cursor-1];
 if(node&&(node.fingerprint!==frame.fingerprint||node.clock!==frame.clock||node.phase!==frame.match.phase||node.turn!==frame.match.turn||node.fault!==frame.fault))throw Error("Test timeline snapshot mismatch.");
 if(node&&(!view.diagnostics||view.diagnostics.diff?.parent!==node.parent||!Array.isArray(view.diagnostics.diff.changes)||view.diagnostics.diff.changes.length>CHANGE_LIMIT||!Array.isArray(view.diagnostics.trace?.entries)||view.diagnostics.trace.entries.length>TRACE_LIMIT||!Array.isArray(view.diagnostics.trace.boundaries)))throw Error("Invalid test diagnostics.");
 if(!node&&view.diagnostics)throw Error("Unexpected opening diagnostics.");
 return {...view,history};
}
/** One persistent, single-flight worker owns the engine and timeline. On
 * transport failure or abort, reject the outstanding request and terminate. */
export async function openTestSession(factory:()=>TestWorkerPort,recipe:TestRecipe,signal:AbortSignal,timeoutMs=TEST_OPEN_TIMEOUT_MS,recovery?:{history?:TestHistory;expectedFingerprint?:string;checkpoint?:ReplayTestCheckpoint}):Promise<TestRuntimeHandle>{
 if(signal.aborted)throw Error("Test session cancelled.");
 const validation=validateBrowserTestRecipe(recipe);
 const normalized=validation instanceof Promise?await validation:validation;
 if(signal.aborted)throw Error("Test session cancelled.");
 const worker=factory();
 let closed=false,seq=0,pending:{id:string;resolve:(response:Response)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}|null=null;
 const finish=(error:Error)=>{const job=pending;pending=null;if(job){clearTimeout(job.timer);job.reject(error);}};
 const close=(error=new Error("Test session cancelled."))=>{
  if(closed)return;closed=true;finish(error);signal.removeEventListener("abort",abort);worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;try{worker.terminate();}catch{/* terminal worker */}
 };
 const abort=()=>close();
 worker.onmessage=({data})=>{
  const job=pending;if(closed||!job||data?.requestId!==job.id)return;
  if(data.type==="error"){
   const rejection=data.rejection;
   finish(rejection?new TestCommandRejected(rejection):new Error(typeof data.message==="string"?data.message:"Test operation failed."));
   return;
  }
  if(data.type!=="opened"&&data.type!=="updated"&&data.type!=="analysis"){close(new Error("Invalid test worker response."));return;}
  pending=null;clearTimeout(job.timer);job.resolve(data);
 };
 worker.onerror=event=>{event.preventDefault();close(new Error(event.message||"Test worker failed."));};
 worker.onmessageerror=()=>close(new Error("Test worker response could not be decoded."));
 signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();
 const request=(payload:SessionRequest)=>new Promise<Response>((resolve,reject)=>{
  if(closed){reject(Error("Test worker is closed. Restore the session."));return;}
  if(pending){reject(Error("A test operation is already in progress."));return;}
  const id=normalized.sessionId+":"+ ++seq;
  const timer=setTimeout(()=>close(new Error("Test worker did not respond. Restore the session.")),timeoutMs);
  pending={id,resolve,reject,timer};
  try{worker.postMessage({...payload,requestId:id});}catch(cause){close(cause instanceof Error?cause:Error("Test worker request failed."));}
 });
 try{
  const response=await request({type:"open",recipe:normalized,...recovery});
  if(response.type!=="opened")throw Error("Invalid test opening returned by worker.");
  const opening=response.opening,validation=validateBrowserTestRecipe(opening.recipe);
  const returned=validation instanceof Promise?await validation:validation;
  if(closed)throw Error("Test session cancelled.");
  const source=recovery?.checkpoint;
  const seatIds=normalized.replay?source?.match.players.map(player=>player.id):["test-a","test-b"];
  const draftFocus=normalized.drafts?.cards.find(draft=>draft.card.id===normalized.drafts?.focus)?.card;
  const expectedPhase=source?.match.phase??normalized.scenario?.phase??(draftFocus
    ? !normalized.drafts?.activeHero&&["Flip","Flip Hero"].includes(draftFocus.type)?"damage":draftFocus.type==="Character"&&draftFocus.fusionFace!=="b"?"selection":"power"
    : "draw");
  if(JSON.stringify(returned)!==JSON.stringify(normalized)||!seatIds||opening.match?.phase!==expectedPhase
   ||opening.match.players.length!==2||seatIds.some((id,i)=>opening.match.players[i]?.id!==id)
   ||(!normalized.replay&&opening.match.placements.length!==12)||!Number.isSafeInteger(opening.clock)||!Number.isSafeInteger(opening.commandCount)
   ||(!normalized.scenario&&opening.commandCount!==(normalized.drafts||normalized.replay?0:16))||opening.commandCount<0||opening.commandCount>16
   ||!/^[a-f0-9]{16}$/.test(opening.fingerprint)||(source&&opening.fingerprint!==source.fingerprint))throw Error("Invalid test opening returned by worker.");
  const view=validateView(response.view,seatIds);
  if(view.revision!==0||(!view.history.cursor&&view.frame.fingerprint!==opening.fingerprint))throw Error("Invalid initial test timeline.");
  if(recovery?.expectedFingerprint&&opening.fingerprint!==recovery.expectedFingerprint)throw Error("Saved test opening fingerprint mismatch.");
  if(recovery?.history&&JSON.stringify(view.history)!==JSON.stringify(validateTestHistory(recovery.history)))throw Error("Saved test timeline mismatch.");
  return {opening,view,close:()=>close(),isClosed:()=>closed,analyze:async(query,revision)=>{
   const response=await request({type:"analyze",query,expectedRevision:revision});
   if(response.type!=="analysis"||response.result.kind!==query.kind){
    const error=Error("Invalid test analysis response.");
    close(error);throw error;
   }
   return response.result;
  },operate:async(intent,revision)=>{
   const response=await request({type:"operate",intent,expectedRevision:revision});
   try{
    if(response.type!=="updated")throw Error("Invalid test operation response.");
    const next=validateView(response.view,seatIds);
    if(next.revision!==revision+1||next.frame.match.id!==opening.match.id||(!next.history.cursor&&next.frame.fingerprint!==opening.fingerprint))throw Error("Unexpected test revision.");
    return next;
   }catch(cause){close(cause instanceof Error?cause:Error("Invalid test response."));throw cause;}
  }};
 }catch(cause){close();throw cause;}
}

export type SimulationProgress={run:number;commands:number;result?:SimulationRun};

/** This worker is deliberately separate from the interactive timeline.
 * Aborting a long planning call can terminate it immediately. */
export async function simulateTestGames(
 factory:()=>TestWorkerPort,recipe:TestRecipe,options:SimulationOptions,signal:AbortSignal,
 report:(progress:SimulationProgress)=>void,checkpoint?:ReplayTestCheckpoint,
):Promise<void>{
 const selected=validateSimulationOptions(options);
 if(signal.aborted)throw Error("Simulation cancelled.");
 const worker=factory(),requestId=recipe.sessionId+":simulation";
 return new Promise((resolve,reject)=>{
  let done=false,timer:ReturnType<typeof setTimeout>;
  const finish=(error?:Error)=>{
   if(done)return;
   done=true;clearTimeout(timer);signal.removeEventListener("abort",abort);
   worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
   try{worker.terminate();}catch{/* terminal worker */}
   if(error)reject(error);else resolve();
  };
  const abort=()=>finish(Error("Simulation cancelled."));
  const watchdog=()=>{clearTimeout(timer);timer=setTimeout(()=>finish(Error("Simulation stopped responding.")),TEST_OPEN_TIMEOUT_MS);};
  worker.onmessage=({data})=>{
   if(done||data?.requestId!==requestId)return;
   if(data.type==="progress"&&Number.isInteger(data.run)&&data.run>=1&&data.run<=selected.runs
    &&Number.isInteger(data.commands)&&data.commands>=0&&data.commands<=selected.maxCommands){
    watchdog();
    try{report({run:data.run,commands:data.commands,result:data.result});}catch(error){finish(error instanceof Error?error:Error("Simulation report failed."));}
   }else if(data.type==="simulated")finish();
   else if(data.type==="error")finish(Error(data.message));
   else finish(Error("Invalid simulation response."));
  };
  worker.onerror=event=>{event.preventDefault();finish(Error(event.message||"Simulation worker failed."));};
  worker.onmessageerror=()=>finish(Error("Simulation response could not be decoded."));
  signal.addEventListener("abort",abort,{once:true});
  if(signal.aborted){abort();return;}
  watchdog();
  try{worker.postMessage({type:"simulate",requestId,recipe,options:selected,checkpoint});}
  catch(error){finish(error instanceof Error?error:Error("Simulation could not start."));}
 });
}
