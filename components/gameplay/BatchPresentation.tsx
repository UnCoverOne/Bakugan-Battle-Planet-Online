"use client";
import {Fragment,useMemo,useLayoutEffect,useRef,useState,type CSSProperties} from "react";
import type {MatchState} from "../../lib/game";
import {BAKUGAN_HEX_CLIP,BAKUGAN_HEX_WIDTH,BAKUGAN_HEX_HEIGHT} from "../../lib/content/card-illustration";
import {CardToken} from "../cards/CardToken";
import {LucideIcon} from "../design-system/LucideIcon";
import {useBoardChoiceHud} from "./boardChoiceHud";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf} from "./animation/events/presentationEvents";
import {batchTerminalDefinition,BATCH_LAYOUT_MS,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import {animateElement} from "./animation/primitives/elementMotion";
import {orderedBatchEffects,batchEffectStatus,batchEffectIsPublic,batchTargeting,batchTokenLabel,type BatchVisualEffect,type BatchVisualTerminal,type BatchStatus} from "./batchPresentationState";
import styles from "./BatchPresentation.module.css";

type BatchItem={effect:BatchVisualEffect;status:BatchStatus;terminal:boolean};
type MotionHandle={cancel:()=>void};
function Token({item,local,next,blocked,remaining}:{item:BatchItem;local:boolean;next:boolean;blocked:boolean;remaining:number}){
  const {effect,status,terminal}=item;
  const visible=batchEffectIsPublic(effect);
  const label=batchTokenLabel(effect,status,next);
  const inspectable=!terminal&&visible;
  return <figure className={styles.batchEffect} data-owner={local?"player":"opponent"} data-status={status}
    data-next={next} data-batch-terminal={terminal?"true":undefined}
    data-rule-object-id={terminal?undefined:effect.id} data-card-id={inspectable?effect.card.id:undefined}
    role="img" aria-label={label} tabIndex={blocked||terminal||!visible?-1:0}>
    <div className={styles.tokenBody}>
      {remaining>0&&<div className={styles.stack} aria-hidden="true"><span/><span/></div>}
      {next&&status==="pending"&&<span className={styles.next} aria-hidden="true"><LucideIcon name="chevron-down" size={18}/></span>}
      <div className={styles.frame} style={{clipPath:BAKUGAN_HEX_CLIP,aspectRatio:BAKUGAN_HEX_WIDTH+" / "+BAKUGAN_HEX_HEIGHT}}>
        {visible?<CardToken card={effect.card} className={styles.art}/>:<span className={styles.hiddenArt}><LucideIcon name="lock" size={24}/></span>}
      </div>
      {(effect.kind!=="card"||effect.alternateWin)&&<span className={styles.kind} aria-hidden="true">
        {effect.kind==="trigger"&&<LucideIcon name="zap" size={15}/>}
        {effect.kind==="copy"&&<LucideIcon name="copy" size={15}/>}
        {effect.alternateWin&&<LucideIcon name="lock" size={15}/>}
      </span>}
      {status!=="pending"&&<span className={styles.status} aria-hidden="true">
        {status==="resolving"?<LucideIcon name="loader-circle" size={22}/>:status==="decision"?<LucideIcon name="circle-help" size={22}/>:status==="resolved"?<LucideIcon name="check" size={22}/>:<LucideIcon name="circle-slash" size={22}/>}
      </span>}
      {remaining>0&&<span className={styles.count} aria-label={remaining+" additional effects"}>+{remaining}</span>}
    </div>
  </figure>;
}

export function BatchPresentation({match,playerId,presentationMode}:{match:MatchState;playerId?:string;presentationMode:"live"|"replay"}){
  const runtime=useMotionRuntime(),reduced=useReducedMotion(),transition=usePresentationTransition();
  const motionAllowed=!reduced&&(typeof document==="undefined"||!document.documentElement.hasAttribute("data-viewport-changing"));
  const localId=playerId??match.players[0]?.id;
  const boardChoice=useBoardChoiceHud();
  const activeKind=boardChoice?.matchId===match.id&&boardChoice.playerId===localId?boardChoice.targetKind:undefined;
  const targeting=batchTargeting(match,localId,presentationMode,activeKind);
  const decisionPanel=presentationMode==="live"&&boardChoice?.matchId===match.id&&boardChoice.playerId===localId&&["options","order","trigger-order","deck-browser"].includes(boardChoice.presentation??"");
  const blocked=targeting==="board"||decisionPanel;
  const [collapsed,setCollapsed]=useState(false);
  const [departures,setDepartures]=useState<BatchVisualTerminal[]>([]);
  const consumed=useRef<typeof transition|null>(null);
  const scroller=useRef<HTMLDivElement>(null);
  const root=useRef<HTMLElement>(null);
  const oldRects=useRef(new Map<string,DOMRect>());
  const pendingEntries=useRef(new Set<string>());
  const pendingTop=useRef<string|undefined>(undefined);
  const exitsRunning=useRef(new Map<string,MotionHandle>());
  const running=useRef(new Map<string,MotionHandle>());
  const layoutGeneration=useRef(0);
  const lastLayout=useRef("");
  const firstRender=useRef(true);
  const scope=match.id+":"+match.gameNumber,live=useMemo(()=>orderedBatchEffects(match),[match]);
  const effectiveCollapsed=collapsed&&targeting!=="batch";
  const fresh=consumed.current!==transition,forward=transition.continuity==="adjacent";
  const terminalEvents=useMemo(()=>fresh&&forward?eventsOf(transition,"batch-terminal"):[],[fresh,forward,transition]);
  const newExits=useMemo(()=>terminalEvents.map(event=>event.payload.departure),[terminalEvents]);
  // Match snapshots, not DOM removals, determine the transition. Do not animate
  // the initial mount, backward seeks, undo or unknown legacy outcomes.
  useLayoutEffect(()=>{
    if(consumed.current===transition)return;consumed.current=transition;
    if(!forward){
      pendingEntries.current.clear();pendingTop.current=undefined;
      const handles=[...exitsRunning.current.values(),...running.current.values()];
      exitsRunning.current.clear();running.current.clear();
      for(const item of handles)item.cancel();
      oldRects.current.clear();firstRender.current=true;
      setDepartures([]);return;
    }
    const entries=eventsOf(transition,"batch-added"),now=new Set(live.map(e=>e.id));
    pendingTop.current=live[0]&&entries.some(event=>event.payload.effectId===live[0].id)?live[0].id:undefined;
    // Physical card arrivals already use the shared flight renderer.
    pendingEntries.current=new Set(entries.filter(event=>!event.payload.physical||!event.payload.public).map(event=>event.payload.effectId));
    const completed=newExits;
    setDepartures(items=>[...items.filter(e=>!now.has(e.id)&&!completed.some(c=>c.id===e.id)),...completed]);
    for(const event of terminalEvents){
      const exit=event.payload.departure;
      exitsRunning.current.get(exit.id)?.cancel();
      const handle:MotionHandle={cancel:()=>undefined};
      exitsRunning.current.set(exit.id,handle);
      handle.cancel=dispatchPresentation(runtime,batchTerminalDefinition,event,{reduced:!motionAllowed},{
        onFrame:progress=>{
          const token=scroller.current?.querySelector<HTMLElement>(`[data-batch-layout-id="${CSS.escape(exit.id)}"] [data-batch-terminal="true"]`);
          token?.style.setProperty("--batch-progress",String(motionAllowed?progress:0));
        },onSettle:()=>{if(exitsRunning.current.get(exit.id)===handle){exitsRunning.current.delete(exit.id);setDepartures(items=>items.filter(item=>item.id!==exit.id));}}});
    }
  },[transition,runtime,forward,live,newExits,terminalEvents,motionAllowed]);
  useLayoutEffect(()=>()=>{const exiting=[...exitsRunning.current.values()],moving=[...running.current.values()];exitsRunning.current.clear();running.current.clear();for(const item of [...exiting,...moving])item.cancel();},[runtime]);
  useLayoutEffect(()=>{if(reduced){for(const item of [...running.current.values(),...exitsRunning.current.values()])item.cancel();}},[reduced]);
  const activeIds=new Set(live.map(e=>e.id));
  const exits=(fresh&&!forward?[]:[...departures.filter(e=>!newExits.some(n=>n.id===e.id)),...newExits]).filter(e=>!activeIds.has(e.id));
  const items:BatchItem[]=live.map(effect=>({effect,status:batchEffectStatus(match,effect),terminal:false}));
  if(targeting!=="batch"){
    for(const exit of [...exits].sort((a,b)=>a.index-b.index))items.splice(Math.min(exit.index,items.length),0,{effect:exit.effect,status:exit.status,terminal:true});
  }
  // A collapsed top token completes its terminal animation before revealing
  // the next item. During an active Batch choice all live targets are shown.
  const topExit=items.find(item=>item.terminal&&exits.some(exit=>exit.id===item.effect.id&&exit.index===0));
  const shown=effectiveCollapsed?(topExit?[topExit]:live.length?[items.find(item=>!item.terminal)!]:items.slice(0,1)):items;
  const nextId=live[0]?.id;
  const layoutSignature=shown.map(item=>item.effect.id).join("|");
  useLayoutEffect(()=>{
    const el=scroller.current;
    if(!el){oldRects.current.clear();firstRender.current=true;pendingEntries.current.clear();pendingTop.current=undefined;for(const item of [...running.current.values()])item.cancel();running.current.clear();return;}
    const layout=String(effectiveCollapsed)+":"+targeting;
    const switched=lastLayout.current!==layout;
    lastLayout.current=layout;
    const frames=Array.from(el.querySelectorAll<HTMLElement>("[data-batch-layout-id]"));
    const nextRects=new Map<string,DOMRect>();
    // Keep the new top item visible, not the most recently hovered item.
    if(!effectiveCollapsed&&nextId&&pendingTop.current===nextId)el.scrollLeft=0;
    // Capture final, untransformed positions and do not restart an animation on
    // unrelated match renders (for example during a resolving choice).
    const movingRects=new Map(frames.filter(frame=>running.current.has(frame.dataset.batchLayoutId!)).map(frame=>[frame.dataset.batchLayoutId!,frame.getBoundingClientRect()]));
    for(const item of [...running.current.values()])item.cancel();
    running.current.clear();
    for(const frame of frames){
      const id=frame.dataset.batchLayoutId!,rect=frame.getBoundingClientRect();
      nextRects.set(id,rect);
      const old=movingRects.get(id)??oldRects.current.get(id);
      const entering=pendingEntries.current.has(id);
      if((!firstRender.current||entering)&&(!switched||entering)&&motionAllowed&&typeof frame.animate==="function"){
        const dx=old?old.left-rect.left:0;
        const dy=old?old.top-rect.top:0;
        if(entering||Math.abs(dx)>.5||Math.abs(dy)>.5){
          const local=frame.dataset.owner==="player";
          const handle:MotionHandle={cancel:()=>undefined};
          running.current.set(id,handle);
          handle.cancel=animateElement(runtime,frame,`batch-layout:${scope}:${id}:${++layoutGeneration.current}`,`batch-layout:${scope}:${id}`,entering
            ?[{transform:`translateY(${local?54:-54}px)`,opacity:0},{transform:"translateY(0)",opacity:1}]
            :[{transform:`translate(${dx}px,${dy}px)`},{transform:"translate(0,0)"}],BATCH_LAYOUT_MS,
            ()=>{if(running.current.get(id)===handle)running.current.delete(id);});
        }
      }
    }
    oldRects.current=nextRects;pendingEntries.current.clear();pendingTop.current=undefined;firstRender.current=false;
  },[layoutSignature,effectiveCollapsed,targeting,nextId,runtime,scope,motionAllowed]);
  // An inspection focus cannot continue to obstruct a board target.
  useLayoutEffect(()=>{
    if(blocked&&root.current?.contains(document.activeElement)&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
  },[blocked]);
  if(!shown.length)return null;
  return <aside ref={root} id="active-batch-hud" className={styles.batchHud} aria-label={live.length+" effects in the Batch"} data-zone-kind="batch" data-batch-presentation="true" data-batch-pass-through={blocked?"true":undefined} data-collapsed={effectiveCollapsed}
    style={{"--batch-hex":BAKUGAN_HEX_CLIP} as CSSProperties} data-reduced-motion={reduced}>
    <div ref={scroller} id="batch-token-sequence" className={styles.batchRow} aria-label="Resolution order, left to right" role="group">
      {shown.map((item,index)=><Fragment key={item.effect.id}>
        <div className={styles.slot} data-batch-layout-id={item.effect.id} data-owner={item.effect.controllerId===localId?"player":"opponent"}>
          <Token item={item} local={item.effect.controllerId===localId} next={!item.terminal&&item.effect.id===nextId} blocked={blocked} remaining={effectiveCollapsed&&!item.terminal?Math.max(0,live.length-1):0}/>
        </div>
        {index<shown.length-1&&<span className={styles.arrow} aria-hidden="true"><LucideIcon name="arrow-right" size={17}/></span>}
      </Fragment>)}
    </div>
    {live.length>0&&<button type="button" className={styles.collapse} disabled={blocked||targeting==="batch"} aria-label={effectiveCollapsed?"Expand Batch":"Collapse Batch"} title={effectiveCollapsed?"Expand Batch":"Collapse Batch"} aria-controls="batch-token-sequence" aria-expanded={!effectiveCollapsed} onClick={()=>setCollapsed(v=>!v)}><LucideIcon name={effectiveCollapsed?"chevron-up":"chevron-down"} size={19}/></button>}
  </aside>;
}
