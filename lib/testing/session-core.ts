import type {GameCard} from "../game";
import {validateTestRecipeCore} from "./session-validation";
import {validateTestAssertions,type TestAssertion} from "./assertions";
import {DRAFT_BYTES,TEST_CATALOGUE_BYTES} from "./draft-limits";
import type {TestDraft} from "./draft-input";
import type {ReplayTestReference} from "./replay-checkpoint";
import {CURRENT_GAME_VERSION_PROFILE,type GameVersionProfile} from "../content/versions";
import {SCENARIO_MAX_BYTES,type ScenarioConfig} from "./scenario";
import {TEST_HISTORY_BYTES,emptyTestHistory,validateTestHistory,type TestHistory} from "./history";

export const TEST_SESSION_SCHEMA=1 as const;
export const TEST_SESSION_PREFIX="bbp-testing-session-v1:";
export type TestDraftPreset={cards:TestDraft[];focus:string;activeHero?:true};
export type TestRecipe={schema:typeof TEST_SESSION_SCHEMA;sessionId:string;seed:string;template:"standard-opening";versions:GameVersionProfile;scenario?:ScenarioConfig;drafts?:TestDraftPreset;replay?:ReplayTestReference;publications?:GameCard[];catalogueDrafts?:TestDraft[]};
export type TestSessionRecord={recipe:TestRecipe;fingerprint:string;entryKey?:string;savedScenarioId?:string;savedRevision?:number;history?:TestHistory;assertions?:TestAssertion[]};
export type TestSessionRecovery={kind:"empty"}|{kind:"ready";record:TestSessionRecord}|{kind:"invalid"|"unavailable";message:string};
type SessionStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const isRecord=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fingerprintPattern=/^[0-9a-f]{16}$/;
export type DraftValidator=(input:unknown,catalogue?:boolean)=>TestDraft[];
const rejectDrafts:DraftValidator=()=>{throw Error("Draft validation required.");};

export function createTestRecipe(sessionId:string,seed:string,scenario?:ScenarioConfig,source?:{drafts:TestDraftPreset}|{replay:ReplayTestReference},validateDrafts:DraftValidator=rejectDrafts):TestRecipe{
  return validateTestRecipe({schema:TEST_SESSION_SCHEMA,sessionId,seed,template:"standard-opening",versions:CURRENT_GAME_VERSION_PROFILE,...(scenario?{scenario}:{}),...source},validateDrafts);
}
export function validateTestRecipe(value:unknown,validateDrafts:DraftValidator=rejectDrafts):TestRecipe{
  return validateTestRecipeCore(value,validateDrafts);
}

export function testRecipeTitle(recipe?: TestRecipe): string {
  if (recipe?.replay) return "Replay checkpoint · v" + recipe.replay.before;
  const draft = recipe?.drafts?.cards.find(entry => entry.card.id === recipe.drafts?.focus);
  return draft ? draft.card.displayName + " · Draft" : recipe?.scenario?.name ?? "Standard match";
}

export function validateTestRecord(value:unknown,validateDrafts:DraftValidator=rejectDrafts):TestSessionRecord{
  if(!isRecord(value)||typeof value.fingerprint!=="string"||!fingerprintPattern.test(value.fingerprint))throw new Error("Invalid saved test session.");
  const source=value.entryKey,saved=value.savedScenarioId,revision=value.savedRevision;
  if(source!==undefined&&(typeof source!=="string"||source.length>200||!/^[a-zA-Z0-9:-]+$/.test(source)))throw Error("Invalid test session entry.");
  if(saved!==undefined&&(typeof saved!=="string"||!uuid.test(saved)||typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0))throw Error("Invalid saved scenario reference.");
  const history=value.history===undefined?undefined:validateTestHistory(value.history);
  const assertions=value.assertions===undefined?undefined:validateTestAssertions(value.assertions,history??emptyTestHistory());
  return {recipe:validateTestRecipe(value.recipe,validateDrafts),fingerprint:value.fingerprint,...(history?{history}:{}),...(assertions?{assertions}:{}),...(typeof source==="string"?{entryKey:source}:{}),...(typeof saved==="string"&&typeof revision==="number"?{savedScenarioId:saved,savedRevision:revision}:{})};
}
export function testSessionKey(accountId:string){
  if(typeof accountId!=="string"||!accountId.trim()||accountId.length>200)throw new Error("An administrator account is required.");
  return TEST_SESSION_PREFIX+encodeURIComponent(accountId);
}
export function readTestSession(storage:SessionStorage,accountId:string,validateDrafts:DraftValidator=rejectDrafts):TestSessionRecovery{
  let raw:string|null;
  try{raw=storage.getItem(testSessionKey(accountId));}
  catch{return {kind:"unavailable",message:"Session storage is unavailable. Tests can run without recovery."};}
  if(raw===null)return {kind:"empty"};
  try{
    if(raw.length>SCENARIO_MAX_BYTES+DRAFT_BYTES+TEST_CATALOGUE_BYTES+TEST_HISTORY_BYTES+2_000_000+16384)throw new Error("Saved test session exceeds the size limit.");
    return {kind:"ready",record:validateTestRecord(JSON.parse(raw),validateDrafts)};
  }catch(cause){return {kind:"invalid",message:cause instanceof Error?cause.message:"Invalid saved test session."};}
}
export function writeTestSession(storage:SessionStorage,accountId:string,record:TestSessionRecord,validateDrafts:DraftValidator=rejectDrafts):boolean{
  try{storage.setItem(testSessionKey(accountId),JSON.stringify(validateTestRecord(record,validateDrafts)));return true;}
  catch{return false;}
}
export function removeTestSession(storage:SessionStorage,accountId:string):boolean{
  try{storage.removeItem(testSessionKey(accountId));return true;}catch{return false;}
}
