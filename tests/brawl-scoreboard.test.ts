import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {gameSymbolForToken} from "../lib/reference";
import {minimalBrawlAnchor} from "../components/gameplay/brawlPreviewLayout";
import {BRAWL_STAT_TWEEN_MS,BRAWL_STAT_MAX_TINT,canTweenStat,sampleStatTween} from "../components/gameplay/brawlStatTween";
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
  for(const path of ["components/cards/GameEffectText.tsx","components/gameplay/BrawlScoreboard.tsx","components/gameplay/TweenedStatValue.tsx","components/gameplay/brawlStatTween.ts","components/gameplay/BrawlExperienceLayer.tsx","components/gameplay/brawlState.ts","components/gameplay/cardPreviewController.ts","lib/rules/modifiers.ts","lib/game.ts"]){
    const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}});
    assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);
  }
});

test("printed aliases resolve to shared game and Core symbols",()=>{
  assert.equal(gameSymbolForToken("[D]")?.asset,gameSymbolForToken("[Damage Rating]")?.asset);
  assert.equal(gameSymbolForToken("[Damage]")?.asset,gameSymbolForToken("[D]")?.asset);
  assert.equal(gameSymbolForToken("[V]")?.asset,gameSymbolForToken("[Victor]")?.asset);
  assert.equal(gameSymbolForToken("[Draw]")?.asset,gameSymbolForToken("[DrawCard]")?.asset);
  assert.equal(gameSymbolForToken("[SD]")?.asset,"/assets/bakucores/backs/full/shield.png");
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

test("minimal preview is exactly centred between the actual territory boundaries regardless of available height",()=>{
  for(const [upper,lower,right,height] of [[100,260,350,82],[100,140,350,82],[160,140,350,82],[200,200,600,120],[78.5,158.25,297.5,90]]){
    const anchor=minimalBrawlAnchor([{bottom:upper-7},{bottom:upper},{bottom:upper-2}],{top:lower,right});
    assert.equal(anchor.centerY,(upper+lower)/2);
    assert.equal(anchor.right,right);
    const top=anchor.centerY-height/2,bottom=anchor.centerY+height/2;
    assert.ok(Math.abs((upper-top)-(bottom-lower))<1e-8,"clearance or overlap must be equal on both sides");
  }
});
test("only Minimal follows actual card zones using a stable independent anchor",()=>{
  const view=read("components/gameplay/BrawlScoreboard.tsx"),css=read("components/gameplay/BrawlScoreboard.module.css"),motion=read("app/gameplay-presentation.css"),testing=read("components/testing/TestingWorkspace.module.css");
  assert.match(view,/if\(!active\|\|!minimal\|\|!dock\)return/);
  assert.match(view,/\[data-zone-owner="opponent"\]\[data-zone-kind="character-card"\]/);
  assert.match(view,/\[data-zone-owner="player"\]\[data-zone-kind="hero"\]/);
  assert.doesNotMatch(view,/minimal-brawl-offset|data-zone-group="character-cards"/);
  assert.match(view,/minimalBrawlAnchor\(cards,h\)/);
  assert.match(view,/requestAnimationFrame\(tick\)/);
  assert.match(view,/cancelAnimationFrame\(frame\)/);
  assert.match(css,/\.dock\[data-minimal=true\]\{inset:0;max-width:none;display:block\}/);
  assert.match(css,/\.minimalFrame\{position:absolute;top:var\(--minimal-brawl-anchor-y[^}]+transform:translate\(-100%,-50%\)/);
  assert.match(motion,/\[data-brawl-scoreboard\]:not\(\[data-minimal=true\]\)/);
  assert.match(motion,/\[data-brawl-scoreboard\]\[data-compact=true\]:not\(\[data-minimal=true\]\)/);
  assert.match(motion,/\[data-brawl-scoreboard\]\[data-minimal=true\] > aside:last-child \{\s*animation:var\(--battle-reveal\)/);
  assert.match(testing,/\[data-brawl-scoreboard=true\]\[data-minimal=true\]\{inset:0;max-width:none\}/);
});

test("Brawl stat tween is one second, monotonic, eased and settles exactly",()=>{
  assert.equal(BRAWL_STAT_TWEEN_MS,1000);
  for(const [from,to] of [[500,900],[900,500],[5,8],[8,5],[0,10000]]){
    let last=from;
    for(let i=0;i<=100;i++){
      const frame=sampleStatTween({value:from,tint:0},to,i/100);
      assert.ok(Number.isInteger(frame.value));
      assert.ok(to>from?frame.value!>=last&&frame.value!<=to:frame.value!<=last&&frame.value!>=to);
      assert.ok(Math.abs(frame.tint)<=BRAWL_STAT_MAX_TINT+1e-10);
      assert.ok(to>from?frame.tint>=0:frame.tint<=0);
      last=frame.value!;
    }
    assert.deepEqual(sampleStatTween({value:from,tint:0},to,1),{value:to,tint:0});
  }
  assert.equal(sampleStatTween({value:500,tint:0},900,.5).value,850);
});
test("Brawl stat retargeting starts from the visible number and tint",()=>{
  const midway=sampleStatTween({value:500,tint:0},1000,.25);
  assert.deepEqual(sampleStatTween(midway,300,0),midway);
  assert.deepEqual(sampleStatTween(midway,300,1),{value:300,tint:0});
  assert.deepEqual(sampleStatTween({value:null,tint:0},500,.2),{value:500,tint:0});
});
test("Brawl tween only animates adjacent available values and respects reduced motion",()=>{
  assert.equal(canTweenStat(500,900,2,3,true,false),true);
  for(const args of [[500,900,2,3,true,true],[500,900,2,4,false,false],[500,900,3,2,false,false],[null,900,2,3,true,false],[500,null,2,3,true,false],[500,500,2,3,true,false]] as const)assert.equal(canTweenStat(args[0],args[1],args[2],args[3],args[4],args[5]),false);
  const view=read("components/gameplay/BrawlScoreboard.tsx"),feedback=read("components/gameplay/animation/BoardFeedback.tsx"),counter=read("components/gameplay/TweenedStatValue.tsx");
  assert.equal(view.match(/<TweenedStatValue /g)?.length,2);
  assert.doesNotMatch(feedback,/data-brawl-stat/);
  assert.match(counter,/runtime\.schedule/);
  assert.doesNotMatch(counter,/requestAnimationFrame|setTimeout/);
  assert.match(counter,/aria-hidden="true"/);
});
