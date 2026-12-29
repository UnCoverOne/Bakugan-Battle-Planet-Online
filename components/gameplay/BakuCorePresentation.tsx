"use client";
import {createContext,useCallback,useContext,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import type {MatchState} from "../../lib/game";
import {rollResultCells} from "../../lib/rolling";
import {ROLL_MAX_TOTAL_MS,restoreRollPresentationRecord,rollPresentationIsPending,rollPresentationStage,rollPresentationStorageKey,rollPresentationDuration,rollResultDismissalElapsed,type RollPresentationRecord,type RollPresentationStage,type RollPresentationPhase} from "./bakuCorePresentationState";
import {DROP_MOTION,ROLL_TRANSFER_MS,rollHasSecondaryContact} from "./rollMagneticMotion";
import {useReducedMotion} from "../application/useReducedMotion";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {rollDefinition,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import type {PresentationCancel} from "./animation/core/motionRuntime";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";

type PresentationMode="live"|"replay";
type RollRecovery={read:(key:string)=>unknown;write:(key:string,record:RollPresentationRecord)=>void};
type Props={children:ReactNode;match:MatchState|null;playerId?:string;presentationMode?:PresentationMode;recovery?:RollRecovery};
type Value={presentationMode:PresentationMode;phase:RollPresentationPhase;presentationMatch:MatchState|null;reducedMotion:boolean;rollPresentationPending:boolean;deferredCoreCells:readonly string[];transferringCoreCells:readonly string[];hiddenCoreCells:ReadonlySet<string>;dismissRollResults:()=>boolean};
const EMPTY:Value={presentationMode:"live",phase:"settled",presentationMatch:null,reducedMotion:false,rollPresentationPending:false,deferredCoreCells:[],transferringCoreCells:[],hiddenCoreCells:new Set(),dismissRollResults:()=>false};
const Context=createContext<Value>(EMPTY);
const EMPTY_STAGE=rollPresentationStage("",[],null,0);
function makeVisualClock(){
  let elapsed=0;const subscribers=new Set<()=>void>();
  return {read:()=>elapsed,subscribe:(listener:()=>void)=>{subscribers.add(listener);return()=>{subscribers.delete(listener);};},publish:(next:number)=>{if(elapsed===next)return;elapsed=next;for(const listener of subscribers)listener();}};
}
const VisualClockContext=createContext(makeVisualClock());
/** Only visual consumers subscribe per frame; HUD consumers update on phase boundaries. */
export function useRollVisualElapsed(){const clock=useContext(VisualClockContext);return useSyncExternalStore(clock.subscribe,clock.read,()=>0);}
export function BakuCorePresentationProvider({children,match,playerId,presentationMode="live",recovery}:Props){
  const runtime=useMotionRuntime();
  const reducedMotion=useReducedMotion();
  const transition=usePresentationTransition(),roll=transition.roll;
  const signature=roll?.payload.signature??"";
  const key=roll?.id??"";
  const storageKey=presentationMode==="live"&&match?.id?rollPresentationStorageKey(match.id,playerId):"";
  const [clock]=useState(makeVisualClock);
  const [entry,setEntry]=useState<{key:string;stage:RollPresentationStage;snapshot:MatchState|null}>({key:"",stage:EMPTY_STAGE,snapshot:null});
  const completedKey=useRef("");
  const latestTransition=useRef(transition);latestTransition.current=transition;
  const latest=useRef(match);latest.current=match;
  const activeCancel=useRef<PresentationCancel|null>(null);
  const dismissRef=useRef<(()=>boolean)|null>(null);
  useLayoutEffect(()=>{
    if(!signature){completedKey.current="";clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    if(!roll||completedKey.current===key){clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    const snapshot=latest.current,cells=roll.payload.cells,now=Date.now();
    const secondary=rollHasSecondaryContact(roll.payload.contacts??[]),drop=Boolean(roll.payload.drop);
    const fresh=latestTransition.current.events.some(event=>event.kind==="roll-resolved"&&event.id===key);
    const raw=storageKey?recovery?.read(storageKey):null;
    const resumable=Boolean(raw&&typeof raw==="object"&&"signature" in raw&&raw.signature===signature&&"startedAt" in raw&&typeof raw.startedAt==="number"&&Number.isFinite(raw.startedAt));
    if(!fresh&&!resumable){completedKey.current=key;clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    const record=restoreRollPresentationRecord(raw,signature,now);
    if(storageKey)recovery?.write(storageKey,record);
    const total=rollPresentationDuration(cells,reducedMotion,secondary,drop),elapsed=Math.max(0,Math.min(total,now-record.startedAt));
    let disposed=false,previousPhase:RollPresentationPhase|undefined,attempt=0;
    let currentStage=EMPTY_STAGE;
    const publish=(time:number)=>{
      if(disposed)return;
      const stage=rollPresentationStage(signature,cells,{signature,startedAt:0},time,reducedMotion,secondary,drop);
      currentStage=stage;clock.publish(drop&&stage.phase==="transfer"?stage.elapsedInPhase*ROLL_TRANSFER_MS/DROP_MOTION.transfer:stage.elapsedInPhase);
      if(stage.phase!==previousPhase){previousPhase=stage.phase;setEntry({key,stage,snapshot:stage.phase==="settled"?null:snapshot});}
    };
    const finish=()=>{
      if(disposed)return;
      completedKey.current=key;dismissRef.current=null;clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});
      if(storageKey)recovery?.write(storageKey,{signature,startedAt:Date.now()-ROLL_MAX_TOTAL_MS-1});
    };
    if(elapsed>=total){finish();return;}
    let retryFrame:number|null=null;
    let resume=()=>{};
    const queueResume=()=>{
      if(disposed||retryFrame!==null)return;
      // Retry outside the scheduler's cancellation transaction. Reentering it
      // synchronously can discard the replacement animation as well.
      retryFrame=window.requestAnimationFrame(()=>{retryFrame=null;resume();});
    };
    const run=(offset:number)=>{
      const token=++attempt;
      publish(offset);
      if(offset>=total){finish();return;}
      activeCancel.current=dispatchPresentation(runtime,rollDefinition,roll,{reduced:reducedMotion,elapsed:offset,attemptId:runtime.nextId(roll.id),audio:fresh},{onFrame:progress=>{if(token===attempt)publish(offset+progress*(total-offset));},onSettle:reason=>{
        if(token!==attempt||disposed)return;
        activeCancel.current=null;
        if(reason==="complete"){finish();return;}
        if(reason==="cancelled"){
          // Hidden pages, viewport changes and explicit runtime cleanup are
          // interruptions, not successful roll completions.
          if(document.hidden||document.documentElement.dataset.viewportChanging==="true")
            setEntry(previous=>previous.key===key?{...previous,stage:EMPTY_STAGE}:previous);
          queueResume();
        }else{
          // Supersession, deliberate skips and scheduler failures must not
          // fight another presentation for the same resources indefinitely.
          finish();
        }
      }});
    };
    dismissRef.current=()=>{
      if(disposed||presentationMode!=="live")return false;
      const offset=rollResultDismissalElapsed(currentStage,reducedMotion,secondary,drop);
      if(offset===null)return false;
      // Retire the old attempt before cancelling so its settlement cannot clear the retained snapshot.
      ++attempt;activeCancel.current?.("skipped");activeCancel.current=null;
      if(storageKey)recovery?.write(storageKey,{signature,startedAt:Date.now()-offset});
      run(offset);
      return true;
    };
    resume=()=>{
      if(disposed||document.hidden||document.documentElement.dataset.viewportChanging==="true"||activeCancel.current)return;
      const record=storageKey?recovery?.read(storageKey):null;
      const started=restoreRollPresentationRecord(record,signature,Date.now()).startedAt;
      const nextElapsed=Math.min(total,Math.max(0,Date.now()-started));
      if(nextElapsed>=total)finish();else run(nextElapsed);
    };
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("bbp-viewport-stable",resume);
    if(!document.hidden&&document.documentElement.dataset.viewportChanging!=="true")run(elapsed);
    else setEntry({key,stage:EMPTY_STAGE,snapshot:null});
    return()=>{disposed=true;if(retryFrame!==null)window.cancelAnimationFrame(retryFrame);document.removeEventListener("visibilitychange",resume);window.removeEventListener("bbp-viewport-stable",resume);dismissRef.current=null;activeCancel.current?.();activeCancel.current=null;};
  },[runtime,key,signature,roll,storageKey,recovery,reducedMotion,clock,presentationMode]);
  const stage=entry.key===key?entry.stage:EMPTY_STAGE,pending=rollPresentationIsPending(stage);
  const dismissRollResults=useCallback(()=>dismissRef.current?.()??false,[]);
  const currentCellsKey=rollResultCells(match).join("|");
  const currentCells=useMemo(()=>new Set(currentCellsKey?currentCellsKey.split("|"):[]),[currentCellsKey]);
  const deferredCoreCells=useMemo(()=>stage.deferredCoreCells.filter(cell=>currentCells.has(cell)),[stage.deferredCoreCells,currentCells]);
  const transferringCoreCells=useMemo(()=>stage.transferringCoreCells.filter(cell=>currentCells.has(cell)),[stage.transferringCoreCells,currentCells]);
  const hiddenCoreCells=useMemo(()=>new Set([...deferredCoreCells,...transferringCoreCells]),[deferredCoreCells,transferringCoreCells]);
  const value=useMemo<Value>(()=>({presentationMode,phase:stage.phase,presentationMatch:pending?entry.snapshot:null,reducedMotion,rollPresentationPending:pending,deferredCoreCells,transferringCoreCells,hiddenCoreCells,dismissRollResults}),[presentationMode,stage,entry.snapshot,reducedMotion,pending,deferredCoreCells,transferringCoreCells,hiddenCoreCells,dismissRollResults]);
  return <Context.Provider value={value}><VisualClockContext.Provider value={clock}>{children}</VisualClockContext.Provider></Context.Provider>;
}
export function useBakuCorePresentation(){return useContext(Context);}
