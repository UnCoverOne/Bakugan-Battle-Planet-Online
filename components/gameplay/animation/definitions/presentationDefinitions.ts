import type {MotionRuntime,MotionTask,PresentationCancel} from "../core/motionRuntime";
import type {CardMovement} from "../events/cardMovement";
import {CORE_PLACEMENT_MOTION} from "../../corePlacementState";
import type {CorePlacementMovement} from "../../corePlacementMovements";
import {cardResourceKey,coreCellResourceKey} from "../core/resourceKeys";
import {alternateWinDefinitions} from "../../alternateWinPresentation";
import {ROLL_TARGET_MS,rollPresentationDuration} from "../../bakuCorePresentationState";
import {DROP_MOTION,DROP_IMPACT_AT,DROP_RESULT_AT,rollHasSecondaryContact,rollContactKind,rollContactAt,rollResultAt,rollResultDuration,ROLL_MOTION} from "../../rollMagneticMotion";
import {FOCUS_FADE_OUT_MS} from "../../gameplayFocusState";
import {DAMAGE_PRESENTATION_TIMING as DAMAGE} from "../../damagePresentationState";
import {PROGRESSION_TIMING as PROGRESSION,PROGRESSION_RESOURCES,announcementPlan} from "../../progressionPresentationState";
import {TIE_BREAK_MOTION as TIE} from "../../tieBreakPresentationState";
import {coinTimeline} from "../../../../lib/coinTiming";
import type {SoundName,TimedCue} from "../../../application/audio/soundLibrary";
import {cardMovementSound,coreMovementSound} from "./soundCues";
import type {PresentationEvent,PresentationEventKind} from "../events/presentationEvents";

type Renderer=Pick<MotionTask,"acquire"|"onFrame"|"onSettle">;
export type PresentationPlan=Omit<MotionTask,keyof Renderer>&{focusReleaseBeforeEnd?:number};
export type PresentationOptions={reduced:boolean;elapsed?:number;attemptId?:string;audio?:boolean};
export type PresentationDefinition<K extends PresentationEventKind>={
  readonly event:K;
  plan(event:PresentationEvent<K>,options:PresentationOptions):PresentationPlan|null;
};
const CARD_MOVEMENT_MS={draw:400,energize:400,play:350,discard:300,damage:500,hero:400,evo:450,gear:350,recover:400,recycle:350} as const;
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
/** Absolute milestones are rebased only for a live resumed sequence; past cues
 * are discarded, not replayed. A paused replay uses the same logical clock. */
