import test from "node:test";
import assert from "node:assert/strict";
import type {ChoiceField} from "../lib/rules/choices";
import type {MatchState} from "../lib/game";
import {choiceComplete,toggleChoice,choiceValues,discardTargetOwners,isPhysicalTarget,fieldRepresentation} from "../components/game-screen-v2/targetingState";
const field=(patch:Partial<ChoiceField>={}):ChoiceField=>({id:"targetCardIds",kind:"permanent-cards",label:"Choose cards",chooserId:"p",visibility:"public",timing:"announce",minimum:1,maximum:2,required:true,options:[{id:"a",label:"A"},{id:"b",label:"B"},{id:"c",label:"C",disabled:true}],...patch});
test("shared selection rejects unavailable or unknown IDs and preserves multiple instances",()=>{
  const f=field();let answers=toggleChoice({},f,"a");answers=toggleChoice(answers,f,"b");assert.deepEqual(choiceValues(answers,f),["a","b"]);assert.equal(choiceComplete(answers,f),true);
  assert.deepEqual(toggleChoice(answers,f,"c"),answers);assert.deepEqual(toggleChoice(answers,f,"unknown"),answers);
  answers=toggleChoice(answers,f,"a");assert.deepEqual(choiceValues(answers,f),["b"]);
});
test("optional fields can be confirmed empty and single targets replace",()=>{
  const f=field({minimum:0,maximum:1,id:"targetCardId"});assert.equal(choiceComplete({},f),true);assert.deepEqual(choiceValues(toggleChoice(toggleChoice({},f,"a"),f,"b"),f),["b"]);
});
test("discard choices open only the original piles containing authorized options",()=>{
  const match={players:[{id:"p",discard:[{id:"a"}],hand:[{id:"a"}]},{id:"o",discard:[{id:"b"}],hand:[{id:"b"}]}]} as unknown as MatchState;
  assert.deepEqual(discardTargetOwners(field({kind:"discard-pile-cards"}),match,"p"),["player","opponent"]);
  assert.equal(isPhysicalTarget(field({kind:"hand-cards"}),match,"p"),false);
  assert.equal(isPhysicalTarget(field({kind:"player"}),match,"p"),true);
});
test("Gear and Evo card identities are independent of their Bakugan and Batch identities",()=>{
  const gear={identity:{kind:"card" as const,id:"g"},zone:"baku-gear",shape:"rect" as const};
  const effect={identity:{kind:"effect" as const,id:"e"},zone:"batch",shape:"hex" as const};
  assert.equal(fieldRepresentation(field(),[gear,effect]),gear);
  assert.equal(fieldRepresentation(field({kind:"batch-object"}),[gear,effect]),effect);
});

test("legacy discard classification and Gear replacement use existing zone identities",async()=>{const {normalizeTargetField}=await import("../components/game-screen-v2/targetingState");const match={players:[{id:"p",discard:[{id:"a"},{id:"b"},{id:"c"}]}]} as unknown as MatchState;assert.equal(normalizeTargetField(field({kind:"card"}),match).kind,"discard-pile-cards");assert.equal(normalizeTargetField(field({kind:"mode",id:"keepBakuGearId"}),match).kind,"permanent-cards");});

import {readFileSync} from "node:fs";
import ts from "typescript";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("targeting reuses existing surfaces and removes legacy per-kind selection",()=>{const queue=read("components/game-screen-v2/DecisionSessionLayer.tsx"),screen=read("components/game-screen-v2/GameScreen.tsx"),roll=read("components/game-screen-v2/BakuCoreLayer.tsx");assert.doesNotMatch(queue,/function boardSelector|function boardOptionId|data-choice-target-valid/);assert.match(queue,/<TargetingLayer/);assert.match(roll,/<TargetingLayer/);assert.match(screen,/<CardZoneBrowser zone="discard"/);assert.match(screen,/targeting=\{Boolean\(discardTargeting\)\}/);assert.match(screen,/hudControlled=\{Boolean\(discardTargeting\)\}/);assert.match(read("components/game-screen-v2/MatchHudLayer.tsx"),/activeBoardChoice\?\.confirm\(\)/);assert.doesNotMatch(read("components/game-screen-v2/DecisionSessionLayer.module.css"),/legal-target-pulse/);assert.match(read("components/game-screen-v2/TargetingLayer.module.css"),/pointer-events:none/);});
test("targeting integrations parse",()=>{for(const path of ["components/game-screen-v2/targetingState.ts","components/game-screen-v2/TargetingLayer.tsx","components/game-screen-v2/DecisionSessionLayer.tsx","components/game-screen-v2/GameScreen.tsx","components/game-screen-v2/BakuCoreLayer.tsx","components/game-screen-v2/DeckInspectionLayer.tsx","components/game-screen-v2/MatchHudLayer.tsx"]){const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}});assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);}});
