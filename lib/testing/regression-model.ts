import { validateTestAssertions, type TestAssertion } from "./assertions";
import { validateTestHistory, type TestHistory } from "./history";
import { validateReplayTestCheckpoint, type ReplayTestCheckpoint } from "./replay-checkpoint";
import { validateTestRecipe, type TestRecipe } from "./session";

export type TestRegression = {
  schema: 1;
  recipe: TestRecipe;
  fingerprint: string;
  history: TestHistory;
  assertions: TestAssertion[];
  checkpoint?: ReplayTestCheckpoint;
};

export function validateTestRegression(value: unknown): TestRegression {
  const fixture = value as Partial<TestRegression> | null;
  if (fixture?.schema !== 1 || typeof fixture.fingerprint !== "string" || !/^[a-f0-9]{16}$/.test(fixture.fingerprint)) {
    throw Error("Unsupported gameplay regression fixture.");
  }
  const recipe = validateTestRecipe(fixture.recipe);
  const history = validateTestHistory(fixture.history);
  const assertions = validateTestAssertions(fixture.assertions, history);
  const checkpoint = recipe.replay && fixture.checkpoint ? validateReplayTestCheckpoint(fixture.checkpoint, recipe.replay) : undefined;
  if (checkpoint && checkpoint.fingerprint !== fixture.fingerprint) throw Error("Replay checkpoint fingerprint does not match the test.");
  return { schema: 1, recipe, fingerprint: fixture.fingerprint, history, assertions, ...(checkpoint ? { checkpoint } : {}) };
}

export function regressionTestSource(regression: TestRegression): string {
  const json = JSON.stringify(regression, null, 2);
  const needsCheckpoint=Boolean(regression.recipe.replay&&!regression.checkpoint);
  const importCheckpoint=needsCheckpoint?'import { readFileSync } from "node:fs";'+String.fromCharCode(10):"";
  const readCheckpoint=needsCheckpoint?`  const path = process.env.TEST_REPLAY_CHECKPOINT;
  assert.ok(path, "Set TEST_REPLAY_CHECKPOINT to the authorized replay checkpoint JSON.");
  const checkpoint = JSON.parse(readFileSync(path, "utf8"));
`:"";
  return `import assert from "node:assert/strict";
${importCheckpoint}import test from "node:test";
import { verifyTestRegression } from "../lib/testing/regression";

const fixture = ${json};

test("gameplay regression", () => {
${readCheckpoint}  const result = verifyTestRegression(fixture${needsCheckpoint?", checkpoint":""});
  for (const { assertion, actual, passed } of result.assertions) {
    assert.ok(passed, \`Step \${assertion.node} · \${assertion.field}: expected \${assertion.operator} \${assertion.expected}, received \${actual}\`);
  }
});
`;
}
