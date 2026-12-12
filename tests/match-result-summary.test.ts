import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("terminal result access is independent of active membership", () => {
  const page = readFileSync("app/(workspace)/play/result/page.tsx","utf8");
  const server = readFileSync("lib/lobby-result-server.ts","utf8");
  assert.match(page,/ManagedSeriesResult/);
  assert.match(server,/lobby_terminal_results/);
  assert.doesNotMatch(server,/left_at IS NULL|current_series_id/);
});
