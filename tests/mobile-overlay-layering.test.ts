import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function firstLayer(css: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{[^}]*z-index:\\s*(\\d+)`, "s"));
  assert.ok(match, `Expected ${selector} to declare a numeric z-index`);
  return Number(match[1]);
}

test("Brawl Scoreboard is above the persistent HUD; rolling is confined to the board",()=>{
 const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
 assert.ok(firstLayer(read("PersistentGameplayHud.module.css"),".layout")<firstLayer(read("BrawlScoreboard.module.css"),".dock"));
 assert.match(read("RollResultLayer.module.css"),/\.overlay\{position:fixed;inset:0;z-index:\d+;pointer-events:none/);
 assert.match(read("BakuCoreLayer.tsx"),/<RollResultLayer/);
  const cores=read("BakuCoreLayer.module.css");
  assert.ok(firstLayer(cores,".matrixLayer")<firstLayer(cores,".rollScrim"));
  assert.ok(firstLayer(cores,".rollScrim")<firstLayer(cores,".rollTraceLayer"));
  assert.ok(firstLayer(cores,".rollTraceLayer")<firstLayer(cores,".transferLayer"));
 assert.doesNotMatch(read("RollResultLayer.tsx"),/aria-modal\s*=\s*["'{]|role="dialog"/);
});

test("mobile placement expands the actual matrix and constrains physical inventory tokens",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  const rail=read("CorePlacementRail.tsx"),css=read("CorePlacementRail.module.css"),board=read("GameScreen.module.css"),matrix=read("HideMatrix.module.css");
  assert.match(rail,/<BakuCoreArt/);
  assert.match(css,/\.slot\{width:clamp\(44px,7vw,68px\)/);
  assert.match(css,/border-radius:0/);
  assert.match(board,/data-core-placement-mode[\s\S]*visibility:hidden;pointer-events:none/);
  assert.match(matrix,/--placement-camera-enabled:1/);
  assert.match(matrix,/scale\(var\(--placement-zoom,1\)\)/);
});
