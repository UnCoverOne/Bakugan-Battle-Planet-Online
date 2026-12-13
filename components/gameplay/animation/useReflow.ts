"use client";
import {useLayoutEffect,useRef} from "react";
import {useReducedMotion} from "../../application/useReducedMotion";
import {useMotionRuntime} from "./core/useMotionRuntime";
import {motionTime,playAccents,type Accent} from "./primitives/elementMotion";

/** Reposition retained rows only. Moving inputs keeps focus, selection and
 * the pointer capture on the original node. No entrance on first render. */
export function useReflow<T extends HTMLElement>(order:readonly string[],enabled=true){
  const root=useRef<T>(null),runtime=useMotionRuntime(),reduced=useReducedMotion();
  const previous=useRef(new Map<HTMLElement,{left:number;top:number}>());
  const resource=useRef("");
  const signature=JSON.stringify(order);
  useLayoutEffect(()=>{
    const list=root.current;
    if(!list||!enabled||reduced||document.hidden||document.documentElement.dataset.viewportChanging){
      previous.current.clear();return;
    }
    const items:Accent[]=[],next=new Map<HTMLElement,{left:number;top:number}>();
    for(const node of Array.from(list.children)){
      if(!(node instanceof HTMLElement))continue;
      const left=node.offsetLeft,top=node.offsetTop,old=previous.current.get(node);
      next.set(node,{left,top});
      if(!old||old.left===left&&old.top===top)continue;
      items.push({target:node,duration:motionTime.settle,frames:[
        {translate:(old.left-left)+"px "+(old.top-top)+"px"},{translate:"0px 0px"},
      ]});
    }
    previous.current=next;
    resource.current ||= runtime.nextId("ui:reflow");
    const cancel=playAccents(runtime,items,resource.current);
    return ()=>cancel?.();
  },[signature,runtime,reduced,enabled]);
  return root;
}
