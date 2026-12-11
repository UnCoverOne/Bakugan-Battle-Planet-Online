import type {TestOpening} from "./opening";
import type {TestWorkerRequest,TestWorkerResponse} from "./protocol";
import {validateTestRecipe,type TestRecipe} from "./session";

export type TestWorkerPort={
  onmessage:((event:MessageEvent<TestWorkerResponse>)=>void)|null;
  onerror:((event:ErrorEvent)=>void)|null;
  onmessageerror:((event:MessageEvent)=>void)|null;
  postMessage:(request:TestWorkerRequest)=>void;
  terminate:()=>void;
};
export const TEST_OPEN_TIMEOUT_MS=20000;
/** A single-flight, abortable worker lifecycle. No main-thread engine fallback. */
export function openTestSession(factory:()=>TestWorkerPort,recipe:TestRecipe,signal:AbortSignal,timeoutMs=TEST_OPEN_TIMEOUT_MS):Promise<TestOpening>{
  return new Promise((resolve,reject)=>{
    let worker:TestWorkerPort|undefined,timer:ReturnType<typeof setTimeout>|undefined,finished=false;
    const settle=(error?:Error,opening?:TestOpening)=>{
      if(finished)return;finished=true;
      if(timer!==undefined)clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;try{worker.terminate();}catch{/* terminal worker */}}
      if(error)reject(error);else if(opening)resolve(opening);else reject(new Error("Empty test response."));
    };
    const abort=()=>settle(new Error("Test session cancelled."));
    if(signal.aborted){abort();return;}
    try{
      const normalized=validateTestRecipe(recipe),requestId=normalized.sessionId;
      worker=factory();
      worker.onmessage=({data})=>{
        if(finished||data?.requestId!==requestId)return;
        if(data.type==="error"){settle(new Error(data.message));return;}
        if(data.type!=="opened"){settle(new Error("Invalid test worker response."));return;}
        try{
          const returned=validateTestRecipe(data.opening.recipe);
          if(JSON.stringify(returned)!==JSON.stringify(normalized)||data.opening.match?.phase!==(normalized.scenario?.phase??"draw")
            ||data.opening.match?.players.length!==2||data.opening.match.players[0]?.id!=="test-a"||data.opening.match.players[1]?.id!=="test-b"
            ||data.opening.match.placements.length!==12||!Number.isSafeInteger(data.opening.clock)||!Number.isSafeInteger(data.opening.commandCount)||(!normalized.scenario&&data.opening.commandCount!==16)||data.opening.commandCount<0||data.opening.commandCount>16
            ||!/^[a-f0-9]{16}$/.test(data.opening.fingerprint))throw new Error("Invalid test opening returned by worker.");
          settle(undefined,data.opening);
        }catch(cause){settle(cause instanceof Error?cause:new Error("Invalid test opening."));}
      };
      worker.onerror=event=>{event.preventDefault();settle(new Error(event.message||"Test worker failed."));};
      worker.onmessageerror=()=>settle(new Error("Test worker response could not be decoded."));
      signal.addEventListener("abort",abort,{once:true});
      if(signal.aborted){abort();return;}
      timer=setTimeout(()=>settle(new Error("Test worker did not respond. Retry the session.")),timeoutMs);
      worker.postMessage({type:"open",requestId,recipe:normalized});
    }catch(cause){settle(cause instanceof Error?cause:new Error("Test worker could not start."));}
  });
}
