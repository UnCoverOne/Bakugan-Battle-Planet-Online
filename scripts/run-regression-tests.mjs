// Add new tests under tests/*.test.ts; they are discovered automatically.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = readdirSync(new URL("../tests/", import.meta.url))
  .filter((name) => name.endsWith(".test.ts"))
  .sort();
if (!files.length) throw new Error("No regression tests found.");
console.log("Regression inventory: " + files.length + " Node files.");
const child = spawnSync(process.execPath, [
  "--import", "tsx", "--test", "--test-concurrency=4",
  ...files.map((name) => "tests/" + name),
], {
  cwd: root,
  env: process.env,
  stdio: "inherit",
});
if (child.error) console.error(child.error);
process.exit(child.status ?? 1);
