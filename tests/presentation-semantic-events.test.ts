import assert from "node:assert/strict";
import test from "node:test";
import type {GameCard,MatchState} from "../lib/game";
import type {PublicGameEvent} from "../lib/engine/projection";
import {presentationContinuity} from "../components/game-screen-v2/presentationContinuity";
import {eventsOf,resolvePresentationTransition} from "../components/game-screen-v2/animation/events/presentationEvents";
import {alternateWinDefinition,cardMovementDefinition,cardMovementTiming,dispatchPresentation} from "../components/game-screen-v2/animation/definitions/presentationDefinitions";
import {semanticSoundCues} from "../components/game-screen-v2/animation/definitions/soundCues";
import {MotionRuntime,type MotionDriver} from "../components/game-screen-v2/animation/core/motionRuntime";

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
 assert.equal(cardMovementTiming(event.payload.movement).duration,450);
 assert.equal(cardMovementDefinition.plan(event,{reduced:true}),null);
 assert.deepEqual(semanticSoundCues(live),["draw"]);
 assert.deepEqual(resolve(a,b),live);
});
test("projected evidence cannot supply concealed artwork or arbitrary engine data",()=>{
 const a=state(),b=structuredClone(a);a.players[1].deckCards=[];b.players[1].deckCards=[];
 b.version=2;b.players[1].deck--;b.players[1].hand=[{...card("hidden-hand-0"),catalogId:"hidden",art:"/assets/card-back.png"}];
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
 assert.deepEqual(semanticSoundCues(transition),[]);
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
