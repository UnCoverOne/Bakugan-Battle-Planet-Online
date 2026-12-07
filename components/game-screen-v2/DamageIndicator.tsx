"use client";
import {useLayoutEffect,useRef,useState,type RefObject} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {armorOpacity,armorReduction,damageAdjacent,damageView,DAMAGE_PRESENTATION_TIMING as T,type DamageView} from "./damagePresentationState";
import type {MatchState} from "../../lib/game";
import styles from "./DamageIndicator.module.css";

export type DamagePresentation={view:DamageView;armor:number;opacity:number;complete:boolean;armorElement:RefObject<HTMLSpanElement|null>};
export function useDamagePresentation(match:MatchState|null|undefined,playerId?:string){
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const view=damageView(match,playerId);
  const previous=useRef<{match:MatchState;view:DamageView|null;viewer?:string}|null>(null);
  const [cue,setCue]=useState<{scope:string;armor:number;opacity:number}|null>(null);
  const [completion,setCompletion]=useState<DamageView|null>(null);
  const liveCue=useRef<typeof cue>(null),serial=useRef(0),jobs=useRef<{armor?:()=>void;completion?:()=>void}>({});
  const armorElement=useRef<HTMLSpanElement>(null);
  const paint=(next:typeof cue)=>{
    liveCue.current=next;
    if(armorElement.current)armorElement.current.style.opacity=String(next?.opacity??0);
    setCue(previous=>previous?.scope===next?.scope&&previous?.armor===next?.armor?previous:next);
  };
  const cancel=(kind:"armor"|"completion")=>{const job=jobs.current[kind];delete jobs.current[kind];job?.();};
  useLayoutEffect(()=>{
    const old=previous.current;previous.current=match?{match,view,viewer:playerId}:null;
    if(old&&match&&old.viewer===playerId&&old.match.id===match.id&&old.match.gameNumber===match.gameNumber&&old.match.version===match.version)return;
    if(!match||!old||old.viewer!==playerId||!damageAdjacent(old.match,match)||match.phase==="result"){
      cancel("armor");cancel("completion");paint(null);setCompletion(null);return;
    }
    const nextScope=view?.scope;
    if(view){cancel("completion");setCompletion(null);}
    if(view&&old.view?.scope!==view.scope){cancel("armor");paint(null);}
    const owner=old.view?.ownerId;
    const armor=owner?armorReduction(old.match,match,owner):0;
    const completing=!view&&old.view&&(match.pendingDamage===0||!match.pendingLoser);
    if(completing){
      const completed={...old.view!,remaining:0,revealedId:"",canFlip:false,decision:false,canPlay:false,prompt:""};
      cancel("completion");setCompletion(completed);
      const id=++serial.current;
      jobs.current.completion=runtime.schedule({id:"damage-complete:"+match.id+":"+match.version+":"+id,resource:"damage:completion",duration:armor?T.armorEnter+T.armorHold+T.armorExit:T.complete,onFrame:()=>{},onSettle:()=>setCompletion(null)});
    }else if(!view){cancel("armor");paint(null);cancel("completion");setCompletion(null);}
    if(armor&&old.view&&(nextScope===old.view.scope||completing)){
      const scope=old.view.scope,from=liveCue.current?.scope===scope?liveCue.current.opacity:0;
      cancel("armor");
      const id=++serial.current,duration=T.armorEnter+T.armorHold+T.armorExit;
      paint({scope,armor,opacity:reduced?1:from});
      jobs.current.armor=runtime.schedule({id:"damage-armor:"+match.id+":"+match.version+":"+id,resource:"damage:armor",duration,
        onFrame:p=>paint({scope,armor,opacity:armorOpacity(p*duration,from,reduced)}),
        onSettle:()=>paint(null)});
    }
  },[match,playerId,runtime,reduced]);
  useLayoutEffect(()=>{if(reduced&&liveCue.current)paint({...liveCue.current,opacity:1});},[reduced]);
  useLayoutEffect(()=>()=>{cancel("armor");cancel("completion");},[runtime]);
  const shown=view??completion;
  if(!shown||match?.phase==="result")return null;
  return {view:shown,armor:cue?.scope===shown.scope?cue.armor:0,opacity:liveCue.current?.scope===shown.scope?liveCue.current.opacity:0,complete:!view,armorElement} satisfies DamagePresentation;
}

export function DamageIndicator({presentation}:{presentation:DamagePresentation}){
  const {view,armor,opacity,complete,armorElement}=presentation;
  return <div className={styles.indicator} data-damage-indicator data-damage-owner={view.ownerId} data-complete={complete}
    role="status" aria-label={view.remaining+" damage remaining"+(armor?", Armor reduced "+armor+" additional damage":"")}>
    <strong className={styles.number}>{view.remaining}</strong>
    <span className={styles.label}>Damage<small>remaining</small></span>
    <span ref={armorElement} className={styles.armor} style={{opacity}} aria-hidden="true"><LucideIcon name="shield" size={24}/><strong className={styles.number}>{armor?"−"+armor:"−0"}</strong></span>
  </div>;
}
