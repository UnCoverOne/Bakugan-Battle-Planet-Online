import test from "node:test";
import assert from "node:assert/strict";
import {AnimationScheduler} from "../components/gameplay/animation/core/scheduler";
import {VisibilityLeases} from "../components/gameplay/animation/core/visibilityLeases";
import {cardMovementTiming} from "../components/gameplay/animation/definitions/presentationDefinitions";
import {cardMovements} from "../components/gameplay/animation/events/cardMovement";
import {flightPose} from "../components/gameplay/animation/primitives/cardFlight";
import {resolveAnchor} from "../components/gameplay/animation/geometry/boardAnchors";
import type {GameCard,MatchState} from "../lib/game";
const job=(id:string,resource:string,settle:(reason:string)=>void,duration=400)=>({id,resource,duration,payload:id,settle});
test("clock preserves remaining progress across speed and pause changes",()=>{
  const s=new AnimationScheduler<string>();const reasons:string[]=[];
  s.advance(0);s.add(job("a","card",r=>reasons.push(r)));
  s.advance(100);assert.equal(s.frames()[0].progress,.25);
  s.setRate(2,100);s.advance(150);assert.equal(s.frames()[0].progress,.5);
  s.setPaused(true,150);s.advance(900);assert.equal(s.frames()[0].progress,.5);
  s.setPaused(false,900);s.advance(1000);assert.deepEqual(reasons,["complete"]);assert.equal(s.active,false);
});
test("same resource supersedes, independent objects run in parallel, budget and reset settle once",()=>{
  const s=new AnimationScheduler<string>(2);const reasons:string[]=[];
  s.advance(0);s.add(job("a","one",r=>reasons.push("a:"+r)));s.add(job("b","two",r=>reasons.push("b:"+r)));
  s.add(job("c","one",r=>reasons.push("c:"+r)));assert.equal(s.frames().length,2);
  s.add(job("d","three",r=>reasons.push("d:"+r)));s.reset(10);s.cancelAll();
  assert.deepEqual(reasons,["a:superseded","d:budget","b:cancelled","c:cancelled"]);
});
test("visibility leases preserve prior inert state and release exactly once",()=>{
  const dataset:Record<string,string>={};
  const el={dataset,inert:false,getAttribute:(name:string)=>name==="data-animation-owned"?dataset.animationOwned??null:null,setAttribute:(name:string,value:string)=>{if(name==="data-animation-owned")dataset.animationOwned=value;},removeAttribute:(name:string)=>{if(name==="data-animation-owned")delete dataset.animationOwned;}} as unknown as HTMLElement;
  const leases=new VisibilityLeases(),a=leases.acquire(el),b=leases.acquire(el);
  assert.equal(el.inert,true);a();a();assert.equal(el.inert,true);b();assert.equal(el.inert,false);
  el.inert=true;leases.acquire(el);leases.clear();assert.equal(el.inert,true);assert.equal(el.dataset.animationOwned,undefined);
});
const card=(id:string):GameCard=>({id,catalogId:id,art:"/assets/cards/"+id+".png",type:"Action"} as GameCard);
function state(version:number):MatchState{
  return {id:"match",gameNumber:1,version,players:[{id:"local",deck:2,deckCards:[card("a"),card("b")],hand:[],energyZone:[],discard:[],heroes:[],bakugan:[]},{id:"remote",deck:2,deckCards:[card("secret")],hand:[],energyZone:[],discard:[],heroes:[],bakugan:[]}],batch:[]} as unknown as MatchState;
}
test("draw, energize and deck discard use shared movement with private faces protected",()=>{
  const before=state(1),draw=structuredClone(before);draw.version=2;
  draw.players[0].hand.push(draw.players[0].deckCards.shift()!);draw.players[0].deck--;
  draw.players[1].hand.push(draw.players[1].deckCards.shift()!);draw.players[1].deck--;
  const moves=cardMovements(before,draw,"local");
  assert.equal(moves.length,2);assert.equal(moves[0].sourceFace,null);assert.ok(moves[0].destinationFace);
  assert.equal(moves[1].destinationFace,null);
  const energy=structuredClone(draw);energy.version=3;energy.players[0].energyZone.push(energy.players[0].hand.shift()!);
  const e=cardMovements(draw,energy,"local")[0];assert.equal(e.to.zone,"energy");assert.equal(e.destinationFace,null);
  const discard=structuredClone(energy);discard.version=4;discard.players[0].discard.push(discard.players[0].deckCards.shift()!);discard.players[0].deck--;
  const d=cardMovements(energy,discard,"local")[0];assert.equal(d.from.zone,"deck");assert.equal(d.to.zone,"discard");assert.ok(d.destinationFace);
  assert.deepEqual(cardMovements(before,discard,"local"),[]);
});
test("redacted deck movement uses counts, not private card identity; stale publications do not animate",()=>{
  const before=state(1);before.players[1].deckCards=[];
  const after=structuredClone(before);after.version=2;after.players[1].deck--;after.players[1].hand=[card("hidden-slot")];
  const moves=cardMovements(before,after,"local");assert.equal(moves.length,1);assert.equal(moves[0].from.zone,"deck");assert.equal(moves[0].destinationFace,null);
  after.gameNumber=2;assert.deepEqual(cardMovements(before,after,"local"),[]);
});
test("flight interpolation starts and ends at exact geometry with a midpoint flip",()=>{
  const before=state(1),after=structuredClone(before);after.version=2;after.players[0].hand.push(after.players[0].deckCards.shift()!);after.players[0].deck--;
  const movement=cardMovements(before,after,"local")[0];
  const f={movement,from:{left:0,top:0,width:50,height:70,rotation:0},to:{left:100,top:200,width:60,height:84,rotation:0}};
  assert.equal(flightPose(f,0).x,0);assert.equal(flightPose(f,1).x,100);assert.equal(flightPose(f,1).y,200);
  assert.ok(flightPose(f,.5).flipScale<.1);
});

