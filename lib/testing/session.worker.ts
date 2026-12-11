import {TestCommandRejected} from "./diagnostics";
import {TestTimeline} from "./timeline";
import type {TestWorkerRequest,TestWorkerResponse} from "./protocol";
type Scope={onmessage:((event:MessageEvent<TestWorkerRequest>)=>void)|null;postMessage:(message:TestWorkerResponse)=>void};
const scope=self as unknown as Scope;
let timeline:TestTimeline|undefined;
scope.onmessage=({data})=>{
 if(!data||typeof data.requestId!=="string"||!data.requestId||data.requestId.length>100)return;
 try{
  if(data.type==="open"){
   if(timeline)throw Error("Test worker already owns a session.");
   const next=new TestTimeline(data.recipe,data.history,data.expectedFingerprint,data.checkpoint);
   timeline=next;scope.postMessage({type:"opened",requestId:data.requestId,opening:next.opening,view:next.view()});
  }else if(data.type==="operate"){
   if(!timeline)throw Error("Open a test session first.");
   scope.postMessage({type:"updated",requestId:data.requestId,view:timeline.apply(data.intent,data.expectedRevision)});
  }else throw Error("Unknown test worker request.");
 }catch(cause){scope.postMessage({type:"error",requestId:data.requestId,message:cause instanceof Error?cause.message:"Test operation failed.",...(cause instanceof TestCommandRejected?{rejection:cause.diagnostic}:{})});}
};
export {};
