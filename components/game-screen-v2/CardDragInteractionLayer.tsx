"use client";

import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from "react";
import {createPortal} from "react-dom";
import type {GameCard,MatchState} from "../../lib/game";
import {useReducedMotion} from "../application/useReducedMotion";
import {ResponsiveCardImage} from "./ResponsiveCardImage";
import {readMatchStore,matchRuntimeGeneration} from "./matchStore";
import {MATRIX_VIEW_WIDTH,MATRIX_VIEW_HEIGHT} from "./hideMatrixGeometry";
import {
  dragThresholdReached,fitDropRect,handDragIdentity,handDragIdentityIsCurrent,handDropActions,handDropTargetAt,sameHandDropAction,
  HAND_DRAG_RETURN_MS,HAND_DROP_LABELS,HAND_DROP_SELECTORS,
  type DragPoint,type DropRect,type HandDragIdentity,type HandDropAction,type HandDropTarget,
} from "./cardDragState";
import styles from "./CardDragInteractionLayer.module.css";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {useGameplayAnimation} from "./animation/GameplayAnimationProvider";

const BOARD_SELECTOR='[data-gameplay-surface="true"]';
const HAND_SOURCE_SELECTOR='[data-zone-kind="hand"][data-zone-owner="player"] [data-hand-drag-source="true"]';
const PREVIEW_CLEAR_EVENT="bbp-card-preview-clear";
type Gesture={
  pointerId:number;pointerType:string;identity:HandDragIdentity;generation:number;
  source:HTMLElement;face:HTMLElement;card:GameCard;actions:HandDropAction[];
  start:DragPoint;point:DragPoint;offset:DragPoint;width:number;height:number;started:boolean;
};
type DragView={
  card:GameCard;point:DragPoint;width:number;height:number;targets:HandDropTarget[];
  hovered:HandDropAction|null;returning:boolean;
};
type Props={
  match:MatchState|null;playerId?:string;enabled:boolean;
  onActiveChange:(active:boolean)=>void;onError:(message:string)=>void;
  onDrop:(identity:HandDragIdentity,action:HandDropAction,generation:number)=>Promise<void>;
};

function rectOf(element:Element):DropRect{
  const {left,top,width,height}=element.getBoundingClientRect();
  return {left,top,width,height};
}
function visibleModal(){
  return Array.from(document.querySelectorAll<HTMLElement>('dialog[open],[role="dialog"][aria-modal="true"]')).some(element=>{
    const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
    return rect.width>0&&rect.height>0&&style.visibility!=="hidden"&&style.display!=="none";
  });
}
function measureTargets(actions:HandDropAction[]){
  const board=document.querySelector<HTMLElement>(BOARD_SELECTOR);
  if(!board)return null;
  const bounds=rectOf(board);
  const targets=actions.flatMap(action=>{
    const element=board.querySelector<HTMLElement>(HAND_DROP_SELECTORS[action.kind]);
    if(!element)return [];
    const rect=rectOf(element);
    if(rect.width<=0||rect.height<=0)return [];
    return [{action,rect:action.kind==="play"?fitDropRect(rect,MATRIX_VIEW_WIDTH,MATRIX_VIEW_HEIGHT):rect}];
  });
  return {board,bounds,targets};
}
function hoveredTarget(geometry:NonNullable<ReturnType<typeof measureTargets>>,point:DragPoint){
  // Never drop through a HUD, inspection window, opposing zone or another
  // surface. Pointer capture does not affect elementFromPoint hit testing.
  const hit=document.elementFromPoint(point.x,point.y);
  if(!hit||!geometry.board.contains(hit)||hit.closest('[data-zone-owner="opponent"]'))return null;
  return handDropTargetAt(geometry.targets,point,geometry.bounds);
}

/** Live-only, delegated pointer controller. New board destinations can extend
 * the intent registry without adding per-zone gesture listeners. The only
 * per-frame React updates are local to this presentation layer. */
