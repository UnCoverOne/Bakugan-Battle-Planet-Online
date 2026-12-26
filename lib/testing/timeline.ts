import {testDraftRuntime} from "./draft-input";
import {applyTestIntervention} from "./intervention";
import {validateTestRecipe,type TestRecipe} from "./session";
import {TestTimeline as CoreTestTimeline} from "./timeline-core";
import type {TestHistory} from "./history";
import type {ReplayTestCheckpoint} from "./replay-checkpoint";

export type {TestFrame,TestRuntimeView,TestIntent} from "./timeline-core";
/** Retain the fully validated synchronous API for non-worker callers. */
export class TestTimeline extends CoreTestTimeline{
 constructor(recipe:TestRecipe,recovery?:TestHistory,expectedFingerprint?:string,checkpoint?:ReplayTestCheckpoint){
  const validated=validateTestRecipe(recipe);
  super(validated,recovery,expectedFingerprint,checkpoint,testDraftRuntime(validated.sessionId,validated.drafts?.cards),applyTestIntervention);
 }
}
