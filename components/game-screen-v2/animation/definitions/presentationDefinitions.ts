import type {MotionRuntime,MotionTask,PresentationCancel} from "../core/motionRuntime";
import {cardResourceKey} from "../core/resourceKeys";
import {alternateWinDefinitions} from "../../alternateWinPresentation";
import type {PresentationEvent,PresentationEventKind} from "../events/presentationEvents";

type Renderer=Pick<MotionTask,"acquire"|"onFrame"|"onSettle">;
export type PresentationPlan=Omit<MotionTask,keyof Renderer>;
export type PresentationOptions={reduced:boolean};
export type PresentationDefinition<K extends PresentationEventKind>={
  readonly event:K;
  plan(event:PresentationEvent<K>,options:PresentationOptions):PresentationPlan|null;
};
export const cardMovementDefinition:PresentationDefinition<"card-movement">={
  event:"card-movement",
  plan:({payload:{movement}},options)=>options.reduced?null:{
    id:movement.id,resource:movement.resource,duration:movement.duration+movement.delay,policy:"parallel",
  },
};
export const alternateWinDefinition:PresentationDefinition<"alternate-win">={
  event:"alternate-win",
  plan:(event,{reduced})=>{
    const definition=alternateWinDefinitions.find(d=>d.id===event.payload.definitionId);
    if(!definition)return null;
    return {id:"alternate-win:"+event.id,resource:"gameplay:alternate-win",resources:event.payload.cards.flatMap(c=>c.card?[cardResourceKey(event.matchId,c.card.id)]:[]),policy:"replace",duration:reduced?definition.reducedDuration:definition.duration,essential:true,blocking:true};
  },
};
/** Typed dispatch is a direct function call, not a second scheduler or bus.
 * Geometry and renderer callbacks stay with the visual consumer. */
export function dispatchPresentation<K extends PresentationEventKind>(runtime:MotionRuntime,definition:PresentationDefinition<K>,event:PresentationEvent<K>,options:PresentationOptions,renderer:Renderer):PresentationCancel{
  if(definition.event!==event.kind){renderer.onSettle?.("failed");return ()=>{};}
  const plan=definition.plan(event,options);
  if(!plan){renderer.onSettle?.("cancelled");return ()=>{};}
  return runtime.schedule({...plan,...renderer});
}
