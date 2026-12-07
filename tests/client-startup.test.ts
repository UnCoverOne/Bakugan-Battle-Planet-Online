import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const gameplay=readFileSync(new URL("../components/game-screen-v2/GameplayClient.tsx",import.meta.url),"utf8");
const coordinator=readFileSync(new URL("../components/game-screen-v2/MatchStateCoordinator.tsx",import.meta.url),"utf8");

test("opening coin flip, placement, return and ordinary gameplay share one battlefield",()=>{
  assert.equal((gameplay.match(/<GameScreen\b/g)??[]).length,1);
  assert.match(gameplay,/<GameScreen[\s\S]*placementMode=\{placementActive\?corePlacementMode:undefined\}/);
  assert.match(gameplay,/<BakuCoreLayer[\s\S]*placement=\{corePlacement\}/);
  assert.match(gameplay,/<TurnProgressTracker/);
  assert.match(gameplay,/<MatchHudLayer/);
  assert.match(gameplay,/<MatchCommunicationLayer\s*\/>/);
  assert.doesNotMatch(gameplay,/CorePlacementLayer|CoreReturnPlacementLayer/);
  assert.doesNotMatch(coordinator,/CoreReturnPlacementLayer/);
});
