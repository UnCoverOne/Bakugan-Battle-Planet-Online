import {createTestRecipe,validateTestRecipe,type TestRecipe} from "./session-core";
import {SCENARIO_MAX_BYTES,SCENARIO_MAX_SAVED,validateScenarioConfig} from "./scenario";
export const SCENARIO_LIBRARY_PREFIX="bbp-testing-library-v1:";
export type SavedScenario={id:string;recipe:TestRecipe;updatedAt:number};
type Store=Pick<Storage,"getItem"|"setItem">;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function scenarioLibraryKey(account:string){if(!account||account.length>200)throw Error("Administrator account required.");return SCENARIO_LIBRARY_PREFIX+encodeURIComponent(account);}
export function readScenarioLibrary(storage:Store,account:string):SavedScenario[]{
 const raw=storage.getItem(scenarioLibraryKey(account));if(raw===null)return [];
 if(raw.length>SCENARIO_MAX_BYTES*SCENARIO_MAX_SAVED)throw Error("Scenario library exceeds its size limit.");
 const parsed:unknown=JSON.parse(raw);
 if(!Array.isArray(parsed)||parsed.length>SCENARIO_MAX_SAVED)throw Error("Invalid scenario library.");
 const records=parsed.map((r:unknown):SavedScenario=>{
  if(!r||typeof r!=="object")throw Error("Invalid saved scenario.");
  const v=r as Partial<SavedScenario>;
  if(typeof v.id!=="string"||!uuid.test(v.id)||!Number.isSafeInteger(v.updatedAt)||v.updatedAt!<0)throw Error("Invalid saved scenario identity.");
  const recipe=validateTestRecipe(v.recipe);if(!recipe.scenario)throw Error("Saved scenario has no configuration.");
  return {id:v.id,recipe,updatedAt:v.updatedAt!};
 });
 if(new Set(records.map(r=>r.id)).size!==records.length)throw Error("Duplicate saved scenario ID.");
 return records.sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
}
export function saveScenario(storage:Store,account:string,record:SavedScenario,expectedRevision?:number){
 const recipe=validateTestRecipe(record.recipe);
 if(!recipe.scenario||!uuid.test(record.id)||!Number.isSafeInteger(record.updatedAt)||record.updatedAt<0)throw Error("Invalid saved scenario.");
 const existing=readScenarioLibrary(storage,account),current=existing.find(r=>r.id===record.id);
 if(expectedRevision!==undefined&&current?.updatedAt!==expectedRevision)throw Error("Saved scenario changed or was deleted in another tab. Save a copy instead.");
 const records=existing.filter(r=>r.id!==record.id);
 if(records.length>=SCENARIO_MAX_SAVED)throw Error("Scenario library is full. Delete an unused scenario first.");
 records.unshift({id:record.id,recipe,updatedAt:record.updatedAt});
 storage.setItem(scenarioLibraryKey(account),JSON.stringify(records));return records;
}
export function deleteScenario(storage:Store,account:string,id:string){
 const records=readScenarioLibrary(storage,account).filter(r=>r.id!==id);storage.setItem(scenarioLibraryKey(account),JSON.stringify(records));return records;
}
export function exportScenario(record:SavedScenario){
 return JSON.stringify({schema:1,recipe:validateTestRecipe(record.recipe)},null,2);
}
export function importScenario(raw:string,id:string,now:number):SavedScenario{
 if(raw.length>SCENARIO_MAX_BYTES*2)throw Error("Scenario file is too large.");
 const parsed=JSON.parse(raw);if(parsed?.schema!==1)throw Error("Unsupported scenario file.");
 const source=validateTestRecipe(parsed.recipe);if(!source.scenario)throw Error("File contains no scenario configuration.");
 return {id,recipe:createTestRecipe(id,source.seed,validateScenarioConfig(source.scenario)),updatedAt:now};
}
