import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {observePresentation} from "../components/gameplay/animation/events/presentationObservation";
import type {GameCard,MatchState,RollOutcome} from "../lib/game";
import type {PublicGameEvent} from "../lib/engine/projection";
import {presentationContinuity} from "../components/gameplay/presentationContinuity";
import {eventsOf,resolvePresentationTransition} from "../components/gameplay/animation/events/presentationEvents";
import {alternateWinDefinition,cardMovementDefinition,cardMovementTiming,dispatchPresentation,coinDefinition,rollDefinition,batchTerminalDefinition,damageCompletionDefinition,placementProgressDefinition,resultHoldDefinition,resultRecoveryDefinition,progressionDefinition,tieBreakTimeline} from "../components/gameplay/animation/definitions/presentationDefinitions";
import {semanticImmediateCues} from "../components/gameplay/animation/definitions/soundCues";
import {coinTimeline} from "../lib/coinTiming";
import {MotionRuntime,type MotionDriver} from "../components/gameplay/animation/core/motionRuntime";

const card=(id:string)=>({id,catalogId:id,name:id,type:"Action",art:"/assets/"+id+".png"} as GameCard);
function state(version=1):MatchState{
  return {id:"match",gameNumber:1,version,turn:1,phase:"draw",stepLabel:"Draw",format:"bo1",series:{p:0,q:0},winner:"",resultReason:"",
    players:["p","q"].map(id=>({id,name:id,deck:2,deckCards:[card(id+"-first"),card(id+"-second")],hand:[],discard:[],heroes:[],energy:0,energyZone:[],unchargedEnergyIds:[],bakugan:[]})),
    placements:[],selected:{},rolls:{},rerollSequence:0,batch:[],log:[],triggerOrders:[],priority:"p",pendingDamage:0,pendingLoser:"",brawlWinner:""
  } as unknown as MatchState;
}
const options={mode:"live",viewerId:"p",now:100} as const;
const resolve=(a:MatchState|null,b:MatchState|null)=>resolvePresentationTransition(a,b,options);

