import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const gameplay=readFileSync(new URL("../components/gameplay/GameplayClient.tsx",import.meta.url),"utf8");
const coordinator=readFileSync(new URL("../components/gameplay/MatchStateCoordinator.tsx",import.meta.url),"utf8");

test("opening coin flip, placement, return and ordinary gameplay share one battlefield",()=>{
  assert.equal((gameplay.match(/<GameScreen\b/g)??[]).length,1);
  assert.match(gameplay,/<GameScreen[\s\S]*placementMode=\{placementActive\?corePlacementMode:undefined\}/);
  assert.match(gameplay,/<BakuCoreLayer[\s\S]*placement=\{corePlacement\}/);
  const controls=readFileSync(new URL("../components/gameplay/MatchControls.tsx",import.meta.url),"utf8");
  const testing=readFileSync(new URL("../components/testing/TestMatchHud.tsx",import.meta.url),"utf8");
  for(const client of [gameplay,testing]){
    assert.match(client,/<MatchControls/);
    assert.doesNotMatch(client,/<(CardHandLayer|MatchHudLayer|CardPreviewLayer|CardDragInteractionLayer)\b/);
  }
  assert.match(controls,/<TurnProgressTracker/);
  assert.match(controls,/<MatchHudLayer/);
  assert.match(gameplay,/<MatchCommunicationLayer\s*\/>/);
  assert.doesNotMatch(gameplay,/CorePlacementLayer|CoreReturnPlacementLayer/);
  assert.doesNotMatch(coordinator,/CoreReturnPlacementLayer/);
});
