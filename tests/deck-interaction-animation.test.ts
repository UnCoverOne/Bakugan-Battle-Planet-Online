import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("the local main deck remains an accessible Draw action only while legal",()=>{
  const client=read("components/game-screen-v2/GameplayClient.tsx"),screen=read("components/game-screen-v2/GameScreen.tsx");
  assert.match(client,/onDrawCard=\{completed\|\|placementLocked\|\|rollPresentationPending\|\|commandPending\|\|dragActive\|\|choiceBlocked \? undefined : drawCard\}/);
  assert.match(screen,/playerCanDrawTurnCard\(match, localPlayerId, logicalClock\?\?drawClock\)/);
  assert.match(screen,/data-draw-available=\{canDrawDeck \? "true" : undefined\}/);
});
test("live and replay share one card movement renderer and no legacy controllers",()=>{
  const live=read("components/game-screen-v2/GameplayRuntime.tsx"),replay=read("components/replay/ReplayBattlefield.tsx");
  assert.match(live,/<GameplayAnimationProvider match=\{match\} playerId=\{playerId\}/);
  assert.match(replay,/<GameplayAnimationProvider/);
  assert.doesNotMatch(live+replay,/DrawAnimationLayer|DiscardFlipAnimationLayer|EnergyArrivalLayer/);
});
