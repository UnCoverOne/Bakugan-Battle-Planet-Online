import type {RollOutcome} from "../../lib/game";
import type {CoreTransferGeometry} from "./animation/geometry/coreAnchors";
import type {RollPresentationPhase} from "./bakuCorePresentationState";

/** Approved Magnetic Impact choreography, in real milliseconds at 1x.
 * Every visual pose is derived from the shared presentation clock. */
export const ROLL_MOTION = {
  target:200, primaryTravel:633, secondaryTravel:167, contactToResult:217,
  trailFade:1000, impact:717, flash:225, coreReaction:333,
  resultReveal:300, resultHold:4000, resultExit:167, dismissGuard:250,
  transferLift:117, transferTravel:500, transferSnap:133,
  scrimPeak:.16, scrimReduced:.08, scrimRelease:1500,
} as const;
export const DROP_MOTION = {target:350, anticipation:700, descent:490, freeze:140, shockwave:540, settle:250, result:800, transfer:580} as const;
export const DROP_IMPACT_AT = DROP_MOTION.target + DROP_MOTION.anticipation + DROP_MOTION.descent;
export const DROP_RESULT_AT = DROP_IMPACT_AT + DROP_MOTION.freeze + DROP_MOTION.shockwave + DROP_MOTION.settle;
export const ROLL_PRIMARY_CONTACT_AT = ROLL_MOTION.target + ROLL_MOTION.primaryTravel;
export const ROLL_SECONDARY_CONTACT_AT = ROLL_PRIMARY_CONTACT_AT + ROLL_MOTION.secondaryTravel;
export const ROLL_TRANSFER_MS = ROLL_MOTION.transferLift + ROLL_MOTION.transferTravel + ROLL_MOTION.transferSnap;
export function rollTraceDuration(secondary=false) {
  return ROLL_MOTION.primaryTravel + ROLL_MOTION.contactToResult + (secondary ? ROLL_MOTION.secondaryTravel : 0);
}
export function rollResultAt(secondary=false) {return ROLL_MOTION.target + rollTraceDuration(secondary);}
export function rollResultDuration(hasTransfer:boolean,reduced=false) {
  return ROLL_MOTION.resultHold + (reduced ? 0 : ROLL_MOTION.resultReveal + (hasTransfer ? 0 : ROLL_MOTION.resultExit));
}
export function rollVisualTime(phase:RollPresentationPhase,elapsed:number,secondary=false) {
  return phase==="target"?elapsed:phase==="trace"?ROLL_MOTION.target+elapsed:
    phase==="results"?rollResultAt(secondary)+elapsed:Infinity;
}

export type RollContact = {playerId:string;beat:"primary"|"secondary";kind:"capture"|"collision"|"miss";cell?:string};
export function rollContactAt(beat:RollContact["beat"]) {return beat==="secondary"?ROLL_SECONDARY_CONTACT_AT:ROLL_PRIMARY_CONTACT_AT;}
/** Contested cells produce one shared contact; yielded secondaries never add
 * a capture or extend the recorded trajectory. */
export function rollContactPlan(outcomes:readonly RollOutcome[]):RollContact[] {
  const collisions = new Map<string,RollContact>();
  for (const roll of outcomes) for (const decision of roll.collisionDecisions??[]) {
    const beat=decision.kind==="secondary-yielded"?"secondary":"primary";
    collisions.set(beat+":"+decision.coreCell,{playerId:decision.winnerPlayerId,beat,kind:"collision",cell:decision.coreCell});
  }
  const contacts:RollContact[]=[];
  for(const roll of outcomes) {
    const primaryCollision=(roll.collisionDecisions??[]).some(d=>d.kind==="primary-contested"&&(d.affectedPlayerId===roll.playerId||d.winnerPlayerId===roll.playerId));
    if(!primaryCollision) contacts.push({playerId:roll.playerId,beat:"primary",kind:roll.cores[0]?"capture":"miss",cell:roll.cores[0]});
    if(roll.cores[1]) contacts.push({playerId:roll.playerId,beat:"secondary",kind:"capture",cell:roll.cores[1]});
  }
  return [...contacts,...collisions.values()].sort((a,b)=>rollContactAt(a.beat)-rollContactAt(b.beat));
}
export function rollHasSecondaryContact(contacts:readonly RollContact[]) {return contacts.some(c=>c.beat==="secondary");}
export function rollContactKind(contacts:readonly RollContact[],beat:RollContact["beat"]):RollContact["kind"]|null {
  const same=contacts.filter(c=>c.beat===beat);
  return same.some(c=>c.kind==="collision")?"collision":same.some(c=>c.kind==="capture")?"capture":same.length?"miss":null;
}

