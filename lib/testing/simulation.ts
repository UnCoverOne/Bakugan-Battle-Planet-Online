import {testDraftRuntime} from "./draft-input";
import {runSimulation as runCoreSimulation} from "./simulation-core";
import type {TestRecipe} from "./session";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import type {SimulationRun} from "./simulation-model";

/** Synchronous facade for existing tests and server-side consumers. */
export function runSimulation(recipe:TestRecipe,seed:string,limit:number,checkpoint?:ReplayTestCheckpoint,
 onProgress?: (commands:number)=>void):SimulationRun{
 return runCoreSimulation(recipe,seed,limit,checkpoint,onProgress,testDraftRuntime(recipe.sessionId,recipe.drafts?.cards));
}
