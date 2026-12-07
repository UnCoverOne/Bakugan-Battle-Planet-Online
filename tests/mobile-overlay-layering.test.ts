import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function firstLayer(css: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{[^}]*z-index:\\s*(\\d+)`, "s"));
  assert.ok(match, `Expected ${selector} to declare a numeric z-index`);
  return Number(match[1]);
}

test("Context HUD renders below Roll Result and Brawl Preview", () => {
  const tipsCss = readFileSync(
    new URL("../components/game-screen-v2/MatchHudLayer.module.css", import.meta.url),
    "utf8",
  );
  const brawlCss = readFileSync(
    new URL("../components/game-screen-v2/BrawlExperienceLayer.module.css", import.meta.url),
    "utf8",
  );
  const rollCss = readFileSync(
    new URL("../components/game-screen-v2/RollResultLayer.module.css", import.meta.url),
    "utf8",
  );

  const tipsLayer = firstLayer(tipsCss, ".contextHud");
  const brawlLayer = firstLayer(brawlCss, ".brawlHud");
  const rollLayer = firstLayer(rollCss, ".backdrop");

  assert.ok(tipsLayer < brawlLayer, "Brawl Preview must paint above Context HUD");
  assert.ok(tipsLayer < rollLayer, "Roll Result must paint above Context HUD");
});


test("mobile placement expands the actual matrix and constrains physical inventory tokens",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/game-screen-v2/"+name,import.meta.url),"utf8");
  const rail=read("CorePlacementRail.tsx"),css=read("CorePlacementRail.module.css"),board=read("GameScreen.module.css"),matrix=read("HideMatrix.module.css");
  assert.match(rail,/<BakuCoreArt/);
  assert.match(css,/\.slot\{width:clamp\(44px,7vw,68px\)/);
  assert.match(css,/border-radius:0/);
  assert.match(board,/data-core-placement-mode[\s\S]*visibility:hidden;pointer-events:none/);
  assert.match(matrix,/--placement-camera-enabled:1/);
  assert.match(matrix,/scale\(var\(--placement-zoom,1\)\)/);
});
