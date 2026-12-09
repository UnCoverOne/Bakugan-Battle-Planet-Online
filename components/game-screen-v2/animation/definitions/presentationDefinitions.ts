import type {MotionRuntime,MotionTask,PresentationCancel} from "../core/motionRuntime";
import type {CardMovement} from "../events/cardMovement";
import {CORE_PLACEMENT_MOTION} from "../../corePlacementState";
import type {CorePlacementMovement} from "../../corePlacementMovements";
import {cardResourceKey,coreCellResourceKey} from "../core/resourceKeys";
import {alternateWinDefinitions} from "../../alternateWinPresentation";
import type {PresentationEvent,PresentationEventKind} from "../events/presentationEvents";

type Renderer=Pick<MotionTask,"acquire"|"onFrame"|"onSettle">;
export type PresentationPlan=Omit<MotionTask,keyof Renderer>&{focusReleaseBeforeEnd?:number};
export type PresentationOptions={reduced:boolean};
export type PresentationDefinition<K extends PresentationEventKind>={
  readonly event:K;
  plan(event:PresentationEvent<K>,options:PresentationOptions):PresentationPlan|null;
};
const CARD_MOVEMENT_MS={draw:450,energize:400,play:350,discard:300,damage:500,hero:400,evo:450,gear:350,recover:400,recycle:350} as const;
/** Presentation timing is deliberately absent from the semantic movement. */
export function cardMovementTiming(movement:CardMovement){
  if(movement.kind==="rotation")return {duration:movement.charged?220:180,delay:movement.charged?Math.min(movement.staggerIndex,5)*35:0};
  const {from,to}=movement;
  const duration=to.zone==="energy"?CARD_MOVEMENT_MS.energize:to.zone==="batch"?CARD_MOVEMENT_MS.play:
    to.zone==="hand"?(from.zone==="deck"?CARD_MOVEMENT_MS.draw:CARD_MOVEMENT_MS.recover):
    to.zone==="discard"?(from.zone==="deck"?CARD_MOVEMENT_MS.damage:CARD_MOVEMENT_MS.discard):
    to.zone==="hero"?CARD_MOVEMENT_MS.hero:to.zone==="evo"?CARD_MOVEMENT_MS.evo:to.zone==="gear"?CARD_MOVEMENT_MS.gear:CARD_MOVEMENT_MS.recycle;
  return {duration,delay:Math.min(movement.staggerIndex,5)*65};
}
export const cardMovementDefinition:PresentationDefinition<"card-movement">={
  event:"card-movement",
  plan:({payload:{movement}},options)=>{
    if(options.reduced)return null;
    const {duration,delay}=cardMovementTiming(movement);
    return {id:movement.id,resource:movement.resource,duration:duration+delay,policy:"parallel"};
  },
};
export function coreMovementTiming(movement:CorePlacementMovement){
  const travel=movement.kind==="place"?CORE_PLACEMENT_MOTION.place:CORE_PLACEMENT_MOTION.release;
  return {travel,duration:travel+(movement.kind==="place"?CORE_PLACEMENT_MOTION.land:0)};
}
export const coreMovementDefinition:PresentationDefinition<"core-movement">={
  event:"core-movement",
  plan:({payload:{movement}},options)=>options.reduced?null:{
    id:movement.id,resource:movement.resource,resources:[coreCellResourceKey(movement.kind==="release"?movement.from.key:movement.to.key)],policy:"parallel",duration:coreMovementTiming(movement).duration,
  },
};
export const alternateWinDefinition:PresentationDefinition<"alternate-win">={
  event:"alternate-win",
  plan:(event,{reduced})=>{
    const definition=alternateWinDefinitions.find(d=>d.id===event.payload.definitionId);
    if(!definition)return null;
    return {id:"alternate-win:"+event.id,resource:"gameplay:alternate-win",resources:event.payload.cards.flatMap(c=>c.cardId?[cardResourceKey(event.matchId,c.cardId)]:[]),policy:"replace",duration:reduced?definition.reducedDuration:definition.duration,essential:true,blocking:true,focus:"strong",focusReleaseBeforeEnd:reduced?0:200};
  },
};
export const targetObservationDefinition:PresentationDefinition<"targets-observed">={
  event:"targets-observed",
  plan:event=>({id:event.id,resource:"gameplay:target-observation",duration:650,policy:"replace"}),
};
/** Typed dispatch is a direct function call, not a second scheduler or bus.
 * Geometry and renderer callbacks stay with the visual consumer. */
export function dispatchPresentation<K extends PresentationEventKind>(runtime:MotionRuntime,definition:PresentationDefinition<K>,event:PresentationEvent<NoInfer<K>>,options:PresentationOptions,renderer:Renderer):PresentationCancel{
  if(definition.event!==event.kind){renderer.onSettle?.("failed");return ()=>{};}
  let plan:PresentationPlan|null;
  try{plan=definition.plan(event,options);}catch{renderer.onSettle?.("failed");return ()=>{};}
  if(!plan){renderer.onSettle?.("cancelled");return ()=>{};}
  const {focusReleaseBeforeEnd=0,focus,...task}=plan;
  if(!focus||!focusReleaseBeforeEnd||task.duration===null)return runtime.schedule({...task,focus,...renderer});
  const releaseAt=Math.max(0,task.duration-focusReleaseBeforeEnd),duration=task.duration;
  let releaseFocus:(()=>void)|undefined;
  return runtime.schedule({...task,acquire:scope=>{
    releaseFocus=scope.focus(focus);return renderer.acquire?.(scope);
  },onFrame:progress=>{if(progress*duration>=releaseAt){releaseFocus?.();releaseFocus=undefined;}renderer.onFrame(progress);},onSettle:renderer.onSettle});
}