test("only adjacent same-game snapshots emit transient semantic events",()=>{
 const a=state(),b=state(2);
 assert.equal(presentationContinuity(a,b),"adjacent");
 for(const [prior,current,continuity] of [[null,b,"baseline"],[a,a,"unchanged"],[a,state(3),"discontinuous"],[b,a,"discontinuous"],[a,{...b,gameNumber:2},"discontinuous"],[a,{...b,id:"other"},"discontinuous"]] as const){
   const transition=resolve(prior,current);assert.equal(transition.continuity,continuity);assert.deepEqual(transition.events,[]);
 }
});
test("card movement is deterministic and independent of presentation timing",()=>{
 const a=state(),b=structuredClone(a);b.version=2;b.players[0].hand.push(b.players[0].deckCards.shift()!);b.players[0].deck--;
 const live=resolve(a,b),replay=resolvePresentationTransition(a,b,{...options,mode:"replay"});
 assert.deepEqual(live.events,replay.events);
 const event=eventsOf(live,"card-movement")[0];assert.ok(event);
 assert.equal(event.payload.movement.from.zone,"deck");assert.equal(event.payload.movement.to.zone,"hand");
 assert.equal("duration" in event.payload.movement,false);assert.equal("delay" in event.payload.movement,false);
 assert.equal(cardMovementTiming(event.payload.movement).duration,400);
 assert.equal(cardMovementDefinition.plan(event,{reduced:true}),null);
 assert.deepEqual(semanticImmediateCues(live,true),["draw"]);
 assert.deepEqual(semanticImmediateCues(live,false),[]);
 assert.deepEqual(cardMovementDefinition.plan(event,{reduced:false})?.cues,[{at:288,sound:"draw"}]);
 assert.deepEqual(resolve(a,b),live);
});
test("projected evidence cannot supply concealed artwork or arbitrary engine data",()=>{
 const a=state(),b=structuredClone(a);a.players[1].deckCards=[];b.players[1].deckCards=[];
 b.version=2;b.players[1].deck--;b.players[1].hand=[{...card("hidden-hand-0"),catalogId:"hidden",art:"/assets/cards/card-back.png"}];
 const evidence={gameId:"match",type:"CARD_MOVED",payload:{cardId:"hidden-hand-0",ownerId:"q",from:"deck",to:"hand",art:"secret-art",cardName:"secret-name"}} as unknown as PublicGameEvent;
 const transition=resolvePresentationTransition(a,b,{...options,projectedEvents:[evidence]});
 const events=eventsOf(transition,"card-movement");assert.equal(events.length,1);
 assert.equal(events[0].payload.movement.sourceFace,null);assert.equal(events[0].payload.movement.destinationFace,null);
 assert.doesNotMatch(JSON.stringify(transition),/secret-art|secret-name/);
});
test("alternate win is an authoritative terminal event; baseline and acknowledgements do not celebrate",()=>{
 const a=state();a.phase="power";
 const b={...state(2),phase:"result",winner:"p",resultReason:"Dragonoid Maximus's alternate win condition",series:{p:1,q:0}} as MatchState;
 const transition=resolve(a,b),event=eventsOf(transition,"alternate-win")[0];assert.ok(event);
 assert.equal(event.payload.definitionId,"dragonoid-maximus");assert.equal(event.payload.cards.length,4);
 assert.equal(eventsOf(transition,"game-ended").length,1);assert.equal(eventsOf(transition,"series-completed").length,1);
 assert.deepEqual(semanticImmediateCues(transition,false),[]);
 assert.equal(resolve(null,b).alternateWin?.id,event.id);
 assert.deepEqual(resolve(null,b).events,[]);
 assert.equal(eventsOf(resolve(b,{...b,version:3}),"alternate-win").length,0);
 assert.equal(resolve(a,{...b,resultReason:"Deck depleted"}).alternateWin,null);
 assert.equal(alternateWinDefinition.plan(event,{reduced:false})?.duration,4000);
 assert.equal(alternateWinDefinition.plan(event,{reduced:true})?.duration,900);
});
test("structured interaction targets expose only permitted public identities",()=>{
 const a=state(),b=state(2),source=card("public-source"),visible=card("public-target"),hidden={...card("private-target"),catalogId:"hidden"};
 b.log=[{id:"l1",at:100,kind:"game",message:"private-copy",interaction:{effectId:"effect-1",source,status:"pending",targets:[{kind:"card",key:"visible",card:visible,relation:"target"},{kind:"card",key:"hidden",card:hidden,relation:"target"}]}}];
 const event=eventsOf(resolve(a,b),"targets-observed")[0];assert.ok(event);
 assert.deepEqual(event.payload.observations,[{effectId:"effect-1",sourceCardId:"public-source",targets:[{kind:"card",id:"public-target",key:"visible"}]}]);
 assert.doesNotMatch(JSON.stringify(event),/private-target|private-copy|\/assets\//);
 assert.equal(eventsOf(resolve(b,{...b,version:3}),"targets-observed").length,0);
});
test("forward progression, decision identities and damage changes are typed; backwards progression is suppressed",()=>{
 const a=state(),b={...state(2),phase:"energize",pendingLoser:"q",pendingDamage:2,priority:"q",pendingChoice:{id:"choice",answers:{p:{secret:"private-answer"}}}} as unknown as MatchState;
 const transition=resolve(a,b);assert.equal(eventsOf(transition,"progression")[0]?.payload.transition.stepKey,"energize");
 assert.deepEqual(eventsOf(transition,"decision-changed")[0]?.payload,{decision:"card-choice",previousId:"",currentId:"choice"});
 assert.deepEqual(eventsOf(transition,"damage-changed")[0]?.payload,{ownerId:"q",previous:0,remaining:2});
 assert.doesNotMatch(JSON.stringify(transition),/private-answer/);
 assert.equal(eventsOf(resolve(b,{...b,version:3,phase:"draw"}),"progression").length,0);
});
test("definition dispatch owns focus, blocking, fade release and exactly-once settlement",()=>{
 let now=0,id=0;const frames=new Map<number,(time:number)=>void>();
 const driver:MotionDriver={now:()=>now,request:fn=>{frames.set(++id,fn);return id;},cancel:key=>{frames.delete(key);},timeout:()=>++id,clearTimeout:()=>{}};
 const runtime=new MotionRuntime(driver);
 const a=state(),b={...state(2),phase:"result",winner:"p",resultReason:"Dragonoid Maximus's alternate win condition"} as MatchState;
 const event=eventsOf(resolve(a,b),"alternate-win")[0];assert.ok(event);
 const reasons:string[]=[];
 const cancel=dispatchPresentation(runtime,alternateWinDefinition,event,{reduced:false},{onFrame:()=>{},onSettle:reason=>reasons.push(reason)});
 assert.equal(runtime.focusOpacity,.85);assert.equal(runtime.blocking,true);
 now=3800;const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn(now));
 assert.equal(runtime.focusOpacity,0);assert.equal(runtime.blocking,true);
 cancel("skipped");cancel();assert.deepEqual(reasons,["skipped"]);assert.equal(runtime.blocking,false);assert.equal(frames.size,0);
});

