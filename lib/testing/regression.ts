import type { ReplayTestCheckpoint } from "./replay-checkpoint";
import { validateTestRegression } from "./regression-model";
import { TestTimeline } from "./timeline";

export function verifyTestRegression(value: unknown, authorizedCheckpoint?: ReplayTestCheckpoint) {
  const fixture = validateTestRegression(value);
  const checkpoint = fixture.checkpoint ?? authorizedCheckpoint;
  if (fixture.recipe.replay && !checkpoint) throw Error("This replay fixture requires its authorized checkpoint.");
  const timeline = new TestTimeline(fixture.recipe, fixture.history, fixture.fingerprint, checkpoint);
  return { fingerprint: timeline.view().frame.fingerprint, assertions: timeline.checkAssertions(fixture.assertions) };
}
