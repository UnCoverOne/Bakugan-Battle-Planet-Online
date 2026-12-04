"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../lib/game";
import type {GameplayInteraction} from "../../lib/gameplay-interactions";
import {TARGET_REPRESENTATION_SELECTOR,targetRepresentations} from "./targetingState";
import {useBoardChoiceHud} from "./boardChoiceHud";
import styles from "./TargetingLayer.module.css";

type Observation={interaction:GameplayInteraction;targetIds:string[]};
export function recordedTargetObservations(previous:MatchState,current:MatchState,mode:"live"|"replay"):Observation[]{
  if(previous.id!==current.id||previous.gameNumber!==current.gameNumber||current.version<=previous.version||mode==="replay"&&current.version!==previous.version+1)return [];
  const seen=new Set(previous.log.map(e=>e.id));
  const result:Observation[]=[];
  for(const entry of current.log){
    const interaction=entry.interaction;
    if(seen.has(entry.id)||!interaction||interaction.status!=="pending"||interaction.source.catalogId==="hidden"||interaction.source.art.includes("/card-back.png"))continue;
    const targetIds=interaction.targets.filter(t=>t.relation==="target"&&(t.kind==="card"?t.card.catalogId!=="hidden"&&!t.card.art.includes("/card-back.png"):t.core.catalogId!=="hidden"&&!t.core.art.includes("/core-backs/"))).map(t=>t.key);
    if(targetIds.length)result.push({interaction,targetIds});
  }
  return result;
}
function findVisible(elements:Element[],predicate:(el:Element)=>boolean){
  return elements.find(el=>{if(!predicate(el)||el.closest('[data-batch-pass-through="true"],[data-zone-kind="discard-browser"],[data-zone-kind="hand"],[data-zone-kind="energy"]'))return false;const r=el.getBoundingClientRect();return r.width>1&&r.height>1&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&getComputedStyle(el).visibility!=="hidden";});
}
function boundary(rect:DOMRect,x:number,y:number){
  const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,dx=x-cx,dy=y-cy;
  const scale=1/Math.max(1,Math.abs(dx)/(rect.width/2||1),Math.abs(dy)/(rect.height/2||1));return [cx+dx*scale,cy+dy*scale];
}
export function TargetObservationLayer({match,mode,playbackRate}:{match:MatchState;mode:"live"|"replay";playbackRate:number}){
  const active=useBoardChoiceHud();
  const previous=useRef<MatchState|null>(null);
  const [observations,setObservations]=useState<Observation[]>([]);
  const [segments,setSegments]=useState<{key:string;x1:number;y1:number;x2:number;y2:number}[]>([]);
  useEffect(()=>{
    const prior=previous.current;previous.current=match;
    if(!prior||prior===match)return;
    const next=recordedTargetObservations(prior,match,mode);
    setObservations(next);
    if(!next.length)return;
    const timer=window.setTimeout(()=>setObservations([]),650/playbackRate);
    return()=>clearTimeout(timer);
  },[match,mode,playbackRate]);
  useEffect(()=>{
    if(!observations.length||active||document.documentElement.dataset.targetingActive==="true"){setSegments([]);return;}
    let frame=0,last="";
    const draw=()=>{
      if(document.documentElement.dataset.targetingActive==="true"){if(last!==""){last="";setSegments([]);}frame=requestAnimationFrame(draw);return;}
      const elements=Array.from(document.querySelectorAll(TARGET_REPRESENTATION_SELECTOR));
      const next:typeof segments=[];
      for(const {interaction,targetIds} of observations){
        const source=findVisible(elements,el=>el.getAttribute("data-rule-object-id")===interaction.effectId)
          ??findVisible(elements,el=>targetRepresentations(el).some(r=>r.identity.kind==="card"&&r.identity.id===interaction.source.id));
        if(!source)continue;
        const from=source.getBoundingClientRect();
        for(const target of interaction.targets){
          if(!targetIds.includes(target.key))continue;
          const destination=findVisible(elements,el=>target.key.startsWith("effect:")?el.getAttribute("data-rule-object-id")===target.key.slice(7):target.kind==="card"?targetRepresentations(el).some(r=>r.identity.kind==="card"&&r.identity.id===target.card.id):targetRepresentations(el).some(r=>r.identity.kind==="core"&&match.placements.some(p=>p.core.id===target.core.id&&p.cell===r.identity.id&&(p.revealed||p.attachedTo))));
          if(!destination||destination===source)continue;
          const to=destination.getBoundingClientRect(),[x1,y1]=boundary(from,to.x+to.width/2,to.y+to.height/2),[x2,y2]=boundary(to,from.x+from.width/2,from.y+from.height/2);
          next.push({key:interaction.effectId+":"+target.key,x1,y1,x2,y2});
        }
      }
      const signature=JSON.stringify(next);if(signature!==last){last=signature;setSegments(next);}frame=requestAnimationFrame(draw);
    };
    draw();return()=>cancelAnimationFrame(frame);
  },[observations,active,match]);
  if(!observations.length||active||!segments.length||typeof document==="undefined")return null;
  return createPortal(<svg className={styles.overlay} aria-hidden="true">{segments.map(s=>{const a=Math.atan2(s.y2-s.y1,s.x2-s.x1);return <g key={s.key} stroke="var(--bb-aurelus)" strokeWidth="2" fill="none"><path d={`M ${s.x1} ${s.y1} L ${s.x2} ${s.y2}`}/><path d={`M ${s.x2-9*Math.cos(a+.52)} ${s.y2-9*Math.sin(a+.52)} L ${s.x2} ${s.y2} L ${s.x2-9*Math.cos(a-.52)} ${s.y2-9*Math.sin(a-.52)}`}/></g>;})}</svg>,document.body);
}
