import {applyCardOverrides} from "../data-runtime";
import {validateSimulationOptions} from "./simulation-model";
import {validateTestRecipeCore} from "./session-validation";
import type {TestRecipe} from "./session";
import {TestCommandRejected} from "./diagnostics";
import {TestTimeline} from "./timeline-core";
import type {TestWorkerRequest,TestWorkerResponse} from "./protocol";
type Scope={onmessage:((event:MessageEvent<TestWorkerRequest>)=>void)|null;postMessage:(message:TestWorkerResponse)=>void};
const scope=self as unknown as Scope;
// The full authored-card validator and generated rule schema load only for draft sessions.
async function workerRecipe(value:unknown):Promise<TestRecipe>{
 const input=value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
 if(input?.drafts!==undefined||input?.catalogueDrafts!==undefined){
  const {validateTestDrafts}=await import("./draft-input");
  return validateTestRecipeCore(value,validateTestDrafts);
 }
 return validateTestRecipeCore(value,()=>{throw Error("Draft validation required.");});
}

let timeline:TestTimeline|undefined;
let processing=false;
scope.onmessage=async({data})=>{
 if(!data||typeof data.requestId!=="string"||!data.requestId||data.requestId.length>100)return;
 if(processing){
  scope.postMessage({type:"error",requestId:data.requestId,message:"The test worker is busy."});
  return;
 }
 processing=true;
 try{
  if(data.type==="open"){
   if(timeline)throw Error("Test worker already owns a session.");
   const recipe=await workerRecipe(data.recipe);
   applyCardOverrides([],recipe.publications??[]);
   const runtime=recipe.drafts||recipe.catalogueDrafts?.length?(await import("./draft-input")).testRecipeRuntime(recipe):undefined;
   const interventionExecutor=data.history?.nodes?.some(node=>node?.command?.type==="TEST_INTERVENTION")
    ? (await import("./intervention")).applyTestIntervention : undefined;
   const next=new TestTimeline(recipe,data.history,data.expectedFingerprint,data.checkpoint,runtime,interventionExecutor);
   timeline=next;scope.postMessage({type:"opened",requestId:data.requestId,opening:next.opening,view:next.view()});
  }else if(data.type==="operate"){
   if(!timeline)throw Error("Open a test session first.");
   if(data.intent.type==="intervene"){
    const {applyTestIntervention}=await import("./intervention");
    timeline.setInterventionExecutor(applyTestIntervention);
   }
   scope.postMessage({type:"updated",requestId:data.requestId,view:timeline.apply(data.intent,data.expectedRevision)});
  }else if(data.type==="analyze"){
   if(!timeline)throw Error("Open a test session first.");
   timeline.assertRevision(data.expectedRevision);
   if(data.query.kind==="ai"){
    const {testAiDecision}=await import("./ai");
    scope.postMessage({type:"analysis",requestId:data.requestId,result:{kind:"ai",inspection:timeline.inspectAi(data.query.actor,testAiDecision)}});
   }else if(data.query.kind==="ai-next"){
    const {nextControlledTestDecision}=await import("./ai");
    scope.postMessage({type:"analysis",requestId:data.requestId,result:{kind:"ai-next",decision:timeline.planAi(data.query.seats,nextControlledTestDecision)}});
   }else if(data.query.kind==="assertions"){
    scope.postMessage({type:"analysis",requestId:data.requestId,result:{kind:"assertions",results:timeline.checkAssertions(data.query.assertions)}});
   }else throw Error("Unknown test analysis.");
  }else if(data.type==="simulate"){
   if(timeline)throw Error("Simulation requires a separate worker.");
   const recipe=await workerRecipe(data.recipe),options=validateSimulationOptions(data.options);
   applyCardOverrides([],recipe.publications??[]);
   const runtime=recipe.drafts||recipe.catalogueDrafts?.length?(await import("./draft-input")).testRecipeRuntime(recipe):undefined;
   const {runSimulation}=await import("./simulation-core");
   for(let run=1;run<=options.runs;run++){
    const seed=options.seed+":"+run;
    scope.postMessage({type:"progress",requestId:data.requestId,run,commands:0});
    const result=runSimulation(recipe,seed,options.maxCommands,data.checkpoint,commands=>{
     scope.postMessage({type:"progress",requestId:data.requestId,run,commands});
    },runtime);
    scope.postMessage({type:"progress",requestId:data.requestId,run,commands:result.commands,result});
   }
   scope.postMessage({type:"simulated",requestId:data.requestId});
  }else throw Error("Unknown test worker request.");
 }catch(cause){scope.postMessage({type:"error",requestId:data.requestId,message:cause instanceof Error?cause.message:"Test operation failed.",...(cause instanceof TestCommandRejected?{rejection:cause.diagnostic}:{})});}
 finally{processing=false;}
};
export {};