export function CardDragInteractionLayer(props:Props){
  const reducedMotion=useReducedMotion();
  const animation=useGameplayAnimation(),runtime=useMotionRuntime();
  const latest=useRef({...props,reducedMotion});
  latest.current={...props,reducedMotion};
  const gesture=useRef<Gesture|null>(null);
  const cancelCurrent=useRef<()=>void>(()=>undefined);
  const [view,setView]=useState<DragView|null>(null);

  useLayoutEffect(()=>{
    const current=gesture.current;
    if(current&&(!props.enabled||!handDragIdentityIsCurrent(current.identity,props.match,props.playerId)))cancelCurrent.current();
  },[props.enabled,props.match,props.playerId]);

  useEffect(()=>{
    let frame=0,pendingTimer=0,returnMotion:(()=>void)|null=null,returnSource:HTMLElement|null=null,pendingDropId:string|null=null;
    let suppressClick=false;
    let alive=true;
    const clearReturn=()=>{
      window.clearTimeout(pendingTimer);pendingTimer=0;
      const motion=returnMotion;returnMotion=null;motion?.();
      returnSource?.removeAttribute("data-hand-dragging");returnSource=null;
      if(pendingDropId){animation.forgetDragOrigin(pendingDropId);pendingDropId=null;}
    };
    const animateReturn=(current:Gesture,from:DragPoint)=>{
      const rect=rectOf(current.face),to={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
      returnSource=current.source;
      const paint=(p:number)=>{const t=1-(1-p)**3;if(alive)setView({card:current.card,width:current.width,height:current.height,point:{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t},targets:[],hovered:null,returning:true});};
      returnMotion=runtime.schedule({id:runtime.nextId("hand-return"),resource:"hand:drag-return",duration:HAND_DRAG_RETURN_MS,policy:"replace",onFrame:paint,onSettle:()=>{
        returnMotion=null;returnSource?.removeAttribute("data-hand-dragging");returnSource=null;if(alive)setView(null);
      }});
    };
    const valid=(current:Gesture)=>{
      const state=readMatchStore();
      if(!latest.current.enabled||state.route!=="match"||!current.source.isConnected||!current.face.isConnected||
        current.generation!==matchRuntimeGeneration()||!handDragIdentityIsCurrent(current.identity,state.match,state.playerId)||visibleModal())return false;
      const available=handDropActions(state.match,state.playerId,current.identity.cardId);
      return current.actions.every(action=>available.some(candidate=>sameHandDropAction(action,candidate)));
    };
    const removeCapture=(current:Gesture)=>{
      try{if(current.source.hasPointerCapture(current.pointerId))current.source.releasePointerCapture(current.pointerId);}catch{/* disconnected source */}
    };
    const finish=(current:Gesture,returnCard:boolean)=>{
      gesture.current=null;
      window.cancelAnimationFrame(frame);frame=0;
      removeCapture(current);
      if(!current.started)return;
      suppressClick=true;
      delete document.documentElement.dataset.cardDragActive;
      latest.current.onActiveChange(false);
      if(returnCard&&current.face.isConnected&&!latest.current.reducedMotion){
        animateReturn(current,{x:current.point.x+current.offset.x,y:current.point.y+current.offset.y});
      }else{
        current.source.removeAttribute("data-hand-dragging");setView(null);
      }
    };
    const cancel=()=>{
      const current=gesture.current;
      if(current)finish(current,false);
      else if(pendingTimer||returnMotion){clearReturn();setView(null);}
    };
    cancelCurrent.current=cancel;
    const draw=()=>{
      frame=0;
      const current=gesture.current;
      if(!current?.started)return;
      if(!valid(current)){finish(current,false);return;}
      const geometry=measureTargets(current.actions);
      if(!geometry?.targets.length){finish(current,false);return;}
      setView({card:current.card,width:current.width,height:current.height,
        point:{x:current.point.x+current.offset.x,y:current.point.y+current.offset.y},
        targets:geometry.targets,hovered:hoveredTarget(geometry,current.point),returning:false});
    };
    const schedule=()=>{if(!frame)frame=window.requestAnimationFrame(draw);};
    const down=(event:PointerEvent)=>{
      // A new physical press must not inherit suppression from a previous drag.
      suppressClick=false;
      if(gesture.current){if(event.pointerId!==gesture.current.pointerId)cancel();return;}
      if(!event.isPrimary||event.button!==0||!latest.current.enabled||visibleModal())return;
      if(!(event.target instanceof Element))return;
      const source=event.target.closest<HTMLElement>(HAND_SOURCE_SELECTOR);
      if(!source)return;
      const state=readMatchStore(),cardId=source.dataset.cardId??"";
      if(state.route!=="match")return;
      const identity=handDragIdentity(state.match,state.playerId,cardId);
      const actions=handDropActions(state.match,state.playerId,cardId);
      const card=state.match?.players.find(player=>player.id===identity?.playerId)?.hand.find(candidate=>candidate.id===cardId);
      const face=source.querySelector<HTMLElement>("[data-hand-card-surface]");
      if(!identity||!card||!actions.length||!face)return;
      clearReturn();setView(null);
      const rect=rectOf(face),width=face.offsetWidth,height=face.offsetHeight;
      if(!width||!height)return;
      const start={x:event.clientX,y:event.clientY};
      gesture.current={pointerId:event.pointerId,pointerType:event.pointerType,identity,generation:matchRuntimeGeneration(),
        source,face,card,actions,start,point:start,width,height,started:false,
        offset:{x:Math.max(-width/2,Math.min(width/2,rect.left+rect.width/2-start.x)),
          y:Math.max(-height/2,Math.min(height/2,rect.top+rect.height/2-start.y))}};
    };
    const move=(event:PointerEvent)=>{
      const current=gesture.current;
      if(!current||event.pointerId!==current.pointerId)return;
      if(event.pointerType==="mouse"&&event.buttons===0){cancel();return;}
      current.point={x:event.clientX,y:event.clientY};
      if(!current.started){
        if(!dragThresholdReached(current.start,current.point,current.pointerType))return;
        if(!valid(current)||!measureTargets(current.actions)?.targets.length){cancel();return;}
        current.started=true;
        current.source.dataset.handDragging="true";
        document.documentElement.dataset.cardDragActive="true";
        window.dispatchEvent(new Event(PREVIEW_CLEAR_EVENT));
        latest.current.onError("");
        latest.current.onActiveChange(true);
        try{current.source.setPointerCapture(current.pointerId);}catch{/* document listeners remain active */}
      }
      event.preventDefault();schedule();
    };
    const up=(event:PointerEvent)=>{
      const current=gesture.current;
      if(!current||event.pointerId!==current.pointerId)return;
      if(!current.started){gesture.current=null;return;}
      event.preventDefault();
      const geometry=valid(current)?measureTargets(current.actions):null;
      const action=geometry?hoveredTarget(geometry,{x:event.clientX,y:event.clientY}):null;
      finish(current,!action&&Boolean(geometry));
      if(action){
        const point={x:event.clientX+current.offset.x,y:event.clientY+current.offset.y};
        const cardId=current.identity.cardId;
        pendingDropId=cardId;returnSource=current.source;
        current.source.dataset.handDragging="true";
        setView({card:current.card,width:current.width,height:current.height,point,targets:[],hovered:null,returning:false});
        const clearPending=()=>{if(!alive||pendingDropId!==cardId)return;clearReturn();setView(null);};
        pendingTimer=window.setTimeout(clearPending,8000);
        animation.rememberDragOrigin({matchId:current.identity.matchId,gameNumber:current.identity.gameNumber,version:current.identity.version,cardId,rect:{left:point.x-current.width/2,top:point.y-current.height/2,width:current.width,height:current.height,rotation:0},onClaim:clearPending});
        // Revalidation and command locking also happen in the shared gameplay
        // handler. Never move a card in local state optimistically.
        void latest.current.onDrop(current.identity,action,current.generation).then(()=>{
          // A staged payment/target choice may not move the card. Let the
          // authoritative layout commit claim its origin first, then settle.
          if(pendingDropId===cardId){window.clearTimeout(pendingTimer);pendingTimer=window.setTimeout(clearPending,120);}
        }).catch(cause=>{
          if(pendingDropId===cardId){
            clearReturn();
            if(alive&&current.face.isConnected&&!latest.current.reducedMotion){
              current.source.dataset.handDragging="true";animateReturn(current,point);
            }else if(alive)setView(null);
          }
          if(alive&&current.generation===matchRuntimeGeneration())latest.current.onError(cause instanceof Error?cause.message:"The card action could not be completed.");
        });
      }
    };
    const cancelPointer=(event:PointerEvent)=>{if(gesture.current?.pointerId===event.pointerId)cancel();};
    const click=(event:MouseEvent)=>{
      if(suppressClick&&event.detail!==0){suppressClick=false;event.preventDefault();event.stopImmediatePropagation();}
    };
    const key=(event:KeyboardEvent)=>{
      if(event.key==="Escape"&&gesture.current?.started){event.preventDefault();event.stopImmediatePropagation();cancel();}
    };
    const menu=(event:MouseEvent)=>{if(gesture.current?.started)event.preventDefault();};
    const visibility=()=>{if(document.hidden)cancel();};
    // Resize/zoom invalidates the grabbed offset; cancellation is safer than
    // accepting a drop based on pre-resize geometry. Layout still remeasures
    // on every active frame and at release.
    const resize=()=>cancel();
    window.addEventListener("pointerdown",down,true);
    window.addEventListener("pointermove",move,{capture:true,passive:false});
    window.addEventListener("pointerup",up,true);
    window.addEventListener("pointercancel",cancelPointer,true);
    window.addEventListener("lostpointercapture",cancelPointer,true);
    window.addEventListener("click",click,true);
    window.addEventListener("keydown",key,true);
    window.addEventListener("contextmenu",menu,true);
    window.addEventListener("blur",cancel);
    window.addEventListener("resize",resize);
    window.visualViewport?.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",visibility);
    return()=>{
      alive=false;cancelCurrent.current=()=>undefined;
      const current=gesture.current;gesture.current=null;
      if(current){removeCapture(current);current.source.removeAttribute("data-hand-dragging");if(current.started)latest.current.onActiveChange(false);}
      clearReturn();window.cancelAnimationFrame(frame);delete document.documentElement.dataset.cardDragActive;
      window.removeEventListener("pointerdown",down,true);window.removeEventListener("pointermove",move,true);
      window.removeEventListener("pointerup",up,true);window.removeEventListener("pointercancel",cancelPointer,true);
      window.removeEventListener("lostpointercapture",cancelPointer,true);window.removeEventListener("click",click,true);
      window.removeEventListener("keydown",key,true);window.removeEventListener("contextmenu",menu,true);
      window.removeEventListener("blur",cancel);window.removeEventListener("resize",resize);
      window.visualViewport?.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);
    };
  },[animation,runtime]);

  if(!view||typeof document==="undefined")return null;
  return createPortal(<div className={styles.overlay} data-hand-drag-overlay="true" aria-hidden="true">
    {view.targets.map(({action,rect})=><div key={action.kind} className={styles.target} data-drop-action={action.kind}
      data-drop-active={view.hovered?.kind===action.kind} style={rect}>
      <span className={styles.label}>{HAND_DROP_LABELS[action.kind]}</span>
    </div>)}
    <div className={styles.ghost} data-returning={view.returning} style={{width:view.width,height:view.height,
      "--drag-x":view.point.x+"px","--drag-y":view.point.y+"px"} as CSSProperties}>
      <ResponsiveCardImage src={view.card.art} cardType={view.card.type} alt="" ariaHidden eager draggable={false} className={styles.art}/>
    </div>
  </div>,document.body);
}
