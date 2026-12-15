"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,type CSSProperties} from "react";
import type {MatchState} from "../../lib/game";
import {CardToken} from "../cards/CardToken";
import {GameSymbol} from "../cards/GameEffectText";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {rollPresentationViews} from "./rollPresentationView";
import type {RollPresentationPhase} from "./bakuCorePresentationState";
import {useRollVisualElapsed} from "./BakuCorePresentation";
import {ROLL_MOTION,rollPanelPose,rollPanelCorePose} from "./rollMagneticMotion";
import styles from "./RollResultLayer.module.css";
import {rollResultLayout} from "./rollResultLayout";

/** Non-modal territory annotations following the shared presentation timeline. */
export function RollResultLayer({match,playerId,phase,hasTransfer=true,board,scope,reducedMotion=false,dismissResults}:{match:MatchState;playerId?:string;phase:RollPresentationPhase;hasTransfer?:boolean;board:HTMLElement;scope:HTMLElement|Document;reducedMotion?:boolean;dismissResults?:()=>boolean}){
  const elapsed=useRollVisualElapsed(),root=useRef<HTMLDivElement>(null);
  const visible=phase==="results"||phase==="transfer"&&!reducedMotion&&elapsed<ROLL_MOTION.resultExit;
  const measureRef=useRef<(()=>void)|null>(null);
  const lastResultElapsed=useRef(ROLL_MOTION.resultReveal+ROLL_MOTION.resultHold);
  const shownAt=phase==="transfer"?lastResultElapsed.current:elapsed;
  const pose=rollPanelPose(phase,elapsed,hasTransfer,reducedMotion,lastResultElapsed.current);
  const views=useMemo(()=>rollPresentationViews(match,playerId),[match,playerId]);
  useLayoutEffect(()=>{if(phase==="results")lastResultElapsed.current=elapsed;},[phase,elapsed]);
  useLayoutEffect(()=>{
    const overlay=root.current;if(!overlay||!visible)return;
    const panels=Array.from(overlay.querySelectorAll<HTMLElement>("[data-owner]"));
    const measure=()=>{
      const b=board.getBoundingClientRect(),o=overlay.getBoundingClientRect();
      if(!b.width||!b.height||!o.width||!o.height)return;
      const sx=overlay.clientWidth/o.width,sy=overlay.clientHeight/o.height;
      const left=Math.max(b.left,o.left,0),right=Math.min(b.right,o.right,innerWidth);
      if(right<=left)return;
      const center=(left+right)/2;
      overlay.style.setProperty("--roll-center",((center-o.left)*sx)+"px");
      overlay.style.setProperty("--roll-available-width",((right-left)*sx)+"px");
      overlay.style.setProperty("--roll-cqw",((right-left)*sx/100)+"px");
      overlay.dataset.compact=String(right-left<=760);
      overlay.dataset.short=String(b.height<=500&&b.width>b.height);
      const half=Math.max(0,...panels.map(p=>p.offsetWidth/sx/2));
      const rects=(selector:string)=>Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(e=>getComputedStyle(e).visibility!=="hidden").map(e=>e.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0&&r.left<center+half&&r.right>center-half);
      const upper=rects('[data-hud-region="opponent"],[data-hud-region="progression"]');
      const lower=rects('[data-hud-region="player"],[data-hud-region="action"],[data-hud-region="context"]');
      const safeTop=Math.max(b.top,o.top,0,...upper.map(r=>r.bottom))+8;
      const safeBottom=Math.min(b.bottom,o.bottom,innerHeight,...lower.map(r=>r.top))-8;
      const upperCards=rects('[data-zone-kind="hand"][data-zone-owner="opponent"] [data-hand-card-surface]');
      const lowerCards=rects('[data-zone-kind="hand"][data-zone-owner="player"] [data-hand-card-surface]');
      const handTop=Math.max(safeTop,...upperCards.map(r=>r.bottom+8));
      const handBottom=Math.min(safeBottom,...lowerCards.map(r=>r.top-8));
      const fit=rollResultLayout(safeTop,Math.max(safeTop+1,safeBottom),handTop,handBottom,panels.map(p=>({owner:p.dataset.owner as "opponent"|"player",height:p.offsetHeight/sy})),18);
      overlay.dataset.stacked=String(fit.stacked);
      for(const p of panels){
        const y=fit.positions[p.dataset.owner as "opponent"|"player"];
        if(y!==undefined)p.style.top=((y-o.top)*sy)+"px";
        p.style.setProperty("--roll-result-scale",String(fit.scale));
      }
      overlay.dataset.positioned="true";
    };
    // The shared frame clock updates live geometry while the presentation runs.
    // ResizeObserver also keeps a paused replay correctly laid out.
    measureRef.current=measure;measure();
    const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(measure):null;
    observer?.observe(board);observer?.observe(overlay);panels.forEach(p=>observer?.observe(p));
    window.addEventListener("resize",measure);
    return()=>{measureRef.current=null;observer?.disconnect();window.removeEventListener("resize",measure);};
  },[board,scope,visible,match,playerId]);
  useLayoutEffect(()=>{measureRef.current?.();},[elapsed]);
  useEffect(()=>{
    if(phase!=="results"||!dismissResults)return;
    const utility=(target:EventTarget|null)=>target instanceof Element&&Boolean(target.closest('#match-chat-panel,#match-event-log-panel,[aria-label="Match communication controls"],input,textarea,select,[contenteditable=true],dialog,[role=dialog]'));
    const click=(event:MouseEvent)=>{
      const target=event.target;
      if(event.button!==0||utility(target)||!(target instanceof Element))return;
      if(!board.contains(target)&&!target.closest('[data-hud-region="player"],[data-hud-region="opponent"],[data-hud-region="action"],[data-hud-region="context"],[data-roll-presentation="results"]'))return;
      if(dismissResults()){event.preventDefault();event.stopImmediatePropagation();}
    };
    const key=(event:KeyboardEvent)=>{
      if(event.key!=="Escape"||event.repeat||utility(event.target)||document.querySelector('dialog[open],[role=dialog][aria-modal=true]'))return;
      if(dismissResults()){event.preventDefault();event.stopImmediatePropagation();}
    };
    window.addEventListener("click",click,true);window.addEventListener("keydown",key,true);
    return()=>{window.removeEventListener("click",click,true);window.removeEventListener("keydown",key,true);};
  },[phase,board,dismissResults]);
  if(!visible)return null;
  return <div ref={root} className={styles.overlay} data-roll-presentation={phase} data-roll-dismissible={phase==="results"&&Boolean(dismissResults)} aria-hidden={phase==="transfer"||undefined} data-reduced-motion={reducedMotion}>
    {views.map(view=><article key={view.outcome.playerId} className={styles.panel} data-owner={view.owner}
      style={{"--roll-accent":view.colors.at(-1),"--roll-accent-start":view.colors[0],"--roll-panel-progress":pose.opacity,"--roll-panel-entry":pose.entry,"--roll-outcome-progress":pose.outcome,"--roll-accent-flash":view.cores.length?pose.accent:0} as CSSProperties}
      role="status" aria-label={[view.owner==="player"?"You":"Opponent",view.name,view.headline,view.secondary,view.contested?"Contested Core lost":null,view.secondaryYielded?"Second Core lost":null,...view.cores.map(p=>p.core.name)].filter(Boolean).join(", ")}>
      {view.card?<CardToken card={view.card} className={styles.token}/>:null}
      <div className={styles.copy}>
        <div className={styles.identity}>{view.factions.map(f=><GameSymbol key={f} token={"["+f+"]"} className={styles.faction}/>)}<strong>{view.name}</strong></div>
        <strong className={styles.outcome}>{view.headline}</strong>
        {(view.secondary||view.contested||view.secondaryYielded||view.outcome.rerollSource)&&<div className={styles.qualifiers}>
          {view.secondary&&<span>{view.secondary}</span>}
          {view.contested&&<span>Contested Core Lost</span>}
          {view.secondaryYielded&&<span>Second Core Lost</span>}
          {view.outcome.rerollSource&&<span>Reroll</span>}
        </div>}
      </div>
      {view.cores.length>0&&<div className={styles.cores}>{view.cores.map((p,i)=><BakuCoreArt key={p.cell} core={p.core} className={styles.core} title={p.core.name} style={{"--roll-core-progress":rollPanelCorePose(shownAt,i,reducedMotion).opacity,"--roll-core-scale":rollPanelCorePose(shownAt,i,reducedMotion).scale} as CSSProperties} draggable={false}/>)}</div>}
    </article>)}
  </div>;
}
