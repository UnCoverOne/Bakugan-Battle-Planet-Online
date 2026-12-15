import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("terminal result access is independent of active membership", () => {
  const page = readFileSync("app/(workspace)/play/result/page.tsx","utf8");
  const server = readFileSync("lib/lobby-result-server.ts","utf8");
  assert.match(page,/ManagedSeriesResult/);
  assert.match(server,/lobby_terminal_results/);
  assert.doesNotMatch(server,/left_at IS NULL|current_series_id/);
});

test("result player portraits have circular inner crops and an inset faction ring",()=>{
  const css=readFileSync("components/routes/ManagedSeriesResult.module.css","utf8");
  const source=readFileSync("components/routes/ManagedSeriesResult.tsx","utf8");
  assert.match(css,/\.portrait\{[^}]*box-sizing:border-box[^}]*border:2px solid var\(--bb-border\)[^}]*border-radius:50%/);
  assert.match(css,/\.portrait:not\(\[data-ai-avatar\]\)\{[^}]*padding:clamp\(3px,\.65vw,6px\)/);
  assert.match(css,/\.avatar\{[^}]*border-radius:50%[^}]*overflow:hidden[^}]*object-fit:cover/);
  for(const faction of ["Pyrus","Aquos","Darkus","Haos","Ventus","Aurelus"]){
    assert.ok(css.includes('.portrait[data-faction='+faction+']{border-color:var(--bb-'+faction.toLowerCase()+')}'));
  }
  assert.match(source,/<span className=\{styles.portrait\} data-faction=\{player.faction\}><ProfileAvatar className=\{styles.avatar\}/);
});
