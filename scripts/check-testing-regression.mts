import { readFileSync, statSync } from "node:fs";
import { verifyTestRegression } from "../lib/testing/regression";

function readJson(path: string) {
  if (statSync(path).size > 4_000_000) throw Error("The regression input exceeds the file size limit.");
  return JSON.parse(readFileSync(path, "utf8"));
}

try {
  const [file, checkpoint] = process.argv.slice(2);
  if (!file) throw Error("Supply a gameplay regression JSON file and, when needed, an authorized replay checkpoint file.");
  const result = verifyTestRegression(readJson(file), checkpoint ? readJson(checkpoint) : undefined);
  for (const { assertion, actual, passed } of result.assertions) {
    console.log(`${passed ? "PASS" : "FAIL"} Step ${assertion.node} · ${assertion.field} · ${assertion.operator} ${assertion.expected} · actual ${actual}`);
  }
  console.log("Verified timeline fingerprint " + result.fingerprint);
  if (result.assertions.some(assertion => !assertion.passed)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
