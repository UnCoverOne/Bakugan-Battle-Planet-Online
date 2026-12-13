"use client";
import {useMemo,useCallback,useLayoutEffect,useRef,useState,type RefObject} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf} from "./animation/events/presentationEvents";
import {armorDefinition,damageCompletionDefinition,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import {armorOpacity,damageView,DAMAGE_PRESENTATION_TIMING as T,type DamageView} from "./damagePresentationState";
import type {MatchState} from "../../lib/game";
import styles from "./DamageIndicator.module.css";

export type DamagePresentation={view:DamageView;armor:number;opacity:number;complete:boolean;armorElement:RefObject<HTMLSpanElement|null>};
export function useDamagePresentation(match:MatchState|null|undefined,playerId?:string){
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const transition=usePresentationTransition();
  const view=useMemo(()=>damageView(match,playerId),[match,playerId]);
  const previous=useRef<DamageView|null>(null),consumed=useRef<typeof transition|null>(null);
  const [cue,setCue]=useState<{scope:string;armor:number;opacity:number}|null>(null);
  const [completion,setCompletion]=useState<DamageView|null>(null);
  const liveCue=useRef<typeof cue>(null),jobs=useRef<{armor?:()=>void;completion?:()=>void}>({});
  const armorElement=useRef<HTMLSpanElement>(null);
  const paint=useCallback((next:typeof cue)=>{
    liveCue.current=next;
    if(armorElement.current)armorElement.current.style.opacity=String(next?.opacity??0);
    setCue(previous=>previous?.scope===next?.scope&&previous?.armor===next?.armor?previous:next);
  },[]);
  const cancel=(kind:"armor"|"completion")=>{const job=jobs.current[kind];delete jobs.current[kind];job?.();};
  useLayoutEffect(()=>{
    if(consumed.current===transition)return;consumed.current=transition;
    const old=previous.current;previous.current=view;
    if(!match||transition.continuity!=="adjacent"||match.phase==="result"){
      cancel("armor");cancel("completion");paint(null);setCompletion(null);return;
    }
    const nextScope=view?.scope;
    if(view){cancel("completion");setCompletion(null);}
    if(view&&old?.scope!==view.scope){cancel("armor");paint(null);}
    const armorEvent=eventsOf(transition,"armor-applied").find(event=>event.payload.ownerId===old?.ownerId);
    const armor=armorEvent?.payload.amount??0;
    const completionEvent=eventsOf(transition,"damage-completed").find(event=>event.payload.scope===old?.scope);
    const completing=!view&&old&&completionEvent;
    if(completing&&completionEvent){
      const completed={...old!,remaining:0,revealedId:"",canFlip:false,decision:false,canPlay:false,prompt:""};
      cancel("completion");setCompletion(completed);
      jobs.current.completion=dispatchPresentation(runtime,damageCompletionDefinition,completionEvent,{reduced},{onFrame:()=>{},onSettle:()=>setCompletion(null)});
    }else if(!view){cancel("armor");paint(null);cancel("completion");setCompletion(null);}
    if(armorEvent&&armor&&old&&(nextScope===old.scope||completing)){
      const scope=old.scope,from=liveCue.current?.scope===scope?liveCue.current.opacity:0;
      cancel("armor");
      const duration=T.armorEnter+T.armorHold+T.armorExit;
      paint({scope,armor,opacity:reduced?1:from});
      jobs.current.armor=dispatchPresentation(runtime,armorDefinition,armorEvent,{reduced},{
        onFrame:p=>paint({scope,armor,opacity:armorOpacity(p*duration,from,reduced)}),
        onSettle:()=>paint(null)});
    }
  },[match, playerId, runtime, reduced, transition, view, paint]);
  useLayoutEffect(()=>{if(reduced&&liveCue.current)paint({...liveCue.current,opacity:1});},[paint, reduced]);
  useLayoutEffect(()=>()=>{cancel("armor");cancel("completion");},[runtime]);
  const shown=view??completion;
  if(!shown||match?.phase==="result")return null;
  return {view:shown,armor:cue?.scope===shown.scope?cue.armor:0,opacity:liveCue.current?.scope===shown.scope?liveCue.current.opacity:0,complete:!view,armorElement} satisfies DamagePresentation;
}

export function DamageIndicator({presentation}:{presentation:DamagePresentation}){
  const {view,armor,opacity,complete,armorElement}=presentation;
  return <div className={styles.indicator} data-damage-indicator data-damage-owner={view.ownerId} data-complete={complete}
    role="status" aria-label={view.remaining+" damage remaining"+(armor?", Armor reduced "+armor+" additional damage":"")}>
    <strong data-damage-value className={styles.number}>{view.remaining}</strong>
    <span className={styles.label}>Damage<small>remaining</small></span>
    <span ref={armorElement} className={styles.armor} style={{opacity}} aria-hidden="true"><LucideIcon name="shield" size={24}/><strong data-damage-value className={styles.number}>{armor?"−"+armor:"−0"}</strong></span>
  </div>;
}