test("projected movement events supply redacted origins but never supply artwork",()=>{
  const before=state(1),after=structuredClone(before);after.version=2;
  before.players[1].deckCards=[];after.players[1].deckCards=[];
  before.players[1].hand=[{...card("hidden-hand-0"),catalogId:"hidden"}];
  after.players[1].hand=[];after.players[1].discard=[card("public")];
  const event:import("../lib/engine/projection").PublicGameEvent={gameId:"match",commandId:"test-command",sequence:1,type:"CARD_MOVED",actorId:"remote",payload:{cardId:"public",ownerId:"remote",from:"hand",to:"discard",art:"secret"},engineVersion:"test",rulesVersion:"test",cardCatalogueVersion:"test",digitalAdaptationVersion:"test",contentSchemaVersion:3,createdAt:0};
  const move=cardMovements(before,after,"local",[event])[0];
  assert.equal(move.from.zone,"hand");assert.equal(move.from.index,0);assert.equal(move.sourceFace,null);assert.equal(move.destinationFace?.art,"/assets/cards/public.png");
});
test("hidden position IDs cannot animate as actual physical instances across zones",()=>{
  const before=state(1),after=structuredClone(before);after.version=2;
  before.players[1].hand=[{...card("hidden-hand-0"),catalogId:"hidden"}];
  after.players[1].hand=[];after.players[1].energyZone=[{...card("hidden-energy-0"),catalogId:"hidden"}];
  const move=cardMovements(before,after,"local")[0];
  assert.equal(move.from.zone,"hand");assert.equal(move.to.zone,"energy");assert.equal(move.destinationFace,null);
});