export const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
const progress=(t:number,start:number,duration:number)=>clamp01((t-start)/duration);
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const easeOut=(t:number)=>1-Math.pow(1-t,3);

export function rollScrimOpacity(phase:RollPresentationPhase,elapsed:number,reduced=false,secondary=false) {
  if(reduced)return phase==="results"?ROLL_MOTION.scrimReduced:0;
  if(phase==="target")return .08*easeOut(progress(elapsed,0,ROLL_MOTION.target));
  if(phase==="trace")return mix(.08,ROLL_MOTION.scrimPeak,easeOut(progress(elapsed,0,ROLL_MOTION.primaryTravel)));
  if(phase==="results")return ROLL_MOTION.scrimPeak*(1-easeOut(progress(elapsed,0,ROLL_MOTION.scrimRelease+(secondary?ROLL_MOTION.secondaryTravel:0))));
  return 0;
}
export function rollTargetPose(time:number) {
  const intro=easeOut(progress(time,0,ROLL_MOTION.target));
  return {scale:mix(1.65,1,intro),opacity:Math.min(1,progress(time,0,100))*(1-.35*progress(time,ROLL_MOTION.target,ROLL_MOTION.primaryTravel))*(1-progress(time,ROLL_PRIMARY_CONTACT_AT,292))};
}
export function rollImpactPose(time:number,contact:RollContact) {
  const elapsed=time-rollContactAt(contact.beat),p=progress(elapsed,0,ROLL_MOTION.impact);
  const strength=contact.kind==="miss"?.35:contact.kind==="collision"||contact.beat==="secondary"?1.12:1;
  return {active:elapsed>=0&&elapsed<ROLL_MOTION.impact,flash:strength*.8*(1-progress(elapsed,0,ROLL_MOTION.flash)),
    center:strength*(1-progress(elapsed,0,142)),ring:strength*.43*Math.pow(1-p,.8),
    hex:contact.kind==="miss"?0:strength*Math.pow(1-p,.72),rays:contact.kind==="miss"?0:.8*(1-progress(elapsed,33,450)),
    expansion:mix(.75,1.8,easeOut(p)),flashScale:mix(.75,1.3,easeOut(progress(elapsed,0,167)))};
}
export function rollCorePose(time:number,beat:RollContact["beat"],reduced=false) {
  if(reduced)return {revealed:true,lift:0,scale:1};
  const elapsed=time-rollContactAt(beat);
  const lift=elapsed>=0&&elapsed<ROLL_MOTION.coreReaction?Math.sin(progress(elapsed,0,ROLL_MOTION.coreReaction)*Math.PI):0;
  return {revealed:elapsed>=0,lift,scale:1+.14*lift};
}
export function rollPanelPose(phase:RollPresentationPhase,elapsed:number,hasTransfer:boolean,reduced=false,exitFrom=ROLL_MOTION.resultReveal+ROLL_MOTION.resultHold) {
  if(reduced)return {opacity:phase==="results"?1:0,entry:1,outcome:1,accent:0};
  const shownAt=phase==="transfer"?exitFrom:elapsed;
  const entry=easeOut(progress(shownAt,0,ROLL_MOTION.resultReveal));
  const exit=phase==="transfer"?progress(elapsed,0,ROLL_MOTION.resultExit):hasTransfer?0:progress(elapsed,ROLL_MOTION.resultReveal+ROLL_MOTION.resultHold,ROLL_MOTION.resultExit);
  return {opacity:entry*(1-exit),entry,outcome:easeOut(progress(shownAt,50,200)),accent:phase==="transfer"?0:1-progress(elapsed,0,420)};
}
export function rollPanelCorePose(elapsed:number,index:number,reduced=false) {
  const p=progress(elapsed,50+index*167,250);
  if(reduced)return {opacity:1,scale:1};
  const scale=p<.65?mix(.8,1.09,easeOut(p/.65)):mix(1.09,1,(p-.65)/.35);
  return {opacity:easeOut(p),scale};
}

