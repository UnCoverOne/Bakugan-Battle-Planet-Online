"use client";
import {useId,useMemo,useLayoutEffect,useRef,type CSSProperties} from "react";
import type {MatchState} from "../../lib/game";
import {useRollVisualElapsed} from "./BakuCorePresentation";
import type {RollPresentationPhase} from "./bakuCorePresentationState";
import {rollPresentationViews} from "./rollPresentationView";
import {cellPosition,GRID_WIDTH,GRID_HEIGHT,MATRIX_VIEW_BOX,MATRIX_CORE_SIZE} from "./hideMatrixGeometry";
import {orientMatrixPath} from "./matrixPerspectiveState";
import {buildRollMagneticPath,rollRibbon,rollTrajectoryPose,rollTargetPose,rollImpactPose,rollContactPlan,rollHasSecondaryContact,rollVisualTime,rollScrimOpacity,rollCorePose,ROLL_MOTION,clamp01,type RollContact,type RollPoint} from "./rollMagneticMotion";
import styles from "./BakuCoreLayer.module.css";

const hex=(radius:number)=>Array.from({length:6},(_,i)=>Math.cos(i*Math.PI/3)*radius+","+Math.sin(i*Math.PI/3)*radius).join(" ");
type TracePhase=Extract<RollPresentationPhase,"target"|"trace"|"results">;
type TraceProps={match:MatchState;localPlayerId:string;oppositePerspective:boolean;phase:TracePhase;reducedMotion:boolean};

/** Non-interactive, battlefield-local emphasis below effects and HUD. */
export function RollEmphasisLayer({phase,reducedMotion,secondary}:{phase:RollPresentationPhase;reducedMotion:boolean;secondary:boolean}){
  const elapsed=useRollVisualElapsed();
  const previousResultOpacity=useRef(0);
  const opacity=phase==="transfer"&&!reducedMotion?previousResultOpacity.current*(1-clamp01(elapsed/ROLL_MOTION.resultExit)):rollScrimOpacity(phase,elapsed,reducedMotion,secondary);
  useLayoutEffect(()=>{if(phase==="results")previousResultOpacity.current=opacity;},[phase,opacity]);
  return <div className={styles.rollScrim} data-roll-emphasis aria-hidden="true" style={{opacity}}/>;
}
function ContactPulse({contact,point,color,time,gradient}:{contact:RollContact;point:RollPoint;color:string;time:number;gradient:string}){
  const pose=rollImpactPose(time,contact);
  if(!pose.active)return null;
  const miss=contact.kind==="miss",radius=MATRIX_CORE_SIZE*(miss?.24:.48);
  return <g transform={"translate("+point.x+" "+point.y+")"} data-roll-contact={contact.kind} data-roll-beat={contact.beat} style={{"--contact-color":color} as CSSProperties}>
    <defs><radialGradient id={gradient}><stop offset="0" stopColor="var(--bb-text)"/><stop offset=".25" stopColor={color}/><stop offset="1" stopColor={color} stopOpacity="0"/></radialGradient></defs>
    <circle r={radius*1.35*pose.flashScale} fill={"url(#"+gradient+")"} opacity={Math.min(1,pose.flash)}/>
    <g transform={"scale("+pose.expansion+")"}>
      <circle className={styles.rollContactRing} r={radius*1.12} opacity={pose.ring}/>
      {!miss&&<polygon className={styles.rollContactHex} points={hex(radius)} opacity={Math.min(1,pose.hex)}/>}
      {!miss&&<g opacity={pose.rays}>{Array.from({length:6},(_,i)=><path key={i} className={styles.rollContactRay} d={"M "+radius*1.22+" 0 H "+radius*1.48} transform={"rotate("+i*60+")"}/>)}</g>}
    </g>
    <circle className={styles.rollContactCenter} r={miss?3:6} opacity={Math.min(1,pose.center)}/>
  </g>;
}
/** One tapered ribbon per current participant; memoized recorded geometry,
 * with only poses derived each frame. */