import {MotionRuntime,type MotionDriver} from "../components/gameplay/animation/core/motionRuntime";
import {rollPresentationDuration,rollPresentationStage} from "../components/gameplay/bakuCorePresentationState";
function fakeDriver(){
  let now=0,id=0;const frames=new Map<number,(time:number)=>void>(),timers=new Map<number,{callback:()=>void;at:number}>();
  const driver:MotionDriver={now:()=>now,request:callback=>{frames.set(++id,callback);return id;},cancel:id=>{frames.delete(id);},timeout:(callback,ms)=>{timers.set(++id,{callback,at:now+ms});return id;},clearTimeout:id=>{timers.delete(id);}};
  return {driver,advance:(time:number,draw=true)=>{now=time;if(draw){const queued=[...frames.values()];frames.clear();queued.forEach(callback=>callback(now));}for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.callback();}},get pending(){return frames.size+timers.size;}};
}
test("one motion driver coordinates a card flight, Batch layout and rolling without independent timers",()=>{
  const fake=fakeDriver(),runtime=new MotionRuntime(fake.driver),progress=new Map<string,number>(),settled:string[]=[];
  for(const [id,duration] of [["card",400],["batch",180],["roll",3300]] as const)runtime.schedule({id,resource:id,duration,onFrame:p=>progress.set(id,p),onSettle:()=>settled.push(id),essential:id==="roll"});
  fake.advance(180);assert.deepEqual(settled,["batch"]);assert.equal(progress.get("card"),.45);
  runtime.configure(2,false);fake.advance(290);assert.deepEqual(settled,["batch","card"]);
  const before=progress.get("roll");runtime.configure(2,true);fake.advance(1200);assert.equal(progress.get("roll"),before);
  runtime.configure(2,false);fake.advance(2650);assert.deepEqual(settled,["batch","card","roll"]);assert.equal(fake.pending,0);
});
test("watchdog and renderer exceptions cannot strand other motion tasks",()=>{
  const fake=fakeDriver(),runtime=new MotionRuntime(fake.driver),settled:string[]=[];
  runtime.schedule({id:"bad",resource:"bad",duration:100,onFrame:()=>{throw Error("renderer");},onSettle:reason=>settled.push(reason)});
  runtime.schedule({id:"valid",resource:"valid",duration:200,onFrame:()=>undefined,onSettle:reason=>settled.push(reason)});
  fake.advance(500,false);assert.deepEqual(settled,["failed","complete"]);assert.equal(fake.pending,0);
});
test("roll duration matches shared clock phases including no-Core and reduced motion",()=>{
  for(const [cells,reduced,total] of [[["a"],false,6100],[[],false,5517],[["a"],true,4000]] as const){
    assert.equal(rollPresentationDuration(cells,reduced),total);
    assert.equal(rollPresentationStage("roll",cells,{signature:"roll",startedAt:0},total,reduced).phase,"settled");
  }
});
test("essential roll can acquire a slot when ordinary motion saturates the budget",()=>{
  const s=new AnimationScheduler<string>(1),settled:string[]=[];
  s.advance(0);s.add(job("flight","card",r=>settled.push(r)));
  assert.equal(s.add({...job("roll","battle",r=>settled.push(r)),essential:true}),true);
  assert.deepEqual(settled,["budget"]);assert.equal(s.frames()[0].id,"roll");
});

test("projected own face-down Energy keeps its physical identity and visible hand source",()=>{
  const before=state(1),after=structuredClone(before);before.players[0].hand=[card("physical")];after.players[0].hand=[];after.players[0].energyZone=[{...card("physical"),catalogId:"hidden"}];after.version=2;
  const moves=cardMovements(before,after,"local");assert.equal(moves.length,1);assert.equal(moves[0].from.cardId,"physical");assert.ok(moves[0].sourceFace);assert.equal(moves[0].destinationFace,null);
});
test("Energy rotation keeps physical ownership across uncharge and recharge",()=>{
  const before=state(1);before.turn=1;before.players[0].energyZone=[card("energy")];before.players[0].unchargedEnergyIds=[];
  const after=structuredClone(before);after.version=2;after.players[0].unchargedEnergyIds=["energy"];
  const move=cardMovements(before,after,"local")[0];assert.equal(move.kind,"rotation");assert.equal(cardMovementTiming(move).duration,180);assert.equal(move.from.cardId,"energy");assert.equal(move.sourceFace,null);
  const next=structuredClone(after);next.version=3;next.players[0].unchargedEnergyIds=[];
  const recharge=cardMovements(after,next,"local")[0];assert.equal(recharge.resource,move.resource);assert.equal(cardMovementTiming(recharge).duration,220);
});
test("physical deployment and resolution distinguish the actual card from copied effects",()=>{
  const before=state(1);const hero={...card("hero"),type:"Hero" as const};before.players[0].hand=[hero];
  const played=structuredClone(before);played.version=2;played.players[0].hand=[];played.batch=[{id:"played",controllerId:"local",card:hero,kind:"card"},{id:"copy",controllerId:"local",card:hero,kind:"copy"}] as MatchState["batch"];
  const moves=cardMovements(before,played,"local");assert.equal(moves.length,1);assert.equal(moves[0].to.effectId,"played");
  const resolved=structuredClone(played);resolved.version=3;resolved.batch=[];resolved.players[0].heroes=[hero];
  const deployment=cardMovements(played,resolved,"local")[0];assert.equal(deployment.from.zone,"batch");assert.equal(deployment.to.zone,"hero");assert.equal(deployment.resource,moves[0].resource);
  const removed=structuredClone(resolved);removed.version=4;removed.players[0].heroes=[];removed.players[0].discard=[hero];
  assert.equal(cardMovements(resolved,removed,"local")[0].to.zone,"discard");
});
test("scheduler ignores a backward timestamp without counting the interval twice",()=>{
  const s=new AnimationScheduler<string>();s.advance(100);s.add(job("a","a",()=>{}));s.advance(200);s.advance(190);s.advance(300);assert.equal(s.frames()[0].progress,.5);
});

