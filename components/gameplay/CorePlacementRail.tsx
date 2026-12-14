"use client";
import {useCallback,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent as ReactPointerEvent} from "react";
import {createPortal} from "react-dom";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {CORE_PLACEMENT_MOTION,type PlacementItem} from "./corePlacementState";
import {placementCellAtPoint} from "./corePlacementLayout";
import type {CorePlacementController,CoreRect} from "./useCorePlacement";
import styles from "./CorePlacementRail.module.css";

type Gesture={scrolling?:boolean;scrollStart?:number;id:number;key:string;source:HTMLButtonElement;startX:number;startY:number;rect:CoreRect;started:boolean;scope:string;version:number;item:PlacementItem};
type Ghost={item:PlacementItem;rect:CoreRect;pending?:boolean};
const rectOf=(element:Element):CoreRect=>{const {left,top,width,height}=element.getBoundingClientRect();return {left,top,width,height};};
const modalOpen=()=>Array.from(document.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"]')).some(node=>{const rect=node.getBoundingClientRect();return rect.width>0&&rect.height>0&&getComputedStyle(node).visibility!=="hidden";});
export function CorePlacementRail({controller,version,region}:{controller:CorePlacementController;version:number;region:HTMLElement}){
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const latest=useRef(controller);latest.current=controller;
  const railRef=useRef<HTMLDivElement>(null);
  const gesture=useRef<Gesture|null>(null),returnJob=useRef<(()=>void)|null>(null),serial=useRef(0),suppress=useRef(false);
  const [ghost,setGhost]=useState<Ghost|null>(null);
  const ghostRef=useRef<Ghost|null>(null);
  const show=useCallback((next:Ghost|null)=>{ghostRef.current=next;setGhost(next);},[]);
  const cancelReturn=useCallback(()=>{const cancel=returnJob.current;returnJob.current=null;cancel?.();},[]);
  const release=useCallback((current:Gesture)=>{if(current.source.hasPointerCapture(current.id))try{current.source.releasePointerCapture(current.id);}catch{/* disconnected */}},[]);
  const clear=useCallback(()=>{const current=gesture.current;gesture.current=null;if(current)release(current);cancelReturn();show(null);latest.current.setHoverCell("");latest.current.setPointerActive(false);},[show,release,cancelReturn]);
  useLayoutEffect(()=>{
    clear();suppress.current=false;
  },[clear, controller.view?.scope, version]);
  useLayoutEffect(()=>{
    if(!controller.canPlace&&gesture.current)clear();
  },[clear, controller.canPlace]);
  useLayoutEffect(()=>{
    const abort=()=>clear(),visibility=()=>{if(document.hidden)abort();};
    window.addEventListener("resize",abort);window.addEventListener("blur",abort);document.addEventListener("visibilitychange",visibility);
    return()=>{const current=gesture.current;gesture.current=null;if(current)release(current);cancelReturn();
      latest.current.setPointerActive(false);latest.current.setHoverCell("");
      window.removeEventListener("resize",abort);window.removeEventListener("blur",abort);document.removeEventListener("visibilitychange",visibility);};
  },[clear, runtime, cancelReturn, release]);
  // Context is a body portal (or a Testing workspace portal). Reserve only
  // during placement, using its measured top and the actual rail height.
  useLayoutEffect(()=>{
    const rail=railRef.current,board=region.closest<HTMLElement>('[data-gameplay-surface]');
    if(!rail||!board)return;
    let context:HTMLElement|null=null;
    const scope=board.closest('[data-testing-workspace]')??document;
    const update=()=>{
      const next=scope.querySelector<HTMLElement>('[data-hud-region="context"]');
      if(next!==context){if(context)observer.unobserve(context);context=next;if(context)observer.observe(context);}
      const b=board.getBoundingClientRect(),c=context?.getBoundingClientRect();
      if(!b.height||!board.clientHeight)return;
      const sy=board.clientHeight/b.height;
      const gap=board.clientWidth<=760?4:6;
      const offset=c&&c.height>0?Math.max(4,(b.bottom-c.top)*sy+gap):4;
      board.style.setProperty("--placement-rail-bottom",offset+"px");
      board.style.setProperty("--placement-matrix-bottom",offset+rail.offsetHeight+6+"px");
      const overflow=String(rail.scrollWidth>rail.clientWidth+1);
      if(rail.dataset.overflow!==overflow)rail.dataset.overflow=overflow;
    };
    const observer=new ResizeObserver(update);
    observer.observe(board);observer.observe(rail);
    const mutations=new MutationObserver(()=>{if(scope.querySelector('[data-hud-region="context"]')!==context)update();});
    mutations.observe(scope===document?document.body:scope,{childList:true,subtree:true});
    window.addEventListener("resize",update);window.addEventListener("gameplay-viewport-moved",update);update();
    return()=>{observer.disconnect();mutations.disconnect();window.removeEventListener("resize",update);window.removeEventListener("gameplay-viewport-moved",update);
      board.style.removeProperty("--placement-rail-bottom");board.style.removeProperty("--placement-matrix-bottom");};
  },[region,controller.slots.length]);
  const cellAt=(x:number,y:number)=>{
    const hit=document.elementFromPoint(x,y),legal=latest.current.view?.legalCells??[];
    const element=hit?.closest("[data-placement-cell]");
    const cell=element?.getAttribute("data-placement-cell")??"";
    if(element&&region.contains(element)&&legal.includes(cell))return cell;
    // A very fast gesture can release before React has painted the legal
    // polygons. Use the same SVG transform and exact hex geometry, but never
    // drop through a HUD, other card zone, inventory or overlay.
    const board=region.closest('[data-gameplay-surface="true"]');
    if(!hit||!board?.contains(hit)||hit.closest('[data-zone-group],[data-core-placement-rail],[data-core-cell]'))return "";
    const svg=region.querySelector<SVGSVGElement>('svg[data-placement-matrix]');
    const matrix=svg?.getScreenCTM();if(!matrix)return "";
    try{
      const point=new DOMPoint(x,y).matrixTransform(matrix.inverse());
      return placementCellAtPoint(point,legal,svg?.dataset.perspective==="opposite");
    }catch{return "";}
  };
  const position=(current:Gesture,x:number,y:number):CoreRect=>({
    left:current.rect.left+x-current.startX,top:current.rect.top+y-current.startY,width:current.rect.width,height:current.rect.height,
  });
  const start=(event:ReactPointerEvent<HTMLButtonElement>,item:PlacementItem)=>{
    if(!controller.canPlace||gesture.current||!event.isPrimary||event.button!==0||modalOpen())return;
    cancelReturn();show(null);suppress.current=false;
    const source=event.currentTarget;
    gesture.current={id:event.pointerId,key:item.key,source,startX:event.clientX,startY:event.clientY,rect:rectOf(source),started:false,scope:controller.view!.scope,version,item};
    controller.setPointerActive(true);
    try{source.setPointerCapture(event.pointerId);}catch{clear();}
  };
  const move=(event:ReactPointerEvent<HTMLButtonElement>)=>{
    const current=gesture.current;
    if(!current||current.id!==event.pointerId)return;
    if(!latest.current.canPlace||modalOpen()){clear();return;}
    if(!current.started){
      if(Math.hypot(event.clientX-current.startX,event.clientY-current.startY)<(event.pointerType==="touch"?9:6))return;
      // In an overflowing inventory, horizontal touch swipes scroll; a
      // vertical/diagonal lift still starts the existing placement drag.
      const rail=railRef.current;
      if(event.pointerType==="touch"&&rail&&rail.scrollWidth>rail.clientWidth+1&&Math.abs(event.clientX-current.startX)>Math.abs(event.clientY-current.startY)*1.25){
        current.started=true;current.scrolling=true;current.scrollStart=rail.scrollLeft;
      }else{
        current.started=true;latest.current.choose(current.key,false);window.dispatchEvent(new Event("bbp-card-preview-clear"));
      }
    }
    event.preventDefault();
    if(current.scrolling){if(railRef.current)railRef.current.scrollLeft=(current.scrollStart??0)-(event.clientX-current.startX);return;}
    show({item:current.item,rect:position(current,event.clientX,event.clientY)});
    latest.current.setHoverCell(cellAt(event.clientX,event.clientY));
  };
  const returnToSource=(current:Gesture,from:CoreRect)=>{
    if(reduced||!current.source.isConnected){show(null);return;}
    const target=rectOf(current.source);
    const task=++serial.current;
    returnJob.current=runtime.schedule({id:"core-placement-return:"+current.scope+":"+current.version+":"+task,resource:"placement:drag-return",duration:CORE_PLACEMENT_MOTION.invalidReturn,
      onFrame:p=>{const t=1-(1-p)**3;show({item:current.item,rect:{...from,left:from.left+(target.left-from.left)*t,top:from.top+(target.top-from.top)*t}});},
      onSettle:()=>{returnJob.current=null;show(null);}});
  };
  const end=(event:ReactPointerEvent<HTMLButtonElement>)=>{
    const current=gesture.current;if(!current||current.id!==event.pointerId)return;
    gesture.current=null;release(current);latest.current.setPointerActive(false);latest.current.setHoverCell("");
    if(!current.started)return;
    suppress.current=true;event.preventDefault();
    if(current.scrolling)return;
    const from=position(current,event.clientX,event.clientY),cell=cellAt(event.clientX,event.clientY);
    if(!cell||modalOpen()){returnToSource(current,from);return;}
    show({item:current.item,rect:from,pending:true});
    void latest.current.place(current.key,cell,from).then(ok=>{
      if(!ok&&latest.current.view?.scope===current.scope&&current.source.isConnected&&ghostRef.current?.item.key===current.key)returnToSource(current,from);
      else if(ghostRef.current?.item.key===current.key)show(null);
    });
  };
  useLayoutEffect(()=>{
    if(controller.readOnly)return;
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape"||modalOpen()||(!gesture.current&&!latest.current.selectedId))return;
      event.preventDefault();clear();latest.current.cancel();
    };
    window.addEventListener("keydown",escape,true);return()=>window.removeEventListener("keydown",escape,true);
  },[clear, controller.readOnly]);
  if(!controller.view||!controller.slots.length)return null;
  return <>
    <div ref={railRef} className={styles.rail} data-core-placement-rail data-placement-viewer={controller.view.actorId} data-waiting={!controller.view.mine}
      aria-label={controller.view.mode==="initial"?"Your unused BakuCores":"BakuCores to return"}
      data-overflow={controller.slots.length>6}
      style={{"--placement-slot-count":controller.slots.length} as CSSProperties}>
      {controller.slots.map(key=>{
        const item=controller.items.get(key);
        return <div key={key} className={styles.slot}>
          {item&&(controller.readOnly?<div className={styles.token} data-placement-core-id={item.key} aria-label={item.core.name}><BakuCoreArt core={item.core} alt={item.core.name} draggable={false}/></div>:
          <button type="button" className={styles.token} data-placement-core-id={item.key}
            data-placement-selected={controller.selectedId===item.key} data-placement-dragging={ghost?.item.key===item.key}
            aria-label={item.core.name+(controller.readOnly?"":controller.canPlace?", select for placement":", waiting")}
            aria-pressed={controller.selectedId===item.key} aria-disabled={!controller.canPlace}
            tabIndex={controller.readOnly?-1:0}
            onClick={event=>{if(suppress.current&&event.detail!==0){suppress.current=false;return;}controller.choose(item.key);}}
            onPointerDown={event=>start(event,item)} onPointerMove={move} onPointerUp={end}
            onPointerCancel={clear} onLostPointerCapture={event=>{if(gesture.current?.id===event.pointerId)clear();}}
            draggable={false}>
            <BakuCoreArt core={item.core} alt="" draggable={false} loading="eager"/>
          </button>)}
        </div>;
      })}
    </div>
    {ghost&&!controller.readOnly&&createPortal(<div className={styles.ghost} style={{left:ghost.rect.left,top:ghost.rect.top,width:ghost.rect.width,height:ghost.rect.height}} aria-hidden="true">
      <BakuCoreArt core={ghost.item.core} alt="" draggable={false}/>
    </div>,document.body)}
  </>;
}
