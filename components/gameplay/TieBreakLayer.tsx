"use client";

import {useEffectEvent,useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../lib/game";
import {TIE_BREAK_PRESENTATION_MS} from "../../lib/manualTieBreak";
import {useReducedMotion} from "../application/useReducedMotion";
import {OriginalImage} from "../media/OriginalImage";
import {CardArt} from "../cards/CardArt";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf,type PresentationEvent} from "./animation/events/presentationEvents";
import {dispatchPresentation,tieBreakDefinition,tieBreakSceneDefinition,tieBreakTimeline} from "./animation/definitions/presentationDefinitions";
import type {PresentationResources} from "./animation/core/motionRuntime";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {resolveAnchor,type MotionRect} from "./animation/geometry/boardAnchors";
import {TIE_BREAK_MOTION as T,tieBreakArrivalPose,tieBreakComparison,tieBreakDeparturePose,tieBreakLayout,type TieBreakBox,type TieBreakOwner,type TieBreakSide,type TieBreakView} from "./tieBreakPresentationState";
import styles from "./TieBreakLayer.module.css";

const CARD_BACK="/assets/cards/card-back.png";
const clamp=(p:number)=>Math.max(0,Math.min(1,p));
type Props={match:MatchState|null;playerId?:string;mode?:"live"|"replay";portalRoot?:HTMLElement|null};
type Scene={event:PresentationEvent<"tie-break">;view:TieBreakView;starts:Record<string,number>;elapsed:number;arrival:number;depart:number;end:number;announcementStart:number;motion:boolean;staticResult:boolean};
type Geometry={layout:ReturnType<typeof tieBreakLayout>;deck:Partial<Record<TieBreakOwner,MotionRect>>;discard:Partial<Record<TieBreakOwner,MotionRect>>;origin:{left:number;top:number}};
const box=(r:DOMRect):TieBreakBox=>({left:r.left,top:r.top,width:r.width,height:r.height});
const cardProgress=(scene:Scene,side:TieBreakSide)=>clamp((scene.starts[side.id]??1)+scene.elapsed/T.arrival);
const isDeparture=(scene:Scene)=>scene.view.outcome!=="waiting"&&!scene.staticResult&&scene.elapsed>=scene.depart;
const comparisonVisible=(scene:Scene)=>scene.view.outcome!=="waiting"&&(scene.staticResult||scene.elapsed>=scene.arrival)&&!isDeparture(scene);
const cardRect=(rect:MotionRect):MotionRect=>({...rect,left:rect.left+rect.width*.05,top:rect.top+rect.height*.05,width:rect.width*.9,height:rect.height*.9});
function settled(event:PresentationEvent<"tie-break">):Scene{const {view}=event.payload;return {event,view,starts:Object.fromEntries(view.sides.map(s=>[s.id,1])),elapsed:0,arrival:0,depart:Infinity,end:0,announcementStart:1,motion:false,staticResult:view.outcome!=="waiting"};}

/** The match snapshot owns rules and public reveals. One clock owns this visual
 * sequence, including both legs of each physical card; no dialog or input. */