test("a resized concealed Energy fan does not invent a physical rotation",()=>{
  const before=state(1);before.turn=1;before.players[1].energyZone=[{...card("hidden-energy-0"),catalogId:"hidden"}];before.players[1].unchargedEnergyIds=["hidden-energy-0"];
  const after=structuredClone(before);after.version=2;after.players[1].energyZone.push({...card("hidden-energy-1"),catalogId:"hidden"});after.players[1].unchargedEnergyIds=[];
  assert.equal(cardMovements(before,after,"local").filter(move=>move.kind==="rotation").length,0);
});

test("clear followed by reacquire cannot release the new generation's lease",()=>{
  const dataset:Record<string,string>={};
  const el={dataset,inert:false,getAttribute:(name:string)=>name==="data-animation-owned"?dataset.animationOwned??null:null,setAttribute:(name:string,value:string)=>{if(name==="data-animation-owned")dataset.animationOwned=value;},removeAttribute:(name:string)=>{if(name==="data-animation-owned")delete dataset.animationOwned;}} as unknown as HTMLElement;
  const leases=new VisibilityLeases(),old=leases.acquire(el);
  leases.clear();const current=leases.acquire(el);old();
  assert.equal(el.dataset.animationOwned,"true");assert.equal(el.inert,true);
  current();assert.equal(el.dataset.animationOwned,undefined);assert.equal(el.inert,false);
});
test("ten successive damage reveals keep immutable faces and distinct resources",()=>{
  let before=state(1);
  before.phase="damage";before.pendingLoser="local";before.pendingDamage=10;
  before.players[0].deckCards=Array.from({length:10},(_,i)=>({...card("damage-"+i),catalogId:"same-print",art:"/assets/cards/"+(i%2)+".png"}));
  before.players[0].deck=10;
  const scheduler=new AnimationScheduler<string>(),movements:ReturnType<typeof cardMovements>=[],settled:string[]=[];
  scheduler.advance(0);
  for(let i=0;i<10;i++){
    const after=structuredClone(before);after.version++;
    const revealed=after.players[0].deckCards.shift()!;after.players[0].discard.push(revealed);after.players[0].deck--;after.pendingDamage--;
    const movement=cardMovements(before,after,"local")[0];assert.ok(movement);
    assert.equal(movement.kind,"damage-reveal");assert.equal(movement.sourceFace,null);assert.equal(movement.destinationFace?.art,revealed.art);
    movements.push(movement);scheduler.advance(i*20);
    assert.equal(scheduler.add({id:movement.id,resource:movement.resource,duration:cardMovementTiming(movement).duration,payload:revealed.id,settle:reason=>settled.push(reason)}),true);
    before=after;
  }
  assert.equal(scheduler.frames().length,10);assert.equal(new Set(movements.map(m=>m.resource)).size,10);
  assert.deepEqual(settled,[]);scheduler.advance(1000);assert.equal(settled.length,10);
  assert.ok(settled.every(reason=>reason==="complete"));
});
test("damage reveal hands off from exact pose and edge-on scale to the next physical movement",()=>{
  const before=state(1);before.phase="damage";before.pendingLoser="local";before.pendingDamage=2;
  const after=structuredClone(before);after.version++;after.players[0].discard.push(after.players[0].deckCards.shift()!);after.players[0].deck--;
  const move=cardMovements(before,after,"local")[0],from={left:10,top:20,width:50,height:70,rotation:0},to={left:110,top:20,width:50,height:70,rotation:0};
  const pose=flightPose({movement:move,from,to},.5);
  const next=flightPose({movement:{...move,kind:undefined,sourceFace:pose.face,to:{ownerId:"local",zone:"batch"}},from:{left:pose.x,top:pose.y,width:pose.width,height:pose.height,rotation:pose.rotation},to:{...to,left:200},initialFlipScale:pose.flipScale},0);
  assert.ok(Math.abs(next.x-pose.x)<1e-8);assert.ok(Math.abs(next.y-pose.y)<1e-8);assert.ok(Math.abs(next.flipScale-pose.flipScale)<1e-8);assert.equal(next.face,pose.face);
});