function remainingCues(cues:readonly TimedCue[],elapsed:number,duration:number,openingGrace=0){
  return cues.filter(cue=>(cue.at>=elapsed||cue.at===0&&elapsed<=openingGrace)&&cue.at<elapsed+duration)
    .map(cue=>({...cue,key:cue.key??cue.sound,at:Math.max(0,cue.at-elapsed)}));
}
const cue=(sound:SoundName|null,at=0):TimedCue[]=>sound?[{at,sound}]:[];
export const cardMovementDefinition:PresentationDefinition<"card-movement">={
  event:"card-movement",
  plan:({payload:{movement}},options)=>{
    if(options.reduced)return null;
    const {duration,delay}=cardMovementTiming(movement);
    return {id:movement.id,resource:movement.resource,duration:duration+delay,policy:"parallel",cues:cue(cardMovementSound(movement),delay+Math.round(duration*.72))};
  },
};
export function coreMovementTiming(movement:CorePlacementMovement){
  const travel=movement.kind==="transfer"?(movement.from.kind==="held"&&movement.to.kind==="held"?350:400):movement.kind==="place"?CORE_PLACEMENT_MOTION.place:CORE_PLACEMENT_MOTION.release;
  return {travel,duration:travel+(movement.kind==="place"?CORE_PLACEMENT_MOTION.land:0)};
}
export const coreMovementDefinition:PresentationDefinition<"core-movement">={
  event:"core-movement",
  plan:({payload:{movement}},options)=>options.reduced?null:{
    id:movement.id,resource:movement.resource,resources:[coreCellResourceKey(movement.kind==="release"?movement.from.key:movement.to.key)],policy:"parallel",duration:coreMovementTiming(movement).duration,cues:cue(coreMovementSound(movement),Math.max(0,coreMovementTiming(movement).travel-45)),
  },
};
export const alternateWinDefinition:PresentationDefinition<"alternate-win">={
  event:"alternate-win",
  plan:(event,{reduced})=>{
    const definition=alternateWinDefinitions.find(d=>d.id===event.payload.definitionId);
    if(!definition)return null;
    return {id:"alternate-win:"+event.id,resource:"gameplay:alternate-win",resources:event.payload.cards.flatMap(c=>c.cardId?[cardResourceKey(event.matchId,c.cardId)]:[]),policy:"replace",duration:reduced?definition.reducedDuration:definition.duration,essential:true,blocking:true,focus:"strong",focusReleaseBeforeEnd:reduced?0:200,cues:reduced?[{at:0,sound:"alternate-victory",key:"alternate-victory"}]:definition.cues.map(cue=>({...cue,key:cue.key??cue.sound}))};
  },
};
export const TARGET_OBSERVATION_MS=650;
export const targetObservationDefinition:PresentationDefinition<"targets-observed">={
  event:"targets-observed",
  plan:event=>({id:event.id,resource:"gameplay:target-observation",duration:TARGET_OBSERVATION_MS,policy:"replace"}),
};
/** Specialised definitions own scheduling policy; renderers own only poses and geometry. */
export const rollDefinition:PresentationDefinition<"roll-resolved">={
  event:"roll-resolved",
  plan:(event,{reduced,elapsed=0})=>{
    const contacts=event.payload.contacts??[],secondary=rollHasSecondaryContact(contacts),hasTransfer=event.payload.cells.length>0,drop=Boolean(event.payload.drop);
    const duration=rollPresentationDuration(event.payload.cells,reduced,secondary,drop)-elapsed;
    const resultAt=reduced?0:drop?DROP_RESULT_AT:rollResultAt(secondary),transferAt=resultAt+(drop&&!reduced?DROP_MOTION.result:rollResultDuration(hasTransfer,reduced));
    const cues:TimedCue[]=reduced?cue("roll-result",0):[...cue("roll",drop?DROP_MOTION.target+DROP_MOTION.anticipation:ROLL_TARGET_MS)];
    if(!reduced){
      for(const beat of ["primary","secondary"] as const){
        const kind=rollContactKind(contacts,beat);
        if(kind)cues.push({sound:kind==="miss"?"roll-miss":kind==="collision"?"roll-collision":"roll-contact",at:drop?DROP_IMPACT_AT+(beat==="secondary"?DROP_MOTION.freeze:0):rollContactAt(beat),key:"roll-contact:"+beat});
      }
      cues.push(...cue("roll-result",resultAt));
      if(hasTransfer)cues.push(...cue("core-transfer",transferAt),...cue("core-land",transferAt+ROLL_MOTION.transferLift+ROLL_MOTION.transferTravel));
    }
    return duration>0?{id:event.id,resource:"battle:roll",resources:event.payload.resources,policy:"replace",duration,essential:true,protected:true,blocking:true,cues:remainingCues(cues,elapsed,duration)}:null;
  },
};
export const coinDefinition:PresentationDefinition<"coin-flip">={
  event:"coin-flip",
  plan:(event,{reduced,elapsed=0})=>{
    const duration=event.payload.duration-elapsed;
    return duration>0?{id:event.id,resource:"gameplay:coin-flip",policy:"replace",duration,essential:true,blocking:true,focus:"standard",focusReleaseBeforeEnd:reduced?0:FOCUS_FADE_OUT_MS,cues:remainingCues(reduced?cue("coin-land"): [...cue("coin-toss",coinTimeline(event.payload.duration).intro),...cue("coin-land",coinTimeline(event.payload.duration).impact)],elapsed,duration,180)}:null;
  },
};
export function tieBreakTimeline(outcome:"waiting"|"equal"|"resolved",arrival:number,announce:boolean,animate:boolean,remaining:number,adjacent:boolean){
  const hold=TIE.emphasis+(outcome==="equal"?TIE.equalHold:TIE.victorHold);
  const ideal=outcome==="waiting"?Math.max(arrival>0?arrival+TIE.cost:0,announce?TIE.announcement:0):arrival+hold+(animate?TIE.departure:0);
  const end=outcome==="resolved"&&!adjacent&&Number.isFinite(remaining)?remaining:Math.min(ideal,remaining);
  const depart=outcome==="waiting"?Infinity:Math.max(0,end-(animate?TIE.departure:0));
  return {end,depart,arrival:Math.min(arrival,depart)};
}
export function tieBreakDefinition(duration:number,arrival=0):PresentationDefinition<"tie-break">{
  return {event:"tie-break",plan:(event,{reduced})=>{
    const sound=event.payload.outcome==="equal"?"tie-equal":event.payload.outcome==="resolved"?"tie-victor":event.payload.cardIds.length?"tie-reveal":null;
    return duration>0?{id:event.id,resource:"gameplay:tie-break",policy:"replace",duration,essential:true,blocking:true,cues:cue(sound,reduced?0:Math.min(arrival,Math.max(0,duration-40)))}:null;
  }};
}
export function tieBreakSceneDefinition(id:string):PresentationDefinition<"tie-break">{
  return {event:"tie-break",plan:event=>({id,resource:"gameplay:tie-break:scene",resources:event.payload.cardIds.map(cardId=>cardResourceKey(event.matchId,cardId)),duration:null,essential:true,policy:"replace"})};
}
const ARMOR_DURATION=DAMAGE.armorEnter+DAMAGE.armorHold+DAMAGE.armorExit;
export const armorDefinition:PresentationDefinition<"armor-applied">={
  event:"armor-applied",plan:event=>({id:event.id,resource:"damage:armor",duration:ARMOR_DURATION,policy:"replace",cues:cue("armor")}),
};
export const damageCompletionDefinition:PresentationDefinition<"damage-completed">={
  event:"damage-completed",plan:event=>({id:event.id,resource:"damage:completion",duration:event.payload.armor?ARMOR_DURATION:DAMAGE.complete,policy:"replace",cues:event.payload.armor?[]:cue("damage-complete")}),
};
export const BATCH_LAYOUT_MS=180;
export const batchTerminalDefinition:PresentationDefinition<"batch-terminal">={
  event:"batch-terminal",plan:(event,{reduced})=>({id:event.id,resource:"batch-exit:"+event.matchId+":"+event.gameNumber+":"+event.payload.effectId,duration:reduced?100:420,policy:"replace",cues:event.payload.public?cue(event.payload.status==="negated"?"batch-negated":"batch-resolved"):[]}),
};
type ProgressionChannel=keyof typeof PROGRESSION_RESOURCES;
export function progressionDefinition(channel:ProgressionChannel,from=0,wait=0):PresentationDefinition<"progression">{
  return {event:"progression",plan:(event,{reduced})=>{
    const scope=event.payload.transition.scope;
    if(channel==="hud"&&reduced||channel==="announcement"&&scope==="step")return null;
    const announcement=channel==="announcement"&&scope!=="step"?announcementPlan(scope,from,reduced):null;
    const duration=announcement?announcement.wait+announcement.duration:channel==="hud"?PROGRESSION.consolidate+PROGRESSION.hud:wait+PROGRESSION.acquire+PROGRESSION.targetHold+PROGRESSION.release;
    return {id:event.id+":"+channel,resource:PROGRESSION_RESOURCES[channel],duration,policy:"replace",cues:channel==="announcement"?cue("phase",announcement?.wait??0):[]};
  }};
}
export const placementProgressDefinition:PresentationDefinition<"placement-progress">={
  event:"placement-progress",plan:(event,{reduced})=>reduced?null:{id:event.id,resource:"placement:progress",duration:CORE_PLACEMENT_MOTION.progress,policy:"replace"},
};
export const resultHoldDefinition:PresentationDefinition<"game-ended">={
  event:"game-ended",plan:(event,{reduced})=>reduced?null:{id:event.id+":hold",resource:"gameplay:result-hold",duration:450,policy:"replace"},
};
export const resultRecoveryDefinition:PresentationDefinition<"alternate-win">={
  event:"alternate-win",plan:event=>({id:event.id+":recovery",resource:"gameplay:result-recovery",duration:(alternateWinDefinitions.find(d=>d.id===event.payload.definitionId)?.duration??4000)+1500,essential:true,policy:"replace"}),
};
/** Typed dispatch is a direct function call, not a second scheduler or bus.
 * Geometry and renderer callbacks stay with the visual consumer. */
