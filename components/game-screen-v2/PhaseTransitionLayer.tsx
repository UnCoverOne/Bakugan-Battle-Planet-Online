"use client";

import {useId,useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../lib/game";
import {manualTieBreakState} from "../../lib/manualTieBreak";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import {useMatchSelector} from "./matchStore";
import {PhaseTransitionStepIcon} from "./PhaseTransitionStepIcon";
import {TURN_PROGRESS_PHASE_ICON_STEP_BY_KEY} from "./TurnProgressTracker";
import {turnProgressSnapshot,type TurnTransition} from "./turnProgressState";
import {PROGRESSION_TIMING as T,PROGRESSION_RESOURCES as R,announcementPlan,announcementPose,refreshAnnouncement,hudPose,bracketPose,bracketPath,observeProgress,progressionCuePolicy,progressionTargetWait,type ProgressObservation} from "./progressionPresentationState";
import {progressionTargets,type ProgressionTarget} from "./progressionTargets";
import styles from "./PhaseTransitionLayer.module.css";

type Props={match:MatchState|null;playerId?:string;mode?:"live"|"replay";portalRoot?:HTMLElement|null};
type Job={token:number;cancel?:()=>void};
const targetSignature=(targets:readonly ProgressionTarget[])=>targets.map(target=>target.key).join("|");

export function LivePhaseTransitionLayer(){
  const match=useMatchSelector(state=>state.route==="match"?state.match:null);
  const playerId=useMatchSelector(state=>state.playerId);
  return <PhaseTransitionLayer match={match} playerId={playerId}/>;
}

/** Latest-state renderer. Only the optional cue clock is consolidated; the
 * progression tracker, legal actions and rules always use the live snapshot. */
export function PhaseTransitionLayer({match,playerId,mode="live",portalRoot}:Props){
  const runtime=useMotionRuntime(),reduced=useReducedMotion(),instance=useId();
  const {rollPresentationPending}=useBakuCorePresentation();
  const [liveRoot,setLiveRoot]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>{if(mode==="live")setLiveRoot(document.body);},[mode]);
  const root=mode==="replay"?portalRoot??null:liveRoot;
  const [announcement,setAnnouncement]=useState<TurnTransition|null>(null);
  const [message,setMessage]=useState("");
  const panel=useRef<HTMLDivElement>(null),brackets=useRef<SVGPathElement>(null);
  const previous=useRef<ProgressObservation|null>(null),seen=useRef(new Set<string>());
  const content=useRef<TurnTransition|null>(null),opacity=useRef(0);
  const pulseElements=useRef<Element[]>([]);
  const targetList=useRef<ProgressionTarget[]>([]);
  const sequence=useRef(0),jobs=useRef<Partial<Record<keyof typeof R,Job>>>({});
  const current=useRef(match);current.current=match;
  const viewer=playerId??match?.players[0]?.id;
  const policy=progressionCuePolicy({rolling:rollPresentationPending,coin:Boolean(match?.pendingCoinFlip||match?.startingPlayerCoinFlip),complete:!match||match.phase==="result",choice:Boolean(match?.pendingChoice||manualTieBreakState(match)),batch:Boolean(match?.batch.length)});
  const blocked=!policy.announcement,targetBlocked=!policy.targets;
  const previousReduced=useRef(reduced);
  const scope=match?match.id+":"+match.gameNumber+":"+(viewer??""):"";
  const tracker=()=>root?.querySelector<HTMLElement>("[data-turn-progress-tracker]")??null;
  const paintPanel=(value:number,emphasis=0)=>{
    opacity.current=value;
    if(!panel.current)return;
    const rect=tracker()?.getBoundingClientRect();
    panel.current.style.opacity=String(value);
    panel.current.style.visibility=value>0&&rect?"visible":"hidden";
    panel.current.style.setProperty("--progression-content-emphasis",String(emphasis));
    if(rect){
      const base=root?.getBoundingClientRect();
      const left=mode==="replay"?(base?.left??0):0,top=mode==="replay"?(base?.top??0):0;
      const center=Math.min(window.innerWidth-8,Math.max(8,rect.left+rect.width/2));
      panel.current.style.left=(center-left)+"px";
      // On portrait the opponent identity and utility buttons form another
      // persistent row directly below progression. Keep that row readable.
      const screen=root?.querySelector('[data-presentation-mode="live"]')?.getBoundingClientRect();
      const anchor=mode==="live"&&window.matchMedia("(max-width:760px) and (orientation:portrait)").matches
        ?Math.max(rect.bottom,screen?.top??0):rect.bottom;
      panel.current.style.top=(anchor+6-top)+"px";
    }
  };
  const clearPulse=()=>{
    for(const element of pulseElements.current)(element as HTMLElement).style.removeProperty("--progression-emphasis");
    pulseElements.current=[];
  };
  const clearTargets=()=>{targetList.current=[];brackets.current?.setAttribute("d","");brackets.current?.setAttribute("opacity","0");};
  const cancel=(kind:keyof typeof R)=>{
    const job=jobs.current[kind];delete jobs.current[kind];job?.cancel?.();
  };
  const stopAnnouncement=()=>{cancel("announcement");content.current=null;paintPanel(0);setAnnouncement(null);};
  const stopTargets=()=>{cancel("targets");clearTargets();};
  const stopHud=()=>{cancel("hud");clearPulse();};
  const stopAll=()=>{stopAnnouncement();stopTargets();stopHud();};
  function schedule(kind:keyof typeof R,duration:number,frame:(time:number)=>void,settle:()=>void){
    cancel(kind);
    const token=++sequence.current,job:Job={token};jobs.current[kind]=job;
    job.cancel=runtime.schedule({id:instance+":"+kind+":"+token,resource:R[kind],duration,
      onFrame:progress=>{if(jobs.current[kind]===job)frame(progress*duration);},
      onSettle:()=>{if(jobs.current[kind]===job){delete jobs.current[kind];settle();}},
    });
  }
  function announce(next:TurnTransition){
    if(next.scope==="step"){
      const refreshed=refreshAnnouncement(content.current,next);
      if(refreshed){content.current=refreshed;setAnnouncement(refreshed);}
      else if(content.current)stopAnnouncement();
      return;
    }
    const plan=announcementPlan(next.scope,opacity.current,reduced);
    content.current=next;setAnnouncement(next);
    schedule("announcement",plan.wait+plan.duration,time=>{
      const pose=announcementPose(plan,time);paintPanel(pose.opacity,pose.emphasis);
    },()=>{content.current=null;paintPanel(0);setAnnouncement(null);});
  }
  function pulse(next:TurnTransition){
    stopHud();
    if(reduced)return;
    schedule("hud",T.consolidate+T.hud,time=>{
      clearPulse();
      const value=hudPose(time-T.consolidate,reduced),hud=tracker();
      if(!hud||value<=0)return;
      const selector=next.scope==="round"?'[data-progression-round], [data-progression-row] [data-active="true"]':
        next.scope==="phase"?'[data-progression-row] [data-active="true"]':'[data-progression-row="step"] [data-active="true"]';
      pulseElements.current=Array.from(hud.querySelectorAll(selector));
      for(const element of pulseElements.current)(element as HTMLElement).style.setProperty("--progression-emphasis",String(value));
    },clearPulse);
  }
  function drawBrackets(time:number,wait:number){
    const path=brackets.current;if(!path||!root)return;
    const pose=bracketPose(time-wait,reduced),base=path.ownerSVGElement?.getBoundingClientRect();
    if(!base||!pose.opacity){path.setAttribute("d","");path.setAttribute("opacity","0");return;}
    const currentMatch=current.current;
    const valid=progressionTargets(currentMatch,viewer,turnProgressSnapshot(currentMatch)?.stepKey??"reset",mode);
    const eligible=new Set(valid.map(item=>item.key));
    targetList.current=targetList.current.filter(target=>eligible.has(target.key));
    const paths:string[]=[];
    for(const target of targetList.current){
      const elements=Array.from(root.querySelectorAll(target.selector));
      const element=target.bakuganId?elements.find(node=>node.getAttribute("data-bakugan-id")===target.bakuganId):elements[0];
      if(!element||!element.isConnected||element.closest("[data-animation-owned=true]")||element.querySelector("[data-animation-owned=true]"))continue;
      if(mode==="live"&&target.key==="player:deck"&&currentMatch?.phase==="draw"&&element.getAttribute("data-draw-available")!=="true")continue;
      const rect=element.getBoundingClientRect();
      if(rect.width<=0||rect.height<=0||rect.bottom<=0||rect.top>=window.innerHeight)continue;
      // Use the actual, current on-screen bounding box, including board transforms.
      paths.push(bracketPath({left:rect.left-base.left,top:rect.top-base.top,width:rect.width,height:rect.height},pose.offset));
    }
    path.setAttribute("d",paths.join(" "));path.setAttribute("opacity",String(pose.opacity));
  }
  function candidateTargets(snapshot:MatchState|null,step:TurnTransition["stepKey"]){
    // Planning may look at the same Draw Step's readiness timestamp. Painting
    // rechecks actual live eligibility, and any newer step cancels this job.
    const now=Date.now();
    return progressionTargets(snapshot,viewer,step,mode,step==="draw"?Math.max(now,snapshot?.drawReadyAt??0):now);
  }
  function focus(next:TurnTransition,targets:ProgressionTarget[]){
    if(!targets.length){stopTargets();return;}
    if(jobs.current.targets&&targetSignature(targetList.current)===targetSignature(targets))return;
    stopTargets();targetList.current=targets;
    const wait=progressionTargetWait(next.stepKey,mode,match?.drawReadyAt,Date.now());
    schedule("targets",wait+T.acquire+T.targetHold+T.release,time=>drawBrackets(time,wait),clearTargets);
  }

  useLayoutEffect(()=>{
    const progress=turnProgressSnapshot(match),observation:ProgressObservation={scope,version:match?.version??0,progress,complete:!match||match.phase==="result"};
    const before=previous.current;
    const motionChanged=previousReduced.current!==reduced;
    previousReduced.current=reduced;
    if(before?.scope!==scope)seen.current.clear();
    const result=observeProgress(before,observation,mode,seen.current);
    previous.current=observation;
    if(progress){
      seen.current.add(progress.signature);
      if(seen.current.size>128)seen.current.delete(seen.current.values().next().value!);
    }
    if(result.settle||motionChanged||!root||document.hidden||document.documentElement.dataset.viewportChanging==="true"){stopAll();setMessage("");return;}
    if(blocked)stopAnnouncement();
    if(targetBlocked)stopTargets();
    // Invalidate stale highlights even if the authoritative step did not change.
    if(!targetBlocked&&jobs.current.targets){
      const valid=candidateTargets(match,progress?.stepKey??"reset");
      const keys=new Set(valid.map(target=>target.key));
      if(targetList.current.some(target=>!keys.has(target.key))){
        const retained=targetList.current.filter(target=>keys.has(target.key));
        if(!retained.length)stopTargets();
        else {targetList.current=retained;brackets.current?.setAttribute("d","");}
      }
    }
    const next=result.transition;
    if(!next)return;
    setMessage(next.announcement);
    pulse(next);
    if(!blocked)announce(next);
    if(!targetBlocked)focus(next,candidateTargets(match,next.stepKey));
  },[match,scope,mode,viewer,root,blocked,targetBlocked,reduced]);

  useLayoutEffect(()=>()=>{for(const kind of Object.keys(R) as (keyof typeof R)[])cancel(kind);clearPulse();clearTargets();opacity.current=0;content.current=null;},[runtime]);
  if(!root)return null;
  return createPortal(<div className={styles.layer} data-phase-transition data-mode={mode}>
    <svg className={styles.brackets} aria-hidden="true"><path ref={brackets} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" opacity="0"/></svg>
    <div ref={panel} className={styles.callout} data-progression-announcement aria-hidden="true">
      {announcement&&<>
        {announcement.scope==="round"?<span className={styles.roundGlyph}>{String(announcement.round).padStart(2,"0")}</span>:
          <PhaseTransitionStepIcon step={TURN_PROGRESS_PHASE_ICON_STEP_BY_KEY[announcement.phaseKey]} className={styles.glyph}/>}
        <span className={styles.copy}>
          <strong>{announcement.scope==="round"?"New Round "+String(announcement.round).padStart(2,"0"):announcement.phaseLabel+" Phase"}</strong>
          <small>{announcement.scope==="round"?announcement.phaseLabel+" Phase · ":""}{announcement.stepLabel} Step</small>
        </span>
      </>}
    </div>
    <p className={styles.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">{message}</p>
  </div>,root);
}
