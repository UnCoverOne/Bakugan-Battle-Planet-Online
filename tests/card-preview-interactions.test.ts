import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const brawlCss = readFileSync(
  new URL("../components/game-screen-v2/BrawlExperienceLayer.module.css", import.meta.url),
  "utf8",
);
const previewLayerSource = readFileSync(
  new URL("../components/game-screen-v2/CardPreviewLayerImpl.tsx", import.meta.url),
  "utf8",
);

test("Batch effects restore pointer hit testing inside the non-interactive HUD", () => {
  assert.match(brawlCss, /\.batchHud\s*\{[\s\S]*?pointer-events:\s*none/);
  assert.match(brawlCss, /\.batchEffect\s*\{[\s\S]*?pointer-events:\s*auto/);
});

test("BakuCore previews use 60% of the shared card width without global overrides",()=>{
  const css=readFileSync(new URL("../components/game-screen-v2/CardPreviewLayer.module.css",import.meta.url),"utf8");
  assert.match(css,/calc\(var\(--preview-card-width\) \* \.6\)/);
});

test("hand focus cannot own a preview after selection", () => {
  assert.match(
    previewLayerSource,
    /previewElementFromFocusTarget[\s\S]*?closest\('\[data-zone-kind="hand"\]'\)/,
  );
  assert.match(previewLayerSource, /onFocusIn[\s\S]*?previewElementFromFocusTarget\(event\.target\)/);
  assert.match(previewLayerSource, /onPointerOver[\s\S]*?previewElementFromTarget\(event\.target\)/);
});
