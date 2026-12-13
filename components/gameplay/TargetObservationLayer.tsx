"use client";
import {useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {TARGET_REPRESENTATION_SELECTOR,targetRepresentations} from "./targetingState";
import {useBoardChoiceHud} from "./boardChoiceHud";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf} from "./animation/events/presentationEvents";
import {dispatchPresentation,targetObservationDefinition,TARGET_OBSERVATION_MS} from "./animation/definitions/presentationDefinitions";
import styles from "./TargetingLayer.module.css";

type Segment={key:string;x1:number;y1:number;x2:number;y2:number};
function findVisible(elements:Element[],predicate:(el:Element)=>boolean){
  return elements.find(el=>{if(!predicate(el)||el.closest('[data-batch-pass-through="true"],[data-zone-kind="discard-browser"],[data-zone-kind="hand"],[data-zone-kind="energy"]'))return false;const r=el.getBoundingClientRect();return r.width>1&&r.height>1&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&getComputedStyle(el).visibility!=="hidden";});
}
function boundary(rect:DOMRect,x:number,y:number){
  const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,dx=x-cx,dy=y-cy;
  const scale=1/Math.max(1,Math.abs(dx)/(rect.width/2||1),Math.abs(dy)/(rect.height/2||1));return [cx+dx*scale,cy+dy*scale];
}
/** The event owns public target identities; the renderer only measures anchors. */
export function TargetObservationLayer({portalRoot}:{portalRoot?:HTMLElement|null}){
  const runtime=useMotionRuntime(),transition=usePresentationTransition(),active=useBoardChoiceHud();
  const reduced=useReducedMotion(),svg=useRef<SVGSVGElement>(null),progress=useRef(0);
  const activeRef=useRef(active);activeRef.current=active;
  const event=eventsOf(transition,"targets-observed")[0];
  const [segments,setSegments]=useState<Segment[]>([]);
  useLayoutEffect(()=>{
    setSegments([]);
    if(!event||document.hidden)return;
    const root=portalRoot??document.body;
    let last="",disposed=false;
    const clear=()=>{if(last){last="";if(!disposed)setSegments([]);}};
    const cancel=dispatchPresentation(runtime,targetObservationDefinition,event,{reduced},{
      onFrame:p=>{
        progress.current=reduced?1:Math.min(1,p*TARGET_OBSERVATION_MS/150);
        svg.current?.style.setProperty("--arrow-progress",String(progress.current));
        if(activeRef.current||document.documentElement.dataset.targetingActive==="true"){clear();return;}
        const elements=Array.from(root.querySelectorAll(TARGET_REPRESENTATION_SELECTOR));
        const next:Segment[]=[];
        const offset=portalRoot?.getBoundingClientRect();
        for(const observation of event.payload.observations){
          const source=findVisible(elements,el=>el.getAttribute("data-rule-object-id")===observation.effectId)
            ??findVisible(elements,el=>targetRepresentations(el).some(r=>r.identity.kind==="card"&&r.identity.id===observation.sourceCardId));
          if(!source)continue;
          const from=source.getBoundingClientRect();
          for(const target of observation.targets){
            const destination=findVisible(elements,el=>target.kind==="effect"?el.getAttribute("data-rule-object-id")===target.id:targetRepresentations(el).some(r=>r.identity.kind===target.kind&&r.identity.id===target.id));
            if(!destination||destination===source)continue;
            const to=destination.getBoundingClientRect(),[x1,y1]=boundary(from,to.x+to.width/2,to.y+to.height/2),[x2,y2]=boundary(to,from.x+from.width/2,from.y+from.height/2);
            next.push({key:observation.effectId+":"+target.key,x1:x1-(offset?.left??0),y1:y1-(offset?.top??0),x2:x2-(offset?.left??0),y2:y2-(offset?.top??0)});
          }
        }
        const signature=JSON.stringify(next);if(signature!==last){last=signature;setSegments(next);}
      },onSettle:clear,
    });
    return()=>{disposed=true;cancel();};
  },[runtime,event,portalRoot,reduced]);
  if(active||!segments.length||typeof document==="undefined")return null;
  return createPortal(<svg ref={svg} className={styles.overlay} style={portalRoot?{position:"absolute"}:undefined} aria-hidden="true">{segments.map(s=>{const a=Math.atan2(s.y2-s.y1,s.x2-s.x1);return <g key={s.key} stroke="var(--bb-aurelus)" strokeWidth="2" fill="none"><path pathLength={1} strokeDasharray="1" style={{strokeDashoffset:"calc(1 - var(--arrow-progress, "+progress.current+"))"}} d={`M ${s.x1} ${s.y1} L ${s.x2} ${s.y2}`}/><path style={{opacity:"var(--arrow-progress, "+progress.current+")"}} d={`M ${s.x2-9*Math.cos(a+.52)} ${s.y2-9*Math.sin(a+.52)} L ${s.x2} ${s.y2} L ${s.x2-9*Math.cos(a-.52)} ${s.y2-9*Math.sin(a-.52)}`}/></g>;})}</svg>,portalRoot??document.body);
}
