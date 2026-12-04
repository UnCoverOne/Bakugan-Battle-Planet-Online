import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {matchEndView,canRetainCompletedBattlefield,type MatchResultSnapshot} from "../lib/match-result-navigation";
const result:MatchResultSnapshot={id:"series",gameNumber:1,phase:"result",winner:"a",format:"bo3",series:{a:1,b:0},resultReason:"Opponent conceded"};
test("game and match results use local perspective and authoritative series outcome",()=>{
 assert.equal(matchEndView(result,"a","b")?.outcome,"victory");
 assert.equal(matchEndView(result,"b","a")?.outcome,"defeat");
 assert.deepEqual(matchEndView(result,"b","a")?.score,[0,1]);
 assert.equal(matchEndView(result,"a","b")?.complete,false);
 const completed={...result,gameNumber:2,series:{a:2,b:0},seriesEnd:{outcome:"winner" as const,winnerId:"a",reason:"Deck depleted"}};
 assert.equal(matchEndView(completed,"a","b")?.complete,true);
 assert.equal(matchEndView(completed,"a","b")?.reason,"Deck depleted");
 assert.notEqual(matchEndView(completed,"a","b")?.key,matchEndView(result,"a","b")?.key);
 assert.equal(matchEndView({...result,phase:"power"},"a","b"),null);
});
test("non-win terminal outcomes are never mislabeled defeat",()=>{
 for(const outcome of ["draw","cancelled","abandoned","unknown"] as const){
  const state={...result,seriesEnd:{outcome},winner:""};
  assert.equal(matchEndView(state,"a","b")?.outcome,outcome);
  assert.equal(matchEndView(state,"a","b")?.complete,true);
 }
 assert.equal(matchEndView({...result,seriesEnd:{outcome:"winner"}},"a","b")?.outcome,"unknown");
 assert.deepEqual(matchEndView({...result,series:{}},"a","b")?.score,[null,null]);
});
test("only a matching verified completed series is retained after lobby settlement",()=>{
 const completed={...result,series:{a:2,b:0}};
 assert.equal(canRetainCompletedBattlefield(completed,"series"),true);
 assert.equal(canRetainCompletedBattlefield(completed,"other"),false);
 assert.equal(canRetainCompletedBattlefield(result,"series"),false);
 assert.equal(canRetainCompletedBattlefield(null,"series"),false);
});
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("close changes presentation only; explicit proceed owns acknowledgement and navigation",()=>{
 const coordinator=read("components/game-screen-v2/MatchStateCoordinator.tsx");
 assert.match(coordinator,/onClose=\{\(\)=>\{if\(!inFlight.current\)setDismissed\(key\)/);
 assert.match(coordinator,/const proceed=async/);
 assert.match(coordinator,/inFlight.current=key/);
 assert.match(coordinator,/await nextSeriesGame\(\)/);
 assert.match(coordinator,/finalizeTrainingResult/);
 assert.match(coordinator,/finalizeCompletedMatchExit\(\)/);
 const view=read("components/game-screen-v2/MatchEndWindow.tsx");
 assert.match(view,/showModal\(\)/);assert.match(view,/View Match Result/);
 assert.doesNotMatch(view,/ranked|progression|Match Record|Inspect Battlefield|Close this window/);
 assert.match(read("components/game-screen-v2/MatchHudLayer.tsx"),/label: "View Result"/);
 assert.match(read("components/application/LobbySessionProvider.jsx"),/!retainFinal&&ended/);
 assert.match(read("components/routes/PersistentPlayRoutes.jsx"),/const retainFinal=completed&&!seriesId/);
 assert.match(read("components/routes/PersistentPlayRoutes.jsx"),/if\(!claimed&&!retainFinal\)/);
 assert.match(read("components/application/AppShell.jsx"),/pathname==="\/play\/match"&&accountPrompt==="match-complete"/);
});
test("match end integrations parse",()=>{
 for(const path of ["components/game-screen-v2/MatchEndWindow.tsx","components/game-screen-v2/MatchStateCoordinator.tsx","components/game-screen-v2/GameplayRuntime.tsx","components/game-screen-v2/GameplayClient.tsx","components/routes/PersistentPlayRoutes.jsx","components/application/LobbySessionProvider.jsx","components/game-screen-v2/MatchHudLayer.tsx"]){
 const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,allowJs:true}});
 assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);
 }
});
