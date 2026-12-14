import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("interactive Testing keeps one neutral surround without changing the reserved playmat area",()=>{
  const css=read("components/testing/TestingWorkspace.module.css");
  assert.match(css,/\.workspace:has\(\[data-test-hud\]\)\{background:var\(--bb-black\)\}/);
  assert.match(css,/\.workspace:has\(\[data-test-hud\]\) > \.header,\s*\.workspace:has\(\[data-test-hud\]\) > \.footer\{background:transparent;border-color:transparent\}/);
  assert.match(css,/\[data-presentation-mode=replay\]\{\s*top:var\(--replay-header-height\);\s*bottom:var\(--replay-footer-height\);\s*padding-block:var\(--hud-top-space\) var\(--hud-bottom-space\)/);
  assert.match(css,/padding-block:calc\(var\(--hud-top-space\) \+ var\(--board-perimeter\)\) calc\(var\(--hud-bottom-space\) \+ var\(--board-perimeter\)\)/);
  assert.match(css,/\.board \[data-test-hud\]\{\s*position:absolute;\s*inset:var\(--replay-header-height\) 0 var\(--replay-footer-height\)/);
  const screen=read("components/gameplay/GameScreen.module.css");
  assert.match(screen,/\.screen \{ background:var\(--bb-black\)/);
});
