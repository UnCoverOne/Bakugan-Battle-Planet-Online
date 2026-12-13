"use client";
import {useLayoutEffect,useState} from "react";
import {useReducedMotion} from "../../application/useReducedMotion";
import {useMotionRuntime} from "./core/useMotionRuntime";
import {motionTime} from "./primitives/elementMotion";

/** Only nonmodal utility content can stay mounted after dismissal. The caller
 * removes it from navigation and hit testing in the closing commit. */
export function usePanelPresence(open:boolean,resource:string){
  const [present,setPresent]=useState(open);
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  useLayoutEffect(()=>{
    if(open||reduced||document.hidden){setPresent(open);return;}
    if(!present)return;
    let disposed=false;
    const cancel=runtime.schedule({
      id:runtime.nextId(resource),resource,duration:motionTime.fast,
      onFrame:()=>{},onSettle:()=>{if(!disposed)setPresent(false);},
    });
    return ()=>{disposed=true;cancel();};
  },[open,present,runtime,resource,reduced]);
  return open||present&&!reduced;
}
