import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch,type RollOutcome,type MatchState} from "../lib/game";
import type {PublicGameEvent} from "../lib/engine/projection";
import {ENGINE_VERSION,RULES_VERSION,CARD_CATALOGUE_VERSION,DIGITAL_ADAPTATION_VERSION,CONTENT_SCHEMA_VERSION} from "../lib/engine/types";
import {observeRollWitnesses,rollResultSignature} from "../lib/rollIdentity";
import {currentRollOutcomes,rollResultCells} from "../lib/rolling";
import {rollPresentationViews,rollFactionColor,ROLL_FACTION_COLORS} from "../components/gameplay/rollPresentationView";
import {ROLL_MOTION,ROLL_PRIMARY_CONTACT_AT,ROLL_SECONDARY_CONTACT_AT,rollResultAt,rollContactPlan,rollHasSecondaryContact,rollImpactPose,rollCorePose,rollScrimOpacity,rollPanelPose,rollPanelCorePose,buildRollMagneticPath,rollTrajectoryPose,rollRibbon,rollTransferPose} from "../components/gameplay/rollMagneticMotion";
import {restoreRollPresentationRecord,rollCheckpointElapsed,rollPresentationStage,ROLL_TOTAL_MS,ROLL_RESULTS_MS,rollResultDismissalElapsed,rollPresentationDuration} from "../components/gameplay/bakuCorePresentationState";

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
  assert.equal(rollResultDismissalElapsed(stage(rollResultAt()),false),null);
  assert.equal(rollResultDismissalElapsed(stage(rollResultAt()+249),false),null);
  const offset=rollResultDismissalElapsed(stage(rollResultAt()+250),false);
  assert.equal(offset,5350);
  assert.equal(stage(offset!).phase,"transfer");
  assert.deepEqual(stage(offset!).transferringCoreCells,["a"]);
  assert.equal(rollResultDismissalElapsed(stage(250,true),true),4000);
  const noCore=rollPresentationStage("roll",[],record,rollResultAt()+250);
  const noCoreOffset=rollResultDismissalElapsed(noCore,false);
  assert.equal(noCoreOffset,5517);
  assert.equal(rollPresentationStage("roll",[],record,noCoreOffset!).phase,"settled");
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
  assert.doesNotMatch(panel,/aria-modal\s*=\s*["'{]|role="dialog"|onDismiss|roll-result-title/);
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

test("approved magnetic choreography keeps a full four-second readable hold and distinct second contact",()=>{
  assert.equal(ROLL_MOTION.target,200);assert.equal(ROLL_PRIMARY_CONTACT_AT,833);
  assert.equal(ROLL_SECONDARY_CONTACT_AT,1000);assert.equal(rollResultAt(),1050);assert.equal(rollResultAt(true),1217);
  const record={signature:"roll",startedAt:0},cells=["a","b"];
  const stage=(ms:number)=>rollPresentationStage("roll",cells,record,ms,false,true);
  assert.equal(stage(1216).phase,"trace");assert.equal(stage(1217).phase,"results");
  assert.equal(stage(1217+300+3999).phase,"results");assert.equal(stage(5517).phase,"transfer");
  assert.equal(rollResultDismissalElapsed(stage(1467),false,true),5517);
  assert.equal(rollPresentationDuration(cells,false,true),6267);
  assert.equal(stage(6267).phase,"settled");
});
test("magnetic contact plan distinguishes contested and yielded Cores without inventing capture",()=>{
  const {match,player,opponent}=fixture(),a=match.rolls[player.id],b=match.rolls[opponent.id];
  a.cores=["h3-3"];b.cores=[];
  const primary={kind:"primary-contested" as const,coreCell:"h3-3",winnerPlayerId:player.id,affectedPlayerId:opponent.id,policy:"test"};
  a.collisionDecisions=[primary];b.collisionDecisions=[primary];
  let contacts=rollContactPlan([a,b]);
  assert.deepEqual(contacts,[{playerId:player.id,beat:"primary",kind:"collision",cell:"h3-3"}]);
  assert.equal(rollHasSecondaryContact(contacts),false);
  b.cores=["h4-3"];
  const yielded={kind:"secondary-yielded" as const,coreCell:"h3-3",winnerPlayerId:player.id,affectedPlayerId:opponent.id,policy:"test"};
  a.collisionDecisions=[yielded];b.collisionDecisions=[yielded];
  contacts=rollContactPlan([a,b]);
  assert.equal(contacts.filter(c=>c.kind==="capture").length,2);
  assert.equal(contacts.filter(c=>c.kind==="collision"&&c.beat==="secondary").length,1);
  assert.equal(rollHasSecondaryContact(contacts),true);
  assert.equal(rollContactPlan([b]).filter(c=>c.kind==="capture").length,1);
});
test("magnetic ribbon follows recorded path, retains faction-length wake and decays after contact",()=>{
  const path=buildRollMagneticPath([{x:0,y:0},{x:120,y:80},{x:280,y:0},{x:360,y:0}]);assert.ok(path);
  const primary=rollTrajectoryPose(path,833);assert.equal(primary.distance,path.primary.length);
  const secondary=rollTrajectoryPose(path,1000);assert.equal(secondary.distance,path.length);
  const ribbon=rollRibbon(path,secondary.distance);assert.deepEqual(ribbon.tip,{x:360,y:0});
  assert.ok(ribbon.tail.x<60);assert.equal(ribbon.points.split(" ").length,50);
  assert.ok(rollTrajectoryPose(path,1500).opacity>.5);
  assert.equal(rollTrajectoryPose(path,2000).opacity,0);
  assert.equal(rollTrajectoryPose(path,199).opacity,0);
  assert.equal(buildRollMagneticPath([{x:0,y:0},{x:0,y:0}]),null);
  assert.equal(buildRollMagneticPath([{x:0,y:0},{x:NaN,y:0}]),null);
});
test("impact, reveal, scrim and transfer resolve without residual effects",()=>{
  const capture={playerId:"p",beat:"primary" as const,kind:"capture" as const},miss={...capture,kind:"miss" as const};
  assert.equal(rollImpactPose(832,capture).active,false);
  assert.ok(rollImpactPose(833,capture).hex>0);
  assert.equal(rollImpactPose(833,miss).hex,0);
  assert.equal(rollImpactPose(833+717,capture).active,false);
  assert.equal(rollCorePose(832,"primary").revealed,false);
  assert.equal(rollCorePose(833,"primary").revealed,true);
  assert.ok(rollCorePose(1000,"primary").scale>1);
  assert.equal(rollCorePose(833+333,"primary").scale,1);
  assert.equal(rollCorePose(0,"primary",true).revealed,true);
  assert.equal(rollScrimOpacity("target",0),0);
  assert.ok(Math.abs(rollScrimOpacity("trace",633)-.16)<1e-8);
  assert.equal(rollScrimOpacity("results",1500),0);
  assert.equal(rollScrimOpacity("transfer",0),0);
  assert.equal(rollScrimOpacity("settled",0),0);
  assert.equal(rollScrimOpacity("results",0,true),.08);
  assert.equal(rollPanelPose("results",300,true).opacity,1);
  assert.equal(rollPanelPose("results",4300,false).opacity,1);
  assert.equal(rollPanelPose("results",4467,false).opacity,0);
  assert.equal(rollPanelPose("transfer",167,true).opacity,0);
  assert.equal(rollPanelCorePose(0,1).opacity,0);
  assert.equal(rollPanelCorePose(500,1).scale,1);
  const g={sourceX:100,sourceY:100,sourceSize:80,destinationX:400,destinationY:300,destinationSize:35,destinationRotation:-20};
  assert.deepEqual(rollTransferPose(g,0),{x:100,y:100,size:80,rotation:0});
  assert.ok(rollTransferPose(g,117).y<100);
  assert.deepEqual(rollTransferPose(g,750),{x:400,y:300,size:35,rotation:-20});
});
test("magnetic renderer uses the shared clock, with noninteractive battlefield-local layering",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
  const magnetic=read("RollMagneticLayer.tsx"),styles=read("BakuCoreLayer.module.css"),layer=read("BakuCoreLayer.tsx"),panel=read("RollResultLayer.tsx");
  assert.match(magnetic,/useRollVisualElapsed/);assert.match(magnetic,/linearGradient/);assert.match(magnetic,/view\.colors\.map/);
  assert.match(magnetic,/data-roll-contact/);assert.match(magnetic,/if\(reducedMotion\)return null/);
  assert.doesNotMatch(magnetic,/requestAnimationFrame|setTimeout|setInterval|Math\.random/);
  assert.match(styles,/\.rollScrim\{position:absolute;inset:0;z-index:5;[^}]*pointer-events:none/);
  assert.match(styles,/\.rollTraceLayer\{z-index:46/);assert.match(styles,/\.transferLayer\{[^}]*z-index:48/);
  assert.match(layer,/<RollEmphasisLayer/);assert.match(layer,/targets\.playArea/);
  assert.doesNotMatch(panel,/requestAnimationFrame|setTimeout|setInterval/);
  assert.match(panel,/data-roll-dismissible=\{phase==="results"/);
});

test("roll witness queue accepts adjacent resolutions and survives coalesced versions without inventing reconnects",()=>{
 const {match}=fixture();
 const before=structuredClone(match);
 before.rolls={};
 before.version=10;
 match.version=11;
 const one=observeRollWitnesses(before,match,[]);
 assert.equal(one.length,1);
 assert.equal(one[0].version,11);
 assert.equal(one[0].signature.length>0,true);
 const next={...match,version:12};
 assert.deepEqual(observeRollWitnesses(match,next,one),one);
 assert.deepEqual(observeRollWitnesses(before,{...match,version:20},[]),[]);
 assert.deepEqual(observeRollWitnesses({...before,id:"other"},match,one),[]);
 assert.deepEqual(observeRollWitnesses({...before,gameNumber:2},match,one),[]);
 assert.deepEqual(observeRollWitnesses(before,match,one),one);
 const mutated={...match,version:12,rerollSequence:1} as MatchState;
 const reroll=observeRollWitnesses(match,mutated,one);
 assert.equal(reroll.length,2);
 assert.notEqual(reroll[0].signature,reroll[1].signature);
});


test("coalesced roll receipts are scoped to the current game and version interval",()=>{
  const {match}=fixture();
  const before={...match,rolls:{},version:10};
  const after={...match,version:13};
  const receipt:PublicGameEvent={
    gameId:match.id,commandId:"roll-command",sequence:12,type:"COMMAND_COMPLETED",actorId:match.players[0].id,
    engineVersion:ENGINE_VERSION,rulesVersion:RULES_VERSION,cardCatalogueVersion:CARD_CATALOGUE_VERSION,
    digitalAdaptationVersion:DIGITAL_ADAPTATION_VERSION,contentSchemaVersion:CONTENT_SCHEMA_VERSION,createdAt:1000,
    payload:{commandType:"CONFIRM_ROLL",previousVersion:11,newVersion:12,rollSignature:rollResultSignature(after),rollGameNumber:match.gameNumber},
  };
  assert.equal(observeRollWitnesses(before,after,[],[receipt])[0]?.version,12);
  assert.deepEqual(observeRollWitnesses(before,after,[],[{...receipt,gameId:"other"}]),[]);
  assert.deepEqual(observeRollWitnesses(before,after,[],[{...receipt,payload:{...receipt.payload,newVersion:9}}]),[]);
  assert.deepEqual(observeRollWitnesses(before,after,[],[{...receipt,payload:{...receipt.payload,rollGameNumber:99}}]),[]);
  assert.deepEqual(observeRollWitnesses(before,after,[],[{...receipt,payload:{...receipt.payload,rollSignature:"stale"}}]),[]);
  assert.equal(observeRollWitnesses({...before,phase:"target"},after,[]).length,1);
});

test("roll recovery checkpoints preserve logical animation time during interruptions",()=>{
  const record=restoreRollPresentationRecord({signature:"roll",startedAt:100,elapsedMs:250},"roll",100_000);
  assert.equal(rollCheckpointElapsed(record,100_000,6000),250);
  assert.equal(rollCheckpointElapsed({...record,completed:true},100_000,6000),6000);
  assert.equal(rollCheckpointElapsed(restoreRollPresentationRecord(record,"other",100_000),100_000,6000),0);
});