test("both deck backs and discard piles stay upright throughout a single damage reveal",()=>{
  const deck={getBoundingClientRect:()=>({left:10,top:20,width:50,height:70})};
  const discard={getBoundingClientRect:()=>({left:110,top:20,width:50,height:70})};
  const energy={getBoundingClientRect:()=>({left:210,top:20,width:50,height:70})};
  const board={querySelector:(selector:string)=>selector.endsWith('-deck"]')?deck:selector.endsWith('-discard-pile"]')?discard:selector.endsWith('-energy"]')?energy:null};
  const root={querySelector:(selector:string)=>selector==='[data-gameplay-surface="true"]'?board:null} as unknown as Document;
  for(const ownerId of ["local","remote"]){
    const from=resolveAnchor({ownerId,zone:"deck"},"local",root);
    const to=resolveAnchor({ownerId,zone:"discard"},"local",root);
    assert.ok(from&&to);
    assert.equal(from.rect.rotation,0);
    assert.equal(to.rect.rotation,0);
    const before=state(1);before.phase="damage";before.pendingLoser=ownerId;before.pendingDamage=2;
    const after=structuredClone(before);after.version++;
    const player=after.players.find(p=>p.id===ownerId)!;
    const revealed=player.deckCards.shift()!;player.discard.push(revealed);player.deck--;
    const movement=cardMovements(before,after,"local")[0];assert.ok(movement);
    assert.equal(movement.kind,"damage-reveal");
    const flight={movement,from:from.rect,to:to.rect};
    for(let i=0;i<=100;i++)assert.equal(flightPose(flight,i/100).rotation,0);
    assert.equal(flightPose(flight,.49).face,null);
    assert.ok(flightPose(flight,.5).flipScale<.1);
    assert.equal(flightPose(flight,.5).face?.art,revealed.art);
    assert.equal(flightPose(flight,1).flipScale,1);
    assert.equal(cardMovementTiming(movement).duration,500);
    assert.equal(resolveAnchor({ownerId,zone:"energy"},"local",root)?.rect.rotation,ownerId==="remote"?180:0);
  }
});


test("protected roll resources cannot be superseded by ordinary board feedback",()=>{
  const scheduler=new AnimationScheduler<string>(2),reasons:string[]=[];
  scheduler.advance(0);
  assert.equal(scheduler.add({...job("roll","core",r=>reasons.push("roll:"+r)),protected:true,essential:true}),true);
  assert.equal(scheduler.add(job("feedback","core",r=>reasons.push("feedback:"+r))),false);
  assert.equal(scheduler.add({...job("queued","core",r=>reasons.push("queued:"+r)),policy:"sequential"}),true);
  scheduler.advance(400);
  assert.deepEqual(reasons,["feedback:superseded","roll:complete"]);
  assert.equal(scheduler.frames()[0].id,"queued");
});