export function dispatchPresentation<K extends PresentationEventKind>(runtime:MotionRuntime,definition:PresentationDefinition<K>,event:PresentationEvent<NoInfer<K>>,options:PresentationOptions,renderer:Renderer):PresentationCancel{
  if(definition.event!==event.kind){renderer.onSettle?.("failed");return ()=>{};}
  let plan:PresentationPlan|null;
  try{plan=definition.plan(event,options);}catch{renderer.onSettle?.("failed");return ()=>{};}
  if(!plan){renderer.onSettle?.("cancelled");return ()=>{};}
  const {focusReleaseBeforeEnd=0,focus,...task}=plan;
  const cueKey=task.id;
  if(options.attemptId)task.id=options.attemptId;
  task.cueKey=cueKey;
  if(options.audio===false)task.cues=[];
  if(!focus||!focusReleaseBeforeEnd||task.duration===null)return runtime.schedule({...task,focus,...renderer});
  const releaseAt=Math.max(0,task.duration-focusReleaseBeforeEnd),duration=task.duration;
  let releaseFocus:(()=>void)|undefined;
  return runtime.schedule({...task,acquire:scope=>{
    releaseFocus=scope.focus(focus);return renderer.acquire?.(scope);
  },onFrame:progress=>{if(progress*duration>=releaseAt){releaseFocus?.();releaseFocus=undefined;}renderer.onFrame(progress);},onSettle:renderer.onSettle});
}
