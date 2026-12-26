import {testDraftRuntime} from "./draft-input";
import {validateTestRecipe,type TestRecipe} from "./session";
import {createTestOpening as createCoreOpening} from "./opening-core";
import type {TestOpening} from "./opening-core";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";
import type {GameCard} from "../game";
import type {IsolatedDefinitions} from "../rules/isolated-definitions";

export {TEST_GENESIS_TIME} from "./opening-core";
export type {TestOpening} from "./opening-core";
/** Backward-compatible synchronous API for server, UI and regression callers. */
export function createTestOpening(input:TestRecipe,checkpoint?:ReplayTestCheckpoint,
  runtime?:{cards:ReadonlyMap<string,GameCard>;definitions:IsolatedDefinitions}):TestOpening{
  const recipe=validateTestRecipe(input);
  return createCoreOpening(recipe,checkpoint,runtime??testDraftRuntime(recipe.sessionId,recipe.drafts?.cards));
}