test("observation is shared and stable across repeated publications, rerolls and perspective changes",()=>{
 const a=state(),b={...state(2),phase:"power"} as MatchState;
 const first=observePresentation(null,a,options);
 const second=observePresentation(first,b,options);
 assert.equal(eventsOf(second.transition,"progression").length,1);
 assert.equal(observePresentation(second,structuredClone(b),{...options,now:200}),second);
 const back=observePresentation(second,{...state(3),phase:"target"} as MatchState,options);
 assert.equal(back.transition.progressionReset,true);
 const again=observePresentation(back,{...b,version:4},options);
 assert.equal(again.transition.progressionReset,true);
 assert.equal(eventsOf(again.transition,"progression").length,0);
 const perspective=observePresentation(again,{...b,version:4},{...options,viewerId:"q"});
 assert.equal(perspective.transition.continuity,"baseline");
 assert.equal(perspective.transition.events.length,0);
});
test("coin and result descriptors distinguish static baselines from new events",()=>{
 const a=state(),b={...state(2),phase:"power",pendingCoinFlip:{id:"flip-1",result:"heads",createdAt:100,resolveAt:2300}} as unknown as MatchState;
 const observed=observePresentation(observePresentation(null,a,options),b,options);
 const coin=observed.transition.coin!;
 assert.ok(coin);assert.equal(eventsOf(observed.transition,"coin-flip")[0]?.id,coin.id);
 assert.equal(coinDefinition.plan(coin,{reduced:false,elapsed:100})?.duration,2100);
 assert.deepEqual(coinDefinition.plan(coin,{reduced:false,elapsed:100})?.cues?.map(c=>[c.at,c.sound]),[[coinTimeline(2200).intro-100,"coin-toss"],[coinTimeline(2200).impact-100,"coin-land"]]);
 assert.deepEqual(coinDefinition.plan(coin,{reduced:false,elapsed:1600})?.cues,[]);
 assert.equal(coinDefinition.plan(coin,{reduced:false})?.focus,"standard");
 assert.equal(coinDefinition.plan(coin,{reduced:false})?.blocking,true);
 assert.equal(coinDefinition.plan(coin,{reduced:false,elapsed:2200}),null);
 const ack=observePresentation(observed,{...b,version:3},options);
 assert.equal(ack.transition.coin,coin);assert.equal(eventsOf(ack.transition,"coin-flip").length,0);
 assert.equal(resolve(null,b).coin?.id,coin.id);assert.equal(resolve(null,b).events.length,0);
 const result={...state(4),phase:"result",winner:"p",resultReason:"Dragonoid Maximus's alternate win condition",series:{p:1,q:0}} as MatchState;
 const ended=observePresentation(ack,result,options),event=ended.transition.gameEnded!;
 assert.equal(eventsOf(ended.transition,"game-ended")[0]?.id,event.id);
 assert.equal(resultHoldDefinition.plan(event,{reduced:false})?.duration,450);
 assert.equal(resultHoldDefinition.plan(event,{reduced:true}),null);
 assert.equal(resultRecoveryDefinition.plan(ended.transition.alternateWin!,{reduced:false})?.duration,5500);
 assert.equal(resolve(null,result).gameEnded?.id,event.id);
 assert.equal(resolve(null,result).events.length,0);
});
test("Batch terminal event carries only safe rendering fields and exact status",()=>{
 const a=state(),b=state(2);
 const hidden={...card("private-card"),catalogId:"hidden",name:"private-name",art:"/assets/cards/card-back.png"};
 a.batch=[{id:"hidden-effect",controllerId:"p",card:hidden,kind:"trigger",choices:{target:"private-answer"},createdByEventId:"game-start:1"}] as unknown as MatchState["batch"];
 b.log=[{id:"terminal",at:100,kind:"game",message:"private-log",interaction:{effectId:"hidden-effect",source:hidden,targets:[],status:"negated"}}];
 const event=eventsOf(resolve(a,b),"batch-terminal")[0];assert.ok(event);
 assert.equal(event.payload.status,"negated");assert.equal(event.payload.public,false);
 assert.equal(event.payload.departure.effect.card.catalogId,"hidden");
 assert.doesNotMatch(JSON.stringify(event),/private-card|private-name|private-answer|private-log/);
 assert.equal(batchTerminalDefinition.plan(event,{reduced:false})?.duration,420);
 assert.equal(batchTerminalDefinition.plan(event,{reduced:true})?.duration,100);
 assert.deepEqual(eventsOf(resolve(a,{...b,log:[]}),"batch-terminal"),[]);
});
test("damage completion and forward progression use definitions rather than renderer timers",()=>{
 const a={...state(),phase:"damage",pendingLoser:"q",pendingDamage:1} as MatchState;
 const b={...state(2),phase:"retract",pendingDamage:0,pendingLoser:""} as MatchState;
 const transition=resolve(a,b),completion=eventsOf(transition,"damage-completed")[0];
 assert.ok(completion);assert.equal(completion.payload.ownerId,"q");
 assert.equal(damageCompletionDefinition.plan(completion,{reduced:false})?.duration,400);
 const progression=eventsOf(transition,"progression")[0];
 assert.ok(progression);assert.equal(progressionDefinition("hud").plan(progression,{reduced:false})?.duration,450);
 assert.equal(progressionDefinition("hud").plan(progression,{reduced:true}),null);
 assert.equal(tieBreakTimeline("equal",400,false,true,Infinity,true).end,1650);
});
test("specialised gameplay presenters no longer initiate independent tasks or infer duplicate transitions",()=>{
 const read=(name:string)=>readFileSync(new URL("../components/gameplay/"+name,import.meta.url),"utf8");
 for(const [name,definition] of [
   ["BakuCorePresentation.tsx","rollDefinition"],["CoinFlipLayer.tsx","coinDefinition"],
   ["TieBreakLayer.tsx","tieBreakDefinition"],["DamageIndicator.tsx","armorDefinition"],
   ["BatchPresentation.tsx","batchTerminalDefinition"],["PhaseTransitionLayer.tsx","progressionDefinition"],
   ["TurnProgressTracker.tsx","placementProgressDefinition"],["MatchStateCoordinator.tsx","resultHoldDefinition"],
 ]){
   const source=read(name);assert.ok(source.includes(definition),name);
   assert.ok(source.includes("dispatchPresentation"),name);assert.doesNotMatch(source,/runtime\.schedule\(/,name);
 }
 assert.doesNotMatch(read("TieBreakLayer.tsx"),/tieBreakView\(|tieBreakAdjacent/);
 assert.doesNotMatch(read("DamageIndicator.tsx"),/armorReduction\(|damageAdjacent/);
 assert.doesNotMatch(read("BatchPresentation.tsx"),/batchDepartures\(/);
 assert.doesNotMatch(read("PhaseTransitionLayer.tsx"),/observeProgress|ProgressObservation/);
 assert.doesNotMatch(read("CardDragInteractionLayer.module.css"),/data-returning|drag-return-ms/);
});

test("rolling and setup progress definitions retain approved durations, resources and reduced-motion behavior",()=>{
 const a=state(),b=state(2);
 b.phase="power";
 b.rolls=Object.fromEntries(["p","q"].map(id=>[id,{playerId:id,bakuganId:id+"-bakugan",result:"open-no-core",cores:[],accuracyRoll:10,deviationRoll:0,doubleRoll:0,secondCoreRoll:0}])) as unknown as MatchState["rolls"];
 const transition=resolve(a,b),roll=eventsOf(transition,"roll-resolved")[0];
 assert.ok(roll);assert.equal(roll.payload.cells.length,0);
 assert.equal(rollDefinition.plan(roll,{reduced:false})?.duration,5517);
 assert.deepEqual(rollDefinition.plan(roll,{reduced:false})?.cues?.map(c=>[c.at,c.sound]),[[200,"roll"],[833,"roll-miss"],[1050,"roll-result"]]);
 assert.deepEqual(rollDefinition.plan(roll,{reduced:true})?.cues?.map(c=>[c.at,c.sound]),[[0,"roll-result"]]);
 assert.equal(rollDefinition.plan(roll,{reduced:true})?.duration,4000);
 assert.equal(rollDefinition.plan(roll,{reduced:false,elapsed:100})?.duration,5417);
 assert.equal(rollDefinition.plan(roll,{reduced:false})?.blocking,true);
  const double={...roll,payload:{...roll.payload,cells:["a","b"],contacts:[{playerId:"p",beat:"primary" as const,kind:"capture" as const,cell:"a"},{playerId:"p",beat:"secondary" as const,kind:"capture" as const,cell:"b"}]}};
  assert.equal(rollDefinition.plan(double,{reduced:false})?.duration,6267);
   assert.deepEqual(rollDefinition.plan(double,{reduced:false})?.cues?.filter(c=>c.sound==="roll-contact").map(c=>c.key),["roll-contact:primary","roll-contact:secondary"]);
  assert.deepEqual(rollDefinition.plan(double,{reduced:false})?.cues?.map(c=>[c.at,c.sound]),[[200,"roll"],[833,"roll-contact"],[1000,"roll-contact"],[1217,"roll-result"],[5517,"core-transfer"],[6134,"core-land"]]);
  assert.deepEqual(rollDefinition.plan(double,{reduced:false,elapsed:5517})?.cues?.map(c=>[c.at,c.sound]),[[0,"core-transfer"],[617,"core-land"]]);
 assert.equal(resolve(null,b).roll?.id,roll.id);
 assert.equal(resolve(null,b).events.length,0);
 assert.equal(eventsOf(resolve(b,{...b,version:3}),"roll-resolved").length,0);
 const setup={...state(2),phase:"placement"} as MatchState;
 const progress=eventsOf(resolve(a,setup),"placement-progress")[0];
 assert.ok(progress);assert.equal(progress.payload.placed,0);
 assert.equal(placementProgressDefinition.plan(progress,{reduced:false})?.duration,180);
 assert.equal(placementProgressDefinition.plan(progress,{reduced:true}),null);
});

test("a public shuffle counter signals exactly one deck without inspecting private order",()=>{
 const a=state(),b=state(2);
 b.players[0].deckCards.reverse();
 assert.deepEqual(eventsOf(resolve(a,b),"deck-shuffled"),[]);
 b.players[1].deckShuffles=1;
 const [event]=eventsOf(resolve(a,b),"deck-shuffled");
 assert.deepEqual(event.payload,{playerId:"q"});
 assert.deepEqual(eventsOf(resolve(b,b),"deck-shuffled"),[]);
 assert.deepEqual(eventsOf(resolve(null,b),"deck-shuffled"),[]);
 b.version=4;
 assert.deepEqual(eventsOf(resolve(a,b),"deck-shuffled"),[]);
});

test("witnessed roll survives coalesced state versions without replaying unrelated events",()=>{
 const before=state(40);
 const resolved=state(41);
 resolved.phase="power";
 const outcome=(id:string):RollOutcome=>({playerId:id,bakuganId:id+"-bakugan",target:"h3-3",resolvedTarget:"h3-3",result:"open-no-core",cores:[],accuracyRoll:10,deviationRoll:0,doubleRoll:0,secondCoreRoll:0,doubleCore:false,path:[],note:""});
 resolved.rolls=Object.fromEntries(["p","q"].map(id=>[id,outcome(id)]));
 const witnessed=resolve(before,resolved).roll!;
 assert.ok(witnessed);
 const later={...resolved,version:43};
 assert.equal(presentationContinuity(before,later),"discontinuous");
 assert.equal(eventsOf(resolve(before,later),"roll-resolved").length,0);
 const accepted=resolvePresentationTransition(before,later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]});
 assert.deepEqual(eventsOf(accepted,"roll-resolved").map(event=>event.id),[witnessed.id]);
 assert.equal(accepted.continuity,"discontinuous");
 assert.deepEqual(accepted.events.filter(event=>event.kind!=="roll-resolved"),[]);
 const observed=observePresentation(observePresentation(null,before,options),later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]});
 assert.deepEqual(eventsOf(observed.transition,"roll-resolved").map(event=>event.id),[witnessed.id]);
 const acknowledgement=observePresentation(observed,{...later,version:44},options);
 assert.equal(acknowledgement.transition.roll,observed.transition.roll);
 assert.deepEqual(eventsOf(acknowledgement.transition,"roll-resolved"),[]);
 // A first-render baseline may contain a locally witnessed first roll.
 // It must animate rather than treating the resolved snapshot as old history.
 assert.deepEqual(eventsOf(resolvePresentationTransition(null,later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]}),"roll-resolved").map(event=>event.id),[witnessed.id]);
 assert.deepEqual(eventsOf(resolvePresentationTransition(null,later,options),"roll-resolved"),[]);
 assert.deepEqual(eventsOf(resolvePresentationTransition(null,later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:later.version+1,signature:witnessed.payload.signature}]}),"roll-resolved"),[]);
 const firstFrame=observePresentation(null,later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]});
 assert.deepEqual(eventsOf(firstFrame.transition,"roll-resolved").map(event=>event.id),[witnessed.id]);
 assert.equal(observePresentation(firstFrame,later,options),firstFrame);
 assert.deepEqual(eventsOf(resolvePresentationTransition(before,later,{...options,mode:"replay",rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]}),"roll-resolved"),[]);
 assert.deepEqual(eventsOf(resolvePresentationTransition({...resolved,version:42},later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]}),"roll-resolved"),[]);
 assert.deepEqual(eventsOf(resolvePresentationTransition({...before,gameNumber:2},later,{...options,rollWitnesses:[{matchId:witnessed.matchId,gameNumber:witnessed.gameNumber,version:witnessed.version,signature:witnessed.payload.signature}]}),"roll-resolved"),[]);
});