export function RollMagneticLayer({match,localPlayerId,oppositePerspective,phase,reducedMotion}:TraceProps){
  const elapsed=useRollVisualElapsed(),id=useId();
  const scene=useMemo(()=>{
    const views=rollPresentationViews(match,localPlayerId).map(view=>{
      const points=orientMatrixPath(view.outcome.path??[],oppositePerspective,GRID_WIDTH,GRID_HEIGHT);
      return {...view,points,path:buildRollMagneticPath(points),target:cellPosition(view.outcome.target,oppositePerspective)};
    });
    const contacts=rollContactPlan(views.map(v=>v.outcome));
    return {views,contacts,secondary:rollHasSecondaryContact(contacts)};
  },[match,localPlayerId,oppositePerspective]);
  const time=rollVisualTime(phase,elapsed,scene.secondary),lock=rollTargetPose(time);
  if(reducedMotion)return null;
  return <svg className={styles.rollTraceLayer} viewBox={MATRIX_VIEW_BOX} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Bakugan roll trajectories" data-phase={phase}>
    {scene.views.map((view,index)=>{
      const color=view.colors[0],endColor=view.colors.at(-1)??color,gradient=id+"-wake-"+index;
      const pose=view.path?rollTrajectoryPose(view.path,time):null;
      const wake=view.path&&pose&&pose.opacity>0?rollRibbon(view.path,pose.distance):null;
      const halo=wake&&view.path&&pose?rollRibbon(view.path,pose.distance,2.3):null;
      const targetRadius=MATRIX_CORE_SIZE*.64;
      return <g key={view.outcome.playerId} data-owner={view.owner} style={{"--trace-color":color,"--trace-end-color":endColor} as CSSProperties}>
        {view.target&&lock.opacity>0&&<g className={styles.rollTargetLock} opacity={lock.opacity} transform={"translate("+view.target.x+" "+view.target.y+") scale("+lock.scale+")"}>
          <circle r={targetRadius*.94} strokeDasharray="3 5" opacity=".45"/>
          {[0,90,180,270].map(angle=><path key={angle} d={"M "+(-targetRadius*.52)+" "+(-targetRadius)+" H "+(-targetRadius)+" V "+(-targetRadius*.52)} transform={"rotate("+angle+")"}/>)}
        </g>}
        {wake&&halo&&pose&&<g data-roll-wake opacity={pose.opacity}>
          <defs><linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1={wake.tail.x} y1={wake.tail.y} x2={wake.tip.x} y2={wake.tip.y}>
            <stop offset="0" stopColor={color} stopOpacity="0"/>
            <stop offset=".14" stopColor={color} stopOpacity=".36"/>
            {view.colors.map((c,i)=><stop key={i} offset={view.colors.length===1?.58:.35+.5*i/(view.colors.length-1)} stopColor={c} stopOpacity={.76+.22*i/Math.max(1,view.colors.length-1)}/>)}
            <stop offset="1" stopColor={endColor}/>
          </linearGradient></defs>
          <polygon points={halo.points} fill={"url(#"+gradient+")"} opacity=".20"/>
          <polygon points={wake.points} fill={"url(#"+gradient+")"}/>
          <path className={styles.rollTraceTip} d={"M "+wake.head.x+" "+wake.head.y+" L "+wake.tip.x+" "+wake.tip.y} opacity={pose.tipOpacity}/>
        </g>}
      </g>;
    })}
    {scene.contacts.map((contact,index)=>{
      const view=scene.views.find(v=>v.outcome.playerId===contact.playerId);
      const point=contact.cell?cellPosition(contact.cell,oppositePerspective):view?view.points.at(contact.beat==="secondary"?-1:Math.min(2,view.points.length-1)):undefined;
      if(!point)return null;
      const color=view?.colors.at(-1)??"var(--bb-text)";
      return <ContactPulse key={contact.playerId+":"+contact.beat+":"+contact.kind+":"+index} contact={contact} point={point} color={color} time={time} gradient={id+"-contact-"+index}/>;
    })}
  </svg>;
}

/** Captured artwork turns over at contact rather than at launch. */
export function RollCapturedCore({x,y,front,back,color,beat,phase,secondary,reducedMotion}:{x:number;y:number;front:string;back:string;color:string;beat:RollContact["beat"];phase:RollPresentationPhase;secondary:boolean;reducedMotion:boolean}){
  const elapsed=useRollVisualElapsed();
  const pose=rollCorePose(rollVisualTime(phase,elapsed,secondary),beat,reducedMotion);
  return <image className={styles.matrixCore+(pose.revealed?" "+styles.matrixCoreLanded:"")}
    href={pose.revealed?front:back} x={x} y={y} width={MATRIX_CORE_SIZE} height={MATRIX_CORE_SIZE} preserveAspectRatio="xMidYMid meet"
    style={{"--roll-core-accent":color,transform:"translateY("+(-pose.lift*MATRIX_CORE_SIZE*.14)+"px) scale("+pose.scale+")"} as CSSProperties}/>;
}
