import {createTestOpening} from "./opening";
import type {TestWorkerRequest,TestWorkerResponse} from "./protocol";
type Scope={onmessage:((event:MessageEvent<TestWorkerRequest>)=>void)|null;postMessage:(message:TestWorkerResponse)=>void};
const scope=self as unknown as Scope;
scope.onmessage=({data})=>{
  if(data?.type!=="open"||typeof data.requestId!=="string"||!data.requestId||data.requestId.length>100)return;
  try{scope.postMessage({type:"opened",requestId:data.requestId,opening:createTestOpening(data.recipe)});}
  catch(cause){scope.postMessage({type:"error",requestId:data.requestId,message:cause instanceof Error?cause.message:"Test session could not be created."});}
};
export {};
