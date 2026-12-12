// Sole persistent test library storage boundary; never used by live or Training.
import {readScenarioLibrary,saveScenario,deleteScenario,type SavedScenario} from "./scenario-library";
export function loadSavedScenarios(account:string){return readScenarioLibrary(window.localStorage,account);}
export function persistSavedScenario(account:string,record:SavedScenario,expectedRevision?:number){return saveScenario(window.localStorage,account,record,expectedRevision);}
export function removeSavedScenario(account:string,id:string){return deleteScenario(window.localStorage,account,id);}