export type RollPoint={x:number;y:number};
type Arc={points:readonly RollPoint[];distances:readonly number[];length:number};
export type RollMagneticPath={primary:Arc;secondary:Arc|null;length:number};
const pointMix=(a:RollPoint,b:RollPoint,t:number):RollPoint=>({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)});
function arc(points:readonly RollPoint[]):Arc {
  const distances=[0];
  for(let i=1;i<points.length;i++)distances.push(distances[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
  return {points,distances,length:distances.at(-1)??0};
}
/** Engine path: start, quadratic control, primary endpoint, optional secondary.
 * Sample once per snapshot; no DOM measurements or new physics. */
export function buildRollMagneticPath(points:readonly RollPoint[]):RollMagneticPath|null {
  if(points.length<2||points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return null;
  const [a,b,c]=points;
  const primary=arc(c?Array.from({length:33},(_,i)=>pointMix(pointMix(a,b,i/32),pointMix(b,c,i/32),i/32)):[a,b]);
  const secondary=points.length>3?arc(points.slice(2)):null;
  const length=primary.length+(secondary?.length??0);
  return length>0.001?{primary,secondary,length}:null;
}
function sampleArc(a:Arc,d:number):RollPoint {
  if(d<=0||a.length===0)return a.points[0];
  if(d>=a.length)return a.points[a.points.length-1];
  let lo=0,hi=a.distances.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(a.distances[mid]<d)lo=mid;else hi=mid;}
  return pointMix(a.points[lo],a.points[hi],(d-a.distances[lo])/Math.max(.0001,a.distances[hi]-a.distances[lo]));
}
function sample(path:RollMagneticPath,d:number):RollPoint {
  return path.secondary&&d>path.primary.length?sampleArc(path.secondary,d-path.primary.length):sampleArc(path.primary,d);
}
export function rollTrajectoryPose(path:RollMagneticPath,time:number) {
  const contactAt=path.secondary?.length?ROLL_SECONDARY_CONTACT_AT:ROLL_PRIMARY_CONTACT_AT;
  const primaryProgress=1-Math.pow(1-progress(time,ROLL_MOTION.target,ROLL_MOTION.primaryTravel),1.25);
  const distance=path.primary.length*primaryProgress+(path.secondary?.length??0)*progress(time,ROLL_PRIMARY_CONTACT_AT,ROLL_MOTION.secondaryTravel);
  const opacity=1-Math.pow(progress(time,contactAt,ROLL_MOTION.trailFade),1.35);
  return {distance,opacity:time>=ROLL_MOTION.target&&distance>.001?opacity:0,tipOpacity:distance>.001?.82*(1-progress(time,contactAt,267)):0};
}
export function rollRibbon(path:RollMagneticPath,distance:number,spread=1) {
  distance=Math.max(0,Math.min(path.length,distance));
  const tailDistance=Math.max(0,distance-Math.max(220,path.length*.92));
  const tail=sample(path,tailDistance),tip=sample(path,distance),left:string[]=[],right:string[]=[];
  for(let i=0;i<=24;i++) {
    const q=i/24,d=mix(tailDistance,distance,q),p=sample(path,d),a=sample(path,Math.max(0,d-1)),b=sample(path,Math.min(path.length,d+1));
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,w=(1.2+6.2*Math.pow(q,.65))*spread;
    left.push((p.x-dy/len*w)+","+(p.y+dx/len*w));right.push((p.x+dy/len*w)+","+(p.y-dx/len*w));
  }
  return {points:left.concat(right.reverse()).join(" "),tail,tip,head:sample(path,Math.max(0,distance-24))};
}
/** Exact measured destination and rotation on the final frame. */
export function rollTransferPose(g:CoreTransferGeometry,elapsed:number) {
  const lift=ROLL_MOTION.transferLift,travel=ROLL_MOTION.transferTravel,snap=ROLL_MOTION.transferSnap;
  const rise=Math.min(18,g.sourceSize*.22);
  if(elapsed<lift){
    const p=easeOut(progress(elapsed,0,lift));
    return {x:g.sourceX,y:g.sourceY-rise*p,size:g.sourceSize*(1+.13*p),rotation:0};
  }
  if(elapsed<lift+travel){
    const p=1-Math.pow(1-progress(elapsed,lift,travel),1.55),a={x:g.sourceX,y:g.sourceY-rise},b={x:g.destinationX,y:g.destinationY};
    const control={x:mix(a.x,b.x,.5),y:mix(a.y,b.y,.5)-Math.min(60,Math.hypot(b.x-a.x,b.y-a.y)*.16)};
    const xy=pointMix(pointMix(a,control,p),pointMix(control,b,p),p);
    return {...xy,size:mix(g.sourceSize*1.13,g.destinationSize*1.05,p),rotation:g.destinationRotation*p};
  }
  const p=progress(elapsed,lift+travel,snap);
  return {x:g.destinationX,y:g.destinationY,size:g.destinationSize*(1+.05*Math.cos(p*Math.PI*2)*(1-p)),rotation:g.destinationRotation};
}
