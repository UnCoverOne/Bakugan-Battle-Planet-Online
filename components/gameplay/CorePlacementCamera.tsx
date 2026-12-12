"use client";
import {useCallback,useLayoutEffect,useRef} from "react";
import type {MatchState} from "../../lib/game";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {CORE_PLACEMENT_MOTION,placementView} from "./corePlacementState";
import {placementCameraScale,placementCameraBounds,CORE_PLACEMENT_CAMERA} from "./corePlacementLayout";
import {playerUsesOppositeMatrixPerspective} from "./matrixPerspectiveState";

export function CorePlacementCamera({region,match,playerId,active,locked}:{region:HTMLElement|null;match:MatchState|null;playerId?:string;active:boolean;locked:boolean}){
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const value=useRef(1),cancel=useRef<(()=>void)|null>(null),serial=useRef(0),matrixPress=useRef<number|null>(null);
  const latest=useRef({match,playerId,active,locked,reduced});latest.current={match,playerId,active,locked,reduced};
  const paint=useCallback((next:number)=>{value.current=next;region?.style.setProperty("--placement-zoom",String(next));},[region]);
  const stop=()=>{const job=cancel.current;cancel.current=null;serial.current++;job?.();};
  const adjust=useCallback((instant=false)=>{
    if(!region)return;
    const {match,playerId,active,locked,reduced}=latest.current;
    if(locked||matrixPress.current!==null){stop();return;}
    const enabled=active&&getComputedStyle(region).getPropertyValue("--placement-camera-enabled").trim()==="1";
    if(!enabled||!match){stop();paint(1);return;}
    const view=placementView(match,playerId);
    if(!view){stop();paint(1);return;}
    const cells=[...match.placements.filter(p=>!p.attachedTo).map(p=>p.cell),...view.legalCells];
    const input={width:region.clientWidth,height:region.clientHeight,cells,opposite:playerUsesOppositeMatrixPerspective(match,view.actorId),previous:value.current};
    const target=placementCameraScale(input),safe=placementCameraBounds(input).safe;
    const from=value.current;
    stop();
    // If newly relevant cells would be clipped, settle the safe zoom before
    // accepting any further input. Otherwise changes are small and smooth.
    if(instant||reduced||from>safe||Math.abs(target-from)<CORE_PLACEMENT_CAMERA.deadband){paint(target);return;}
    const task=++serial.current;
    cancel.current=runtime.schedule({id:"placement-camera:"+match.id+":"+match.gameNumber+":"+task,resource:"placement:camera",duration:CORE_PLACEMENT_MOTION.camera,
      onFrame:p=>{if(task===serial.current)paint(from+(target-from)*(1-(1-p)**3));},
      onSettle:()=>{if(task===serial.current){cancel.current=null;paint(target);}}});
  },[region,runtime,paint]);
  useLayoutEffect(()=>{
    if(!region)return;
    const observer=new ResizeObserver(()=>adjust(true));observer.observe(region);
    // Cell presses lock the camera too, including a tap after token selection.
    // These are cancellation guards, never camera-control gestures.
    const press=(event:PointerEvent)=>{if(latest.current.active&&event.isPrimary&&event.button===0){matrixPress.current=event.pointerId;stop();}};
    const release=(event:PointerEvent)=>{if(matrixPress.current===event.pointerId){matrixPress.current=null;adjust();}};
    const abort=()=>{matrixPress.current=null;adjust(true);};
    region.addEventListener("pointerdown",press,true);
    window.addEventListener("pointerup",release,true);window.addEventListener("pointercancel",release,true);
    window.addEventListener("blur",abort);window.addEventListener("resize",abort);
    return()=>{observer.disconnect();region.removeEventListener("pointerdown",press,true);window.removeEventListener("pointerup",release,true);window.removeEventListener("pointercancel",release,true);window.removeEventListener("blur",abort);window.removeEventListener("resize",abort);matrixPress.current=null;stop();region.style.removeProperty("--placement-zoom");value.current=1;};
  },[adjust, region, runtime]);
  useLayoutEffect(()=>{adjust();},[region, match, playerId, active, locked, reduced, runtime, adjust]);
  return null;
}
