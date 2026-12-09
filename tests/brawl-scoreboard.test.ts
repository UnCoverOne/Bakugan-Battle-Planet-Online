import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {gameSymbolForToken} from "../lib/reference";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("scoreboard uses source-based inspection and responsive side positioning without old hover presentation",()=>{
  const view=read("components/game-screen-v2/BrawlScoreboard.tsx"),css=read("components/game-screen-v2/BrawlScoreboard.module.css"),layer=read("components/game-screen-v2/BrawlExperienceLayer.tsx");
  assert.ok(view.indexOf('owner="opponent"')<view.indexOf('owner="player"'));
  for(const token of ["CardToken","GameEffectText","BAKUCORE_SYMBOLS","brawlStanding","data-zone-kind=\"brawl-source\"","data-core-cell","brawl-breakdown","rollPresentationPending"])assert.ok(view.includes(token),token);
  assert.match(css,/\.dock\{position:fixed/);
  assert.match(css,/max-width:760px/);
  assert.ok(layer.includes("<BrawlScoreboard"));
  assert.doesNotMatch(layer,/calculateBrawlHudPosition|BrawlPreviewEnhancements|brawlDocked/);
  assert.doesNotMatch(read("app/gameplay-presentation.css"),/HOVER FOR EFFECTS|HOLD FOR DETAILS|Active Brawl statistics/);
  assert.ok(read("components/game-screen-v2/cardPreviewController.ts").includes('publicBrawlCards(match).find'));
});
test("new scoreboard and integrations parse",()=>{
  for(const path of ["components/cards/GameEffectText.tsx","components/game-screen-v2/BrawlScoreboard.tsx","components/game-screen-v2/BrawlExperienceLayer.tsx","components/game-screen-v2/brawlState.ts","components/game-screen-v2/cardPreviewController.ts","lib/rules/modifiers.ts","lib/game.ts"]){
    const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}});
    assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);
  }
});

test("printed aliases resolve to shared game and Core symbols",()=>{
  assert.equal(gameSymbolForToken("[D]")?.asset,gameSymbolForToken("[Damage Rating]")?.asset);
  assert.equal(gameSymbolForToken("[Damage]")?.asset,gameSymbolForToken("[D]")?.asset);
  assert.equal(gameSymbolForToken("[V]")?.asset,gameSymbolForToken("[Victor]")?.asset);
  assert.equal(gameSymbolForToken("[Draw]")?.asset,gameSymbolForToken("[DrawCard]")?.asset);
  assert.equal(gameSymbolForToken("[SD]")?.asset,"/assets/core-backs/shield.png");
  assert.equal(gameSymbolForToken("[unknown]"),undefined);
});
