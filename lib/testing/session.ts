// Full synchronous API for server-side tooling, tests and explicitly loaded authoring flows.
import * as core from "./session-core";
import {validateTestDrafts} from "./draft-input";
import type {ScenarioConfig} from "./scenario";
import type {ReplayTestReference} from "./replay-checkpoint";
import type {TestDraftPreset,TestSessionRecord} from "./session-core";

export * from "./session-core";
type SessionStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
export function createTestRecipe(sessionId:string,seed:string,scenario?:ScenarioConfig,source?:{drafts:TestDraftPreset}|{replay:ReplayTestReference}){
 return core.createTestRecipe(sessionId,seed,scenario,source,validateTestDrafts);
}
export function validateTestRecipe(value:unknown){return core.validateTestRecipe(value,validateTestDrafts);}
export function validateTestRecord(value:unknown){return core.validateTestRecord(value,validateTestDrafts);}
export function readTestSession(storage:SessionStorage,accountId:string){return core.readTestSession(storage,accountId,validateTestDrafts);}
export function writeTestSession(storage:SessionStorage,accountId:string,record:TestSessionRecord){return core.writeTestSession(storage,accountId,record,validateTestDrafts);}
