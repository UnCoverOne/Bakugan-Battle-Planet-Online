import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {gameSymbolForToken} from "../lib/reference";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("scoreboard uses source-based inspection and responsive side positioning without old hover presentation",()=>{
  const view=read("components/gameplay/BrawlScoreboard.tsx"),css=read("components/gameplay/BrawlScoreboard.module.css"),layer=read("components/gameplay/BrawlExperienceLayer.tsx");
  assert.ok(view.indexOf('owner="opponent"')<view.indexOf('owner="player"'));
  for(const token of ["CardToken","GameEffectText","BAKUCORE_SYMBOLS","brawlStanding","data-zone-kind=\"brawl-source\"","data-core-cell","brawl-breakdown","rollPresentationPending"])assert.ok(view.includes(token),token);
  assert.match(css,/\.dock\{position:fixed/);
  assert.match(css,/max-width:760px/);
  assert.ok(layer.includes("<BrawlScoreboard"));
  assert.doesNotMatch(layer,/calculateBrawlHudPosition|BrawlPreviewEnhancements|brawlDocked/);
  assert.doesNotMatch(read("app/gameplay-presentation.css"),/HOVER FOR EFFECTS|HOLD FOR DETAILS|Active Brawl statistics/);
  assert.ok(read("components/gameplay/cardPreviewController.ts").includes('publicBrawlCards(match).find'));
});
test("new scoreboard and integrations parse",()=>{
  for(const path of ["components/cards/GameEffectText.tsx","components/gameplay/BrawlScoreboard.tsx","components/gameplay/BrawlExperienceLayer.tsx","components/gameplay/brawlState.ts","components/gameplay/cardPreviewController.ts","lib/rules/modifiers.ts","lib/game.ts"]){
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

test("collapsed preview uses minimal stats only on narrow or short surfaces and retains manual preference",()=>{
 const view=read("components/gameplay/BrawlScoreboard.tsx"),css=read("components/gameplay/BrawlScoreboard.module.css");
 assert.match(view,/const minimized=targeting\|\|\(collapsedPreference\?\?narrow\)/);
 assert.match(view,/const minimal=minimized&&narrow/);
 assert.match(view,/setCollapsedPreference\(!minimized\)/);
 assert.match(view,/minimal\?<aside className=\{styles.minimalFrame\}/);
 assert.match(view,/aria-label="Brawl Preview"/);
 assert.match(view,/restoreToggleFocus/);
 assert.match(view,/\["power","damage"\] as const/);
 assert.match(view,/aria-expanded=\{false\}/);
 assert.match(css,/\.minimalScoreboard\{[^}]*min-width:112px/);
 assert.doesNotMatch(view,/selectedView\.roll\.note|title=\{roll\.note\}/);
});
