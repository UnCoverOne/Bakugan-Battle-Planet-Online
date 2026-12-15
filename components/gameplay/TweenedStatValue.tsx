"use client";
import {useId,useLayoutEffect,useRef,useState} from "react";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {BRAWL_STAT_TWEEN_MS,canTweenStat,sampleStatTween,type StatFrame} from "./brawlStatTween";

/** A local visual counter. The parent still renders authoritative standing and
 * accessible labels. Its identity is scoped to the combatant and brawl. */
export function TweenedStatValue({stat,value,version,reduced}:{stat:"power"|"damage";value:number|null;version:number;reduced:boolean}){
  const runtime=useMotionRuntime(),transition=usePresentationTransition();
  const resource="brawl:stat:"+useId();
  const [frame,setFrame]=useState<StatFrame>(()=>({value,tint:0}));
  const shown=useRef(frame),observed=useRef({value,version});
  const generation=useRef(0),cancel=useRef<(()=>void)|undefined>(undefined);

  useLayoutEffect(()=>()=>{
    generation.current++;
    cancel.current?.();
    cancel.current=undefined;
  },[runtime]);

  useLayoutEffect(()=>{
    const previous=observed.current;
    observed.current={value,version};
    const paint=(next:StatFrame)=>{
      if(shown.current.value===next.value&&shown.current.tint===next.tint)return;
      shown.current=next;
      setFrame(next);
    };
    const stop=()=>{
      generation.current++;
      cancel.current?.();
      cancel.current=undefined;
    };
    const adjacent=transition.continuity==="adjacent"&&transition.previousVersion===previous.version;
    // Unrelated adjacent updates must not restart or interrupt a running tween.
    if(!reduced&&previous.value===value&&(previous.version===version||adjacent)&&!transition.gameEnded)return;
    const from=shown.current;
    stop();
    if(value===null||!canTweenStat(previous.value,value,previous.version,version,adjacent,reduced)||document.hidden||transition.gameEnded){
      paint({value,tint:0});
      return;
    }
    const job=++generation.current;
    cancel.current=runtime.schedule({
      id:runtime.nextId(resource),resource,duration:BRAWL_STAT_TWEEN_MS,
      onFrame:progress=>{if(generation.current===job)paint(sampleStatTween(from,value,progress));},
      onSettle:()=>{if(generation.current===job)paint({value,tint:0});},
    });
  },[value,version,reduced,transition,runtime,resource]);

  const strength=Math.abs(frame.tint)*100;
  const accent=frame.tint>0?"var(--bb-aquos)":"var(--bb-pyrus-border)";
  const color=strength>0?`color-mix(in srgb, currentColor ${100-strength}%, ${accent} ${strength}%)`:undefined;
  return <strong data-brawl-stat={stat} aria-hidden="true" style={{color}}>{frame.value===null?"—":frame.value.toLocaleString()}</strong>;
}
