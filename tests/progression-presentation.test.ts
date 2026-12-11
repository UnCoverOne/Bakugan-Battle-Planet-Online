import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {PROGRESSION_TIMING as T,PROGRESSION_RESOURCES as R,announcementPlan,announcementPose,refreshAnnouncement,hudPose,bracketPose,bracketPath,progressionCuePolicy,progressionTargetWait} from "../components/game-screen-v2/progressionPresentationState";
import {turnProgressSnapshot,describeTurnTransition} from "../components/game-screen-v2/turnProgressState";
import {STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch} from "../lib/game";
import {eventsOf,resolvePresentationTransition} from "../components/game-screen-v2/animation/events/presentationEvents";
import {progressionTargets} from "../components/game-screen-v2/progressionTargets";
import {AnimationScheduler} from "../components/game-screen-v2/animation/core/scheduler";

const snapshot=(phase:"draw"|"energize"|"selection"|"target"|"power"|"charge"|"reset",turn=1)=>turnProgressSnapshot({phase,turn,stepLabel:""})!;

test("phase panel enters after a short consolidation, replaces visible content and reverses fade without a jump",()=>{
  const plan=announcementPlan("phase",0,false);
  assert.equal(plan.wait,100);
  assert.equal(announcementPose(plan,99).opacity,0);
  assert.equal(announcementPose(plan,175).opacity,.5);
  assert.equal(announcementPose(plan,250).opacity,1);
  const replacement=announcementPlan("phase",1,false);
  assert.equal(replacement.wait,0);assert.equal(replacement.rise,0);
  assert.equal(announcementPose(replacement,0).opacity,1);
  assert.equal(announcementPose(replacement,0).emphasis,1);
  const fading=announcementPose(plan,1020).opacity;
  assert.ok(Math.abs(fading-.4)<.0001);
  const reverse=announcementPlan("phase",fading,false);
  assert.equal(announcementPose(reverse,0).opacity,fading);
  assert.equal(announcementPose(reverse,reverse.rise).opacity,1);
  assert.equal(announcementPose(reverse,1000).opacity,0);
});
test("same-phase step updates subtitle without creating a new round/phase announcement",()=>{
  const draw=snapshot("draw"),energize=snapshot("energize"),selection=snapshot("selection"),rolling=snapshot("target");
  const round=describeTurnTransition(null,draw)!;
  const step=describeTurnTransition(draw,energize)!;
  const phase=describeTurnTransition(energize,selection)!;
  assert.equal(refreshAnnouncement(null,step),null);
  assert.equal(refreshAnnouncement(round,step)?.scope,"round");
  assert.equal(refreshAnnouncement(round,step)?.stepKey,"energize");
  assert.equal(refreshAnnouncement(round,phase)?.phaseKey,"roll");
  assert.equal(refreshAnnouncement(phase,describeTurnTransition(selection,rolling)!)?.stepKey,"rolling");
});
test("shared semantic observations settle reconnect, rewind, seek baseline and match completion",()=>{
  const base=createMatch("PROGRESS","bo1",[makePlayer("a","Dan",STARTER_DECKS[0]),makePlayer("b","Magnus",STARTER_DECKS[1])]);
  const draw={...base,turn:1,phase:"draw" as const,version:1};
  const energize={...draw,phase:"energize" as const,version:2},selection={...draw,phase:"selection" as const,version:3};
  const resolve=(previous:typeof draw|typeof energize|typeof selection|null,current:Parameters<typeof resolvePresentationTransition>[1],mode:"live"|"replay"="live")=>resolvePresentationTransition(previous,current,{mode,viewerId:"a",now:100});
  assert.equal(resolve(null,draw).progressionReset,true);
  assert.equal(eventsOf(resolve(draw,energize),"progression")[0]?.payload.transition.scope,"step");
  assert.equal(eventsOf(resolve(energize,selection),"progression")[0]?.payload.transition.scope,"phase");
  assert.equal(resolve(draw,selection).progressionReset,true);
  assert.equal(resolve(draw,selection,"replay").progressionReset,true);
  assert.equal(resolve(selection,{...energize,version:4}).progressionReset,true);
  assert.equal(resolve(selection,{...selection,phase:"result",version:4}).progressionReset,true);
  assert.equal(resolve(selection,{...draw,id:"another",version:4}).progressionReset,true);
});
test("brackets are a single acquisition, stationary hold and release; reduced motion is static",()=>{
  assert.equal(bracketPose(0,false).opacity,0);
  assert.equal(bracketPose(90,false).offset,6);
  assert.deepEqual(bracketPose(180,false),{opacity:1,offset:0});
  assert.equal(bracketPose(875,false).opacity,.5);
  assert.equal(bracketPose(1000,false).opacity,0);
  assert.deepEqual(bracketPose(90,true),{opacity:1,offset:0});
  assert.equal((bracketPath({left:5,top:6,width:50,height:70},0).match(/M/g)??[]).length,4);
  assert.equal(hudPose(100,false),1);assert.equal(hudPose(450,false),0);assert.equal(hudPose(100,true),0);
});
test("supersession is resource-local, and a 100 ms automatic progression burst does not replay intermediate cues",()=>{
  const scheduler=new AnimationScheduler<string>();const settled:string[]=[];
  const job=(id:string,resource:string,duration:number)=>({id,resource,duration,payload:id,settle:(reason:string)=>settled.push(id+":"+reason)});
  scheduler.advance(0);scheduler.add(job("flight","physical:card",450));scheduler.add(job("charge",R.targets,T.consolidate+1000));
  scheduler.advance(35);scheduler.add(job("reset",R.targets,T.consolidate+1000));
  scheduler.advance(70);scheduler.add(job("draw",R.targets,T.consolidate+1000));scheduler.add(job("round",R.announcement,1300));
  assert.deepEqual(settled,["charge:superseded","reset:superseded"]);
  assert.deepEqual(scheduler.frames().map(frame=>frame.id),["flight","draw","round"]);
  scheduler.setPaused(true,100);scheduler.advance(1000);assert.equal(scheduler.frames().find(frame=>frame.id==="draw")?.progress,30/1100);
  scheduler.setPaused(false,1000);scheduler.advance(1350);assert.ok(settled.includes("flight:complete"));
});
test("live and replay share the renderer, with no legacy global cues or replay wall-clock countdown",()=>{
  const source=(path:string)=>readFileSync(path,"utf8");
  const layer=source("components/game-screen-v2/PhaseTransitionLayer.tsx"),css=source("components/game-screen-v2/PhaseTransitionLayer.module.css");
  assert.match(layer,/dispatchPresentation\(runtime,progressionDefinition/);assert.doesNotMatch(layer,/setTimeout|requestAnimationFrame|ResizeObserver/);
  assert.match(css,/border-radius:0/);assert.doesNotMatch(css,/@keyframes|::backdrop/);
  assert.match(source("components/game-screen-v2/GameplayRuntime.tsx"),/<PhaseTransitionLayer match=\{match\} playerId=\{playerId\}/);
  assert.match(source("components/replay/ReplayBattlefield.tsx"),/<PhaseTransitionLayer[^>]*mode="replay"/);
  assert.match(source("components/game-screen-v2/TurnProgressTracker.tsx"),/mode==="live"\?<StepCountdown/);
});

test("Draw focus waits for authoritative readiness only; other cues and replay consolidate normally",()=>{
  assert.equal(progressionTargetWait("draw","live",4000,1000),3025);
  assert.equal(progressionTargetWait("draw","live",900,1000),100);
  assert.equal(progressionTargetWait("energize","live",4000,1000),100);
  assert.equal(progressionTargetWait("draw","replay",4000,1000),100);
  const base={rolling:false,coin:false,complete:false,choice:false,batch:false};
  assert.deepEqual(progressionCuePolicy({...base,batch:true}),{announcement:true,hud:true,targets:false});
  assert.deepEqual(progressionCuePolicy({...base,rolling:true}),{announcement:false,hud:true,targets:false});
  assert.deepEqual(progressionCuePolicy({...base,complete:true}),{announcement:false,hud:false,targets:false});
});

test("focus targets reflect real eligibility and the damaged player's board side",()=>{
  const a=makePlayer("a","Dan",STARTER_DECKS[0]),b=makePlayer("b","Magnus",STARTER_DECKS[1]);
  const match=createMatch("FOCUS-TEST","bo1",[a,b]);
  match.turn=1;match.phase="draw";match.drawPreparedTurn=1;
  match.drawReadyAt=4000;match.drawRemainingByPlayer={a:1,b:1};
  assert.deepEqual(progressionTargets(match,"a","draw","live",3999),[]);
  assert.deepEqual(progressionTargets(match,"a","draw","live",4000).map(t=>t.key),["player:deck"]);
  match.drawRemainingByPlayer.a=0;
  assert.deepEqual(progressionTargets(match,"a","draw","live",4000),[]);
  match.phase="energize";match.drawRemainingByPlayer.b=0;
  match.players[0].energizedThisTurn=false;
  if(!match.players[0].hand.length)match.players[0].hand.push(match.players[0].deckCards[0]);
  assert.deepEqual(progressionTargets(match,"a","energize","live").map(t=>t.key),["player:energy"]);
  match.players[0].energizedThisTurn=true;
  assert.deepEqual(progressionTargets(match,"a","energize","live"),[]);
  match.phase="selection";match.selected={};
  match.players[0].bakugan.forEach((bakugan,i)=>{bakugan.open=i!==0;});
  assert.deepEqual(progressionTargets(match,"a","selection","live").map(t=>t.bakuganId),[match.players[0].bakugan[0].id]);
  match.selected.a=match.players[0].bakugan[0].id;
  assert.deepEqual(progressionTargets(match,"a","selection","live"),[]);
  match.phase="damage";match.pendingLoser="b";match.pendingDamage=2;
  assert.deepEqual(progressionTargets(match,"a","damage","live").map(t=>t.key),["opponent:deck"]);
  match.pendingDamage=0;
  assert.deepEqual(progressionTargets(match,"a","damage","live"),[]);
});
