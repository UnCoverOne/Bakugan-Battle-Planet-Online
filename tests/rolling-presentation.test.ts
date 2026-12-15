import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch,type RollOutcome} from "../lib/game";
import {currentRollOutcomes,rollResultCells} from "../lib/rolling";
import {rollPresentationViews,rollFactionColor,ROLL_FACTION_COLORS} from "../components/gameplay/rollPresentationView";
import {rollPresentationStage,ROLL_TOTAL_MS,ROLL_RESULTS_MS,rollResultDismissalElapsed} from "../components/gameplay/bakuCorePresentationState";

function fixture(){
  const local=makePlayer("local","Dan",STARTER_DECKS[0]),remote=makePlayer("remote","Magnus",STARTER_DECKS[1]);
  const match=createMatch("ROLL-PRESENTATION","bo1",[local,remote]);
  const [player,opponent]=match.players;
  match.turn=1;match.phase="power";
  const first=player.bakugan[0],second=opponent.bakugan[0];
  first.character={...first.character,faction:"Pyrus",factions:["Pyrus"],effect:""};
  second.character={...second.character,faction:"Pyrus",factions:["Pyrus"],effect:""};
  const outcome=(playerId:string,bakuganId:string,cores:string[]):RollOutcome=>({
    playerId,bakuganId,target:"h3-3",resolvedTarget:"h3-3",result:"intended-core",cores,
    accuracyRoll:1,deviationRoll:1,doubleRoll:1,secondCoreRoll:1,doubleCore:cores.length===2,
    path:[{x:10,y:30},{x:20,y:20},{x:30,y:10}],note:"",
  });
  match.rolls[player.id]=outcome(player.id,first.id,["h3-3","h3-4"]);
  match.rolls[opponent.id]=outcome(opponent.id,second.id,["h4-3"]);
  match.placements=[
    {playerId:player.id,cell:"h3-3",order:1,core:player.cores[0],attachedTo:first.id},
    {playerId:player.id,cell:"h3-4",order:2,core:player.cores[1],attachedTo:first.id},
    {playerId:opponent.id,cell:"h4-3",order:3,core:opponent.cores[0],attachedTo:second.id},
  ];
  return {match,player,opponent,first,second};
}
test("a same-faction roll retains faction hue while distinguishing ownership and reversing perspective",()=>{
  const {match,player,opponent}=fixture();
  const views=rollPresentationViews(match,player.id);
  assert.deepEqual(views.map(v=>v.colors),[["var(--bb-roll-pyrus-player)"],["var(--bb-roll-pyrus-opponent)"]]);
  assert.deepEqual(rollPresentationViews(match,opponent.id).map(v=>v.owner),["opponent","player"]);
  assert.equal(views[0].headline,"Double Core");
  assert.equal(views[0].secondary,"Hit Target");
  assert.equal(views[0].cores.length,2);
});
test("multi-faction Character/Evo uses all effective colours and actual collected Cores",()=>{
  const {match,player,first}=fixture();
  first.evoStack.push({...first.character,type:"Evo",factions:["Pyrus","Darkus"]});
  const view=rollPresentationViews(match,player.id)[0];
  assert.deepEqual(view.colors,["var(--bb-roll-pyrus-player)","var(--bb-roll-darkus-player)"]);
  match.placements[1].attachedTo=undefined;
  const partial=rollPresentationViews(match,player.id)[0];
  assert.equal(partial.headline,"Hit Target");
  assert.equal(partial.cores.length,1);
});
test("rerolls present and transfer only the current participant's Cores",()=>{
  const {match,player,opponent}=fixture();
  match.rerollSequence=1;
  match.rolls[player.id].rerollSequence=1;
  assert.deepEqual(currentRollOutcomes(match).map(r=>r.playerId),[player.id]);
  assert.deepEqual(rollResultCells(match),["h3-3","h3-4"]);
  assert.equal(rollPresentationViews(match,opponent.id)[0].owner,"opponent");
  match.rerollSequence=2;match.rolls[opponent.id].rerollSequence=2;
  assert.deepEqual(currentRollOutcomes(match).map(r=>r.playerId),[opponent.id]);
  assert.deepEqual(rollResultCells(match),["h4-3"]);
});
test("closed and open-without-Core outcomes are distinct, with no transfer",()=>{
  const {match,player,opponent}=fixture();
  match.rolls[player.id].result="miss-closed";match.rolls[player.id].cores=[];
  match.rolls[opponent.id].result="open-no-core";match.rolls[opponent.id].cores=[];
  assert.deepEqual(rollPresentationViews(match,player.id).map(v=>v.headline),["Missed","Opened — No Core"]);
  assert.deepEqual(rollResultCells(match),[]);
  assert.equal(rollPresentationStage("roll",[],{signature:"roll",startedAt:0},ROLL_TOTAL_MS+1).phase,"settled");
});
test("result hold lasts four seconds and deliberate dismissal preserves transfer",()=>{
  const record={signature:"roll",startedAt:0};
  const stage=(ms:number,reduced=false)=>rollPresentationStage("roll",["a"],record,ms,reduced);
  assert.equal(ROLL_RESULTS_MS,4000);
  assert.equal(rollResultDismissalElapsed(stage(1200),false),null);
  assert.equal(rollResultDismissalElapsed(stage(1449),false),null);
  const offset=rollResultDismissalElapsed(stage(1450),false);
  assert.equal(offset,5200);
  assert.equal(stage(offset!).phase,"transfer");
  assert.deepEqual(stage(offset!).transferringCoreCells,["a"]);
  assert.equal(rollResultDismissalElapsed(stage(250,true),true),4000);
  assert.equal(rollPresentationStage("roll",[],record,offset!).phase,"settled");
});
test("all faction/ownership tokens exist and result markup uses shared assets without a modal",()=>{
  const css=readFileSync(new URL("../app/design-system.css",import.meta.url),"utf8");
  for(const faction of Object.keys(ROLL_FACTION_COLORS) as (keyof typeof ROLL_FACTION_COLORS)[])for(const owner of ["player","opponent"] as const){
    const token=rollFactionColor(faction,owner).slice(4,-1);assert.ok(css.includes(token+":"));
  }
  const panel=readFileSync(new URL("../components/gameplay/RollResultLayer.tsx",import.meta.url),"utf8");
  const layer=readFileSync(new URL("../components/gameplay/BakuCoreLayer.tsx",import.meta.url),"utf8");
  const provider=readFileSync(new URL("../components/gameplay/BakuCorePresentation.tsx",import.meta.url),"utf8");
  assert.match(panel,/<CardToken/);assert.match(panel,/<BakuCoreArt/);assert.match(panel,/<GameSymbol/);
  assert.doesNotMatch(panel,/aria-modal|role="dialog"|onDismiss|roll-result-title/);
  assert.doesNotMatch(layer,/completedTraceSignature|rollTraceVeil|rollTraceGlow/);
  assert.match(layer,/rollSnapshot/);
  assert.match(provider,/dispatchPresentation\(runtime,rollDefinition/);
  assert.doesNotMatch(provider,/skipRollPresentation/);
  assert.match(provider,/dismissRollResults/);
});

import {rollResultLayout} from "../components/gameplay/rollResultLayout";
test("roll panels respect hand bounds and use a nonoverlapping HUD-safe fallback",()=>{
 const panels=[{owner:"player" as const,height:64},{owner:"opponent" as const,height:72}];
 const regular=rollResultLayout(100,660,180,580,panels);
 assert.deepEqual(regular.positions,{opponent:180,player:516});
 assert.equal(regular.stacked,false);
 const short=rollResultLayout(100,300,190,215,panels);
 assert.equal(short.stacked,true);
 assert.equal(short.scale,1);
 assert.ok(short.positions.opponent!>=100);
 assert.ok(short.positions.player!>=short.positions.opponent!+72+8);
 assert.ok(short.positions.player!+64<=300);
 const tiny=rollResultLayout(100,180,110,170,panels);
 assert.ok(tiny.scale<1&&tiny.scale>0);
 assert.ok(tiny.positions.player!+64*tiny.scale<=180+1e-8);
 const reroll=rollResultLayout(100,660,180,580,[panels[0]]);
 assert.equal(reroll.positions.player,516);
});
test("roll results use a foreground portal, measured hand and HUD bounds, and no skip control",()=>{
 const panel=readFileSync(new URL("../components/gameplay/RollResultLayer.tsx",import.meta.url),"utf8");
 const layer=readFileSync(new URL("../components/gameplay/BakuCoreLayer.tsx",import.meta.url),"utf8");
 const css=readFileSync(new URL("../components/gameplay/RollResultLayer.module.css",import.meta.url),"utf8");
 assert.match(panel,/data-hand-card-surface/);
 assert.match(panel,/data-hud-region="context"/);
 assert.match(panel,/rollResultLayout\(/);
 assert.doesNotMatch(panel,/onSkip|Skip animation|<button/);
 assert.match(layer,/readOnly&&portalRoot\?portalRoot:document.body/);
 assert.match(css,/\.overlay\{position:fixed;inset:0;z-index:10050;pointer-events:none/);
});
