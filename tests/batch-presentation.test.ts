import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import type {MatchState,PendingEffect,GameCard,MatchLogEntry} from "../lib/game";
import {batchSnapshot,batchDepartures,batchEffectStatus,batchTargeting,batchEffectIsPublic,batchTokenLabel} from "../components/game-screen-v2/batchPresentationState";

const card={id:"card",catalogId:"bb-1",name:"Test card",displayName:"Test card",art:"/assets/cards/full/test.png"} as GameCard;
const effect=(id:string,controllerId="p",kind:PendingEffect["kind"]="card"):PendingEffect=>({id,controllerId,card,kind,choices:{}});
const state=(batch:PendingEffect[],version=1,log:MatchLogEntry[]=[]):MatchState=>({id:"match",gameNumber:1,version,phase:"power",priority:"p",batch,log,players:[{id:"p"},{id:"o"}]}) as unknown as MatchState;
const terminal=(id:string,status:"resolved"|"negated",effectId:string):MatchLogEntry=>({id,at:0,kind:"game",message:"test",interaction:{effectId,source:card,targets:[],status}});

test("LIFO order preserves independent instances of the same card",()=>{
  const a=effect("a"),b=effect("b","o","copy");
  assert.deepEqual(batchSnapshot(state([a,b])).effects.map(e=>e.id),["b","a"]);
  assert.match(batchTokenLabel(b,"pending",true),/Copied effect.*Next to resolve/);
});
test("only newly confirmed terminal events animate, by exact effect ID",()=>{
  const a=effect("a"),b=effect("b","o","copy"),c=effect("c");
  const prev=batchSnapshot(state([a,b,c],1));
  const next=batchSnapshot(state([],2,[terminal("log-b","negated","b"),terminal("log-c","resolved","c")]));
  assert.deepEqual(batchDepartures(prev,next).map(e=>[e.id,e.status,e.index]),[["c","resolved",0],["b","negated",1]]);
  assert.deepEqual(batchDepartures(prev,batchSnapshot(state([],2))),[]);
  assert.deepEqual(batchDepartures(next,prev,"replay"),[]);
  assert.deepEqual(batchDepartures(prev,{...next,version:8},"replay"),[]);
  assert.deepEqual(batchDepartures(prev,{...next,scope:"another-game"}),[]);
  assert.deepEqual(batchDepartures(prev,batchSnapshot(state([b],2,[terminal("log-b","negated","b")]))),[]);
  const old=batchSnapshot(state([b],1,[terminal("old","resolved","b")]));
  assert.deepEqual(batchDepartures(old,batchSnapshot(state([],2,[terminal("old","resolved","b")]))),[]);
});
test("active rules state distinguishes pending, resolving and suspended decisions",()=>{
  const e=effect("a"),m=state([e]);
  assert.equal(batchEffectStatus(m,e),"pending");
  const running={...e,status:"resolving"} as PendingEffect;
  assert.equal(batchEffectStatus(m,running),"resolving");
  m.pendingChoice={pendingEffectId:"a"} as MatchState["pendingChoice"];
  assert.equal(batchEffectStatus(m,running),"decision");
  m.pendingChoice=undefined;m.pendingReroll={sourceEffectId:"a",playerId:"p"} as MatchState["pendingReroll"];
  assert.equal(batchEffectStatus(m,running),"decision");
  assert.equal(batchTargeting(m,"p","live"),"board");
  assert.equal(batchTargeting(m,"o","live"),"normal");
  assert.equal(batchTargeting(m,"p","live","batch-object"),"batch");
  assert.equal(batchTargeting(m,"p","replay","batch-object"),"normal");
  assert.equal(batchTargeting(m,"p","live","hero"),"board");
});
test("hidden and game-start sources are not inspectable",()=>{
  const e=effect("a");
  assert.equal(batchEffectIsPublic(e),true);
  assert.equal(batchEffectIsPublic({...e,createdByEventId:"game-start:1"}),false);
  assert.equal(batchEffectIsPublic({...e,card:{...card,catalogId:"hidden"}}),false);
});
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("shared flat-top tokens, separate collapse, pass-through and exact preview IDs",()=>{
  const ui=read("components/game-screen-v2/BatchPresentation.tsx"),css=read("components/game-screen-v2/BatchPresentation.module.css"),preview=read("components/game-screen-v2/cardPreviewController.ts");
  for(const token of ["CardToken","BAKUGAN_HEX_CLIP","data-rule-object-id","aria-expanded","batchTerminalDefinition","data-batch-pass-through","chevron-up","chevron-down"])assert.ok(ui.includes(token),token);
  assert.match(css,/overflow-x:auto/);
  assert.match(css,/opacity:\.18/);
  assert.match(css,/pointer-events:none!important/);
  assert.match(css,/prefers-reduced-motion/);
  assert.ok(preview.includes('!batchEffectIsPublic(batchEffect)'));
  assert.ok(preview.includes('batchEffect?.id??interaction?.effectId'));
  assert.doesNotMatch(read("app/gameplay-presentation.css"),/bbp-stack-|effects in the batch/);
  assert.doesNotMatch(read("components/game-screen-v2/BrawlExperienceLayer.tsx"),/effectBurst|batchVisibilityToggle|effectAnimationKind/);
});
test("updated presentation and integrations parse",()=>{
  for(const path of ["components/game-screen-v2/BatchPresentation.tsx","components/game-screen-v2/batchPresentationState.ts","components/game-screen-v2/BrawlExperienceLayer.tsx","components/game-screen-v2/DecisionSessionLayer.tsx","components/game-screen-v2/cardPreviewController.ts","components/game-screen-v2/CardPreviewLayerImpl.tsx"]){
    const result=ts.transpileModule(read(path),{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}});
    assert.deepEqual((result.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],path);
  }
});
