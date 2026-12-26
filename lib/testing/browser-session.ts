// Strict recipe validation without eagerly loading card authoring.
import * as core from "./session-core";
import type {DraftValidator,TestDraftPreset,TestSessionRecord} from "./session-core";
import type {ScenarioConfig} from "./scenario";
import type {ReplayTestReference} from "./replay-checkpoint";

type SessionStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
let validator:DraftValidator|undefined;
export async function loadDraftValidation(){
 const module=await import("./draft-input");validator=module.validateTestDrafts;return module;
}
export {removeTestSession,testRecipeTitle} from "./session-core";
export function createTestRecipe(sessionId:string,seed:string,scenario?:ScenarioConfig,source?:{drafts:TestDraftPreset}|{replay:ReplayTestReference}){
 return core.createTestRecipe(sessionId,seed,scenario,source,validator);
}
export async function validateBrowserTestRecipe(value:unknown){
 if(value&&typeof value==="object"&&!Array.isArray(value)&&"drafts" in value&&value.drafts!==undefined&&!validator)await loadDraftValidation();
 return core.validateTestRecipe(value,validator);
}
export async function readTestSession(storage:SessionStorage,accountId:string){
 if(validator)return core.readTestSession(storage,accountId,validator);
 let needsDrafts=false;
 const recovery=core.readTestSession(storage,accountId,()=>{needsDrafts=true;throw Error("Draft validation required.");});
 if(!needsDrafts)return recovery;
 try{await loadDraftValidation();}
 catch{return {kind:"invalid" as const,message:"Draft validation could not load. Retry to recover this test."};}
 return core.readTestSession(storage,accountId,validator);
}
export function writeTestSession(storage:SessionStorage,accountId:string,record:TestSessionRecord){
 return core.writeTestSession(storage,accountId,record,validator);
}