export function TieBreakLayer({match,playerId,mode="live",portalRoot}:Props){
  const runtime=useMotionRuntime(),reduced=useReducedMotion();
  const [root,setRoot]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>{setRoot(mode==="replay"?portalRoot??null:document.body);},[mode,portalRoot]);
  const [scene,setScene]=useState<Scene|null>(null),liveScene=useRef<Scene|null>(null);
  const transition=usePresentationTransition(),descriptor=transition.tieBreak;
  const observation=useRef<{transition:typeof transition;root:HTMLElement;reduced:boolean}|null>(null);
  const latestDescriptor=useRef(descriptor);latestDescriptor.current=descriptor;
  const task=useRef<{cancel?:()=>void}|null>(null);
  const latest=useRef(match);latest.current=match;
  const viewer=playerId??match?.players[0]?.id;
  const paint=(next:Scene|null)=>{liveScene.current=next;setScene(next);};
  const stop=()=>{const old=task.current;task.current=null;old?.cancel?.();};
  const blocked=!descriptor;

  useLayoutEffect(()=>{
    if(!root||!match){stop();observation.current=null;paint(null);return;}
    const before=observation.current;
    if(before?.transition===transition&&before.root===root&&before.reduced===reduced)return;
    const adjacent=Boolean(before&&before.root===root&&before.reduced===reduced&&transition.continuity==="adjacent");
    observation.current={transition,root,reduced};
    if(!descriptor){stop();paint(null);return;}
    const event=adjacent?eventsOf(transition,"tie-break")[0]:undefined;
    const fresh=Boolean(event),sceneEvent=event??descriptor;
    const view=sceneEvent.payload.view,old=liveScene.current;
    // A previous equal-cost pair may finish its short presentation while the
    // next legal decision is already available. A new reveal takes precedence.
    if(adjacent&&old?.view.scope===view.scope&&old.view.outcome==="equal"&&view.outcome==="waiting"&&view.round===old.view.round+1&&view.sides.every(s=>!s.reveal))return;
    if(adjacent&&!fresh&&(!old||old.view.key===view.key))return;
    stop();
    if(document.hidden){paint(view.outcome==="waiting"?settled(descriptor):null);return;}
    const animate=fresh&&!reduced;
    const starts:Record<string,number>={};
    for(const side of view.sides){
      if(!side.reveal){starts[side.id]=1;continue;}
      const existing=old?.view.scope===view.scope?old.view.sides.find(s=>s.id===side.id&&s.reveal?.card.id===side.reveal?.card.id):undefined;
      starts[side.id]=animate?(existing&&old?cardProgress(old,existing):0):1;
    }
    const arrival=animate?Math.max(0,...Object.values(starts).map(p=>(1-p)*T.arrival)):0;
    const announcementStart=animate&&old?.view.scope!==view.scope?0:1;
    if(mode==="replay"&&!fresh){paint(settled(descriptor));return;}
    const remaining=view.outcome==="resolved"&&mode==="live"?Math.max(0,(view.resolvedAt??Date.now())+TIE_BREAK_PRESENTATION_MS-Date.now()):Infinity;
    if(remaining<=0){paint(null);return;}
    const timeline=tieBreakTimeline(view.outcome,arrival,announcementStart===0,animate,remaining,fresh);
    const {end}=timeline;
    const initial:Scene={event:sceneEvent,view,starts,elapsed:0,...timeline,announcementStart,motion:animate,staticResult:false};
    paint(initial);
    if(end<=0)return;
    const job:{cancel?:()=>void}={};task.current=job;
    job.cancel=dispatchPresentation(runtime,tieBreakDefinition(end,initial.arrival),sceneEvent,{reduced,attemptId:runtime.nextId(sceneEvent.id),audio:fresh},{
      onFrame:p=>{if(task.current===job)paint({...initial,elapsed:p*end});},
      onSettle:()=>{
        if(task.current!==job)return;
        task.current=null;
        const current=latestDescriptor.current;
        if(!current||current.payload.view.scope!==view.scope){paint(null);return;}
        if(current.payload.outcome==="waiting")paint(settled(current));
        else paint(null);
      }
    });
  },[match,root,reduced,mode,descriptor,transition,runtime]);
  useLayoutEffect(()=>()=>{stop();liveScene.current=null;observation.current=null;},[runtime]);

  const scope=scene?.view.scope??"";
  const [geometry,setGeometry]=useState<Geometry|null>(null);
  useLayoutEffect(()=>{
    if(!root||!scope||!viewer){setGeometry(null);return;}
    const board=root.querySelector<HTMLElement>('[data-gameplay-surface="true"]');
    const viewport=root.querySelector<HTMLElement>("[data-persistent-gameplay-hud]");
    if(!board){setGeometry(null);return;}
    const update=()=>{
      const current=latest.current;if(!current)return;
      const boardRect=board.getBoundingClientRect();
      if(boardRect.width<=0||boardRect.height<=0){setGeometry(null);return;}
      const tracker=root.querySelector<HTMLElement>('[data-turn-progress-tracker]')?.getBoundingClientRect();
      const dock=root.querySelector<HTMLElement>('[data-brawl-scoreboard] aside[aria-label="Brawl Preview"]')?.getBoundingClientRect();
      const local=current.players.find(p=>p.id===viewer),opponent=current.players.find(p=>p.id!==viewer);
      if(!local||!opponent)return;
      const deck:Geometry["deck"]={},discard:Geometry["discard"]={};
      for(const [owner,id] of [["player",local.id],["opponent",opponent.id]] as const){
        const source=resolveAnchor({ownerId:id,zone:"deck"},viewer,root),target=resolveAnchor({ownerId:id,zone:"discard"},viewer,root);
        if(source)deck[owner]=cardRect(source.rect);if(target)discard[owner]=cardRect(target.rect);
      }
      const rootRect=mode==="replay"?root.getBoundingClientRect():null;
      const deckZone=board.querySelector<HTMLElement>('[data-zone-id="player-deck"]')?.getBoundingClientRect();
      const layout=tieBreakLayout(box(boardRect),deckZone?.width??(deck.player?.width??boardRect.width*.075),viewport?.clientWidth??rootRect?.width??window.innerWidth,dock?box(dock):null,tracker?.bottom);
      setGeometry({layout,deck,discard,origin:{left:rootRect?.left??0,top:rootRect?.top??0}});
    };
    update();
    const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(update);
    observer?.observe(board);
    if(viewport)observer?.observe(viewport);
    window.addEventListener("gameplay-viewport-moved",update);
    const dock=root.querySelector('[data-brawl-scoreboard] aside[aria-label="Brawl Preview"]');if(dock)observer?.observe(dock);
    const tracker=root.querySelector('[data-turn-progress-tracker]');if(tracker)observer?.observe(tracker);
    window.addEventListener("resize",update);window.visualViewport?.addEventListener("resize",update);
    return()=>{observer?.disconnect();window.removeEventListener("gameplay-viewport-moved",update);window.removeEventListener("resize",update);window.visualViewport?.removeEventListener("resize",update);};
  },[root,scope,viewer,mode,match?.version]);

  // Keep the authoritative discard counts and interaction target intact.
  // Conceal only the exact card face currently owned by this presentation.
  const sceneResources=useRef<PresentationResources|null>(null);
  const identity=scene?.view.sides.map(s=>s.reveal?.card.id??"").join("|")??"";
  const geometryReady=Boolean(geometry);
  const comparing=Boolean(scene&&geometry&&comparisonVisible(scene)&&!blocked);
  const presentScene=useEffectEvent(()=>{
    if(!root||!scene||!viewer||!geometryReady||!match||blocked)return;
    let disposed=false;
    const cancel=dispatchPresentation(runtime,tieBreakSceneDefinition(runtime.nextId("tie-break-scene:"+scope)),scene.event,{reduced},{
      acquire:resources=>{
        sceneResources.current=resources;
        resources.own(()=>{if(sceneResources.current===resources)sceneResources.current=null;});
        for(const side of scene.view.sides){
          const id=side.reveal?.card.id;if(!id)continue;
          if(match.players.find(p=>p.id===side.id)?.discard.some(c=>c.id===id))resources.hide(resolveAnchor({ownerId:side.id,zone:"discard",cardId:id},viewer,root)?.element??null);
        }
      },onFrame:()=>{},onSettle:()=>{if(!disposed){stop();paint(null);}}
    });
    return()=>{disposed=true;cancel();};
  });
  useLayoutEffect(()=>{return presentScene();
  },[root,scope,identity,viewer,match?.version,geometryReady,blocked,runtime]);
  useLayoutEffect(()=>{if(comparing)return sceneResources.current?.focus("subtle");},[comparing,root,scope,identity,viewer,match?.version,geometryReady,blocked,runtime]);
  if(!root||!scene||!geometry||blocked)return null;
  const {view}=scene,{layout,origin}=geometry;
  const compare=comparisonVisible(scene),departing=isDeparture(scene);
  const winner=compare?view.winnerId:undefined;
  const position=(r:TieBreakBox)=>({left:r.left-origin.left,top:r.top-origin.top,width:r.width,height:r.height});
  const announcementOpacity=(scene.announcementStart===0?clamp(scene.elapsed/T.announcement):1)*
    (view.outcome==="resolved"&&departing?clamp((scene.end-scene.elapsed)/T.exit):1);
  const message=compare||departing?(view.outcome==="equal"?"Equal Energy costs. Flip again.":(view.sides.find(s=>s.id===view.winnerId)?.name??"The higher cost")+" is Victor."):
    view.outcome==="resolved"?"Comparing Energy costs.":view.sides.some(s=>s.reveal)?"Waiting for remaining flip.":"Highest Energy cost wins.";
  return createPortal(<div className={styles.layer} data-tie-break-presentation data-mode={mode}>
    <div className={styles.announcement} style={{...position(layout.heading),opacity:announcementOpacity}}>
      <OriginalImage src={view.stat==="B-Power"?"/assets/symbols/b-power.svg":"/assets/symbols/damage.svg"} alt="" draggable={false} className={styles.headingGlyph}/>
      <div className={styles.copy}><strong>{view.stat} Tie Break</strong><small>Highest Energy cost wins</small></div>
    </div>
    {view.sides.map(side=>{
      if(!side.reveal)return null;
      const target=layout[side.owner],p=cardProgress(scene,side);
      const source=geometry.deck[side.owner],destination=geometry.discard[side.owner];
      const stillDiscard=match?.players.find(player=>player.id===side.id)?.discard.some(card=>card.id===side.reveal?.card.id);
      if(departing&&!stillDiscard)return null;
      const pose=departing&&destination?tieBreakDeparturePose(target,destination,clamp((scene.elapsed-scene.depart)/Math.max(1,scene.end-scene.depart))):
        source&&p<1?tieBreakArrivalPose(source,target,p):{...target,rotation:0,flipScale:1,face:true};
      const ready=p>=1&&!departing;
      const isWinner=winner===side.id;
      const pulse=compare&&!reduced?1+.12*Math.sin(Math.PI*clamp((scene.elapsed-scene.arrival)/T.emphasis)):1;
      const start=scene.starts[side.id]??1;
      const costOpacity=scene.motion&&start<1?clamp((scene.elapsed-(1-start)*T.arrival)/T.cost):1;
      return <div key={side.id+":"+side.reveal.card.id} data-tie-break-side={side.owner}>
        <div className={styles.owner} style={{left:target.left-origin.left,top:target.top-origin.top-layout.labelHeight,width:target.width,height:layout.labelHeight,visibility:ready?"visible":"hidden"}}>{side.name}</div>
        <TieBreakCard side={side} pose={pose} origin={origin} winner={isWinner&&ready}/>
        {ready&&<div className={styles.cost} data-winner={isWinner} style={{left:target.left-origin.left,top:target.top-origin.top+target.height,width:target.width,height:layout.costHeight,filter:"brightness("+pulse+")",opacity:costOpacity}}>
          <div className={styles.value}><span className={styles.energyGlyph} aria-hidden="true"/><strong>{side.reveal.cost}</strong></div>
          <small>{side.reveal.card.cost==="X"?"X counts as 0":"Energy cost"}</small>
        </div>}
        {ready&&isWinner&&<div className={styles.victor} style={{left:target.left-origin.left,top:target.top-origin.top+target.height+layout.costHeight,width:target.width,height:layout.resultHeight}}><span className={styles.victorGlyph} aria-hidden="true"/>Victor</div>}
      </div>;
    })}
    {compare&&<div className={styles.comparison} style={{left:layout.center-origin.left-layout.gap/2,top:layout.player.top-origin.top+layout.player.height,width:layout.gap,height:layout.costHeight}}>{tieBreakComparison(view)}</div>}
    {compare&&view.outcome==="equal"&&<div className={styles.equal} style={{left:layout.opponent.left-origin.left,top:layout.player.top-origin.top+layout.player.height+layout.costHeight,width:layout.player.left+layout.player.width-layout.opponent.left,height:layout.resultHeight}}>Flip Again</div>}
    <span className={styles.sr} role="status" aria-live="polite" aria-atomic="true">{view.stat} Tie Break. {view.sides.filter(s=>s.reveal).map(s=>s.name+" revealed "+(s.reveal!.card.displayName||s.reveal!.card.name)+", "+s.reveal!.cost+" Energy.").join(" ")} {message}</span>
  </div>,root);
}
function TieBreakCard({side,pose,origin,winner}:{side:TieBreakSide;pose:ReturnType<typeof tieBreakArrivalPose>;origin:{left:number;top:number};winner:boolean}){
  const [loaded,setLoaded]=useState(false);
  const card=side.reveal!.card;
  const face=pose.face&&loaded;
  return <div className={styles.card} data-tie-break-card-id={card.id} data-winner={winner} style={{left:pose.left-origin.left,top:pose.top-origin.top,width:pose.width,height:pose.height,transform:"rotate("+pose.rotation+"deg) scaleX("+pose.flipScale+")"}}>
    <OriginalImage className={styles.art} src={CARD_BACK} alt="" draggable={false} style={{visibility:face?"hidden":"visible"}}/>
    <CardArt className={styles.art} src={card.art} cardType={card.type} presentation="physical" alt={card.displayName||card.name} draggable={false} loading="eager" onLoad={()=>setLoaded(true)} onError={()=>setLoaded(true)} style={{visibility:face?"visible":"hidden"}}/>
  </div>;
}
