import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../components/gameplay/CardHandLayer.module.css", import.meta.url),
  "utf8",
);

test("hand hover inspection is not gated by primary pointer capabilities", () => {
  assert.match(css, /\.playerHandLayer \.handCard:hover \.handCardSurface/);
  assert.doesNotMatch(css, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/);
});

test("non-actionable hand cards retain the same hover lift and readable artwork", () => {
  const selector = '.playerHandLayer[data-action-mode] .handCard[data-actionable="false"]:hover .handCardSurface';
  const start = css.indexOf(selector);
  assert.notEqual(start, -1);
  const block = css.slice(start, css.indexOf("}", start) + 1);
  assert.match(block, /translateY\(calc\(0px - var\(--hand-hover-lift\)\)\)/);
  assert.doesNotMatch(block, /grayscale|opacity:\s*(?:0|\.[0-9])/);
  assert.doesNotMatch(block, /transform:\s*none/);
});

test("live hand anchors use actual central HUD edges, not battlefield reservations or Context height",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  const hand=read("CardHandLayer.tsx"),layout=read("PersistentGameplayHud.module.css"),hud=read("MatchHudLayer.module.css"),hudTs=read("MatchHudLayer.tsx"),progress=read("TurnProgressTracker.module.css");
  assert.ok(hand.includes('owner==="player"?"action":"progression"'));
  assert.ok(hand.includes('window.innerHeight-anchor.top:anchor.bottom'));
  assert.doesNotMatch(css,/--hud-context-overflow|--hud-top-space|--hud-bottom-space/);
  assert.doesNotMatch(hudTs,/--hud-context-overflow/);
  assert.match(layout,/--hud-action-height:46px;--hud-action-face-height:34px/);
  assert.match(hud,/min-height:44px/);
  assert.match(hud,/var\(--bb-nav\) 78%,transparent/);
  assert.match(hud,/var\(--bb-border\) 75%,transparent/);
  assert.match(hud,/\.contextHud\{[^}]*width:max-content;[^}]*pointer-events:none/);
  assert.match(progress,/\.progressHud\{grid-column:2;grid-row:1\/3/);
});
