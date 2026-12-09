"use client";
import {createContext,useCallback,useContext,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import type {MatchState} from "../../lib/game";
import {rollResultCells} from "../../lib/rolling";
import {ROLL_TOTAL_MS,restoreRollPresentationRecord,rollPresentationIsPending,rollPresentationStage,rollPresentationStorageKey,rollPresentationDuration,type RollPresentationRecord,type RollPresentationStage,type RollPresentationPhase} from "./bakuCorePresentationState";
import {useMatchSelector} from "./matchStore";
import {useReducedMotion} from "../application/useReducedMotion";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {rollDefinition,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import type {PresentationCancel} from "./animation/core/motionRuntime";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";

type PresentationMode="live"|"replay";
type Props={children:ReactNode;match?:MatchState|null;playerId?:string;presentationMode?:PresentationMode};
type Value={presentationMode:PresentationMode;phase:RollPresentationPhase;presentationMatch:MatchState|null;reducedMotion:boolean;rollPresentationPending:boolean;deferredCoreCells:readonly string[];transferringCoreCells:readonly string[];hiddenCoreCells:ReadonlySet<string>;skipRollPresentation:()=>void};
const EMPTY:Value={presentationMode:"live",phase:"settled",presentationMatch:null,reducedMotion:false,rollPresentationPending:false,deferredCoreCells:[],transferringCoreCells:[],hiddenCoreCells:new Set(),skipRollPresentation:()=>undefined};
const Context=createContext<Value>(EMPTY);
const EMPTY_STAGE=rollPresentationStage("",[],null,0);
function makeVisualClock(){
  let elapsed=0;const subscribers=new Set<()=>void>();
  return {read:()=>elapsed,subscribe:(listener:()=>void)=>{subscribers.add(listener);return()=>{subscribers.delete(listener);};},publish:(next:number)=>{if(elapsed===next)return;elapsed=next;for(const listener of subscribers)listener();}};
}
const VisualClockContext=createContext(makeVisualClock());
/** Only visual consumers subscribe per frame; HUD consumers update on phase boundaries. */
export function useRollVisualElapsed(){const clock=useContext(VisualClockContext);return useSyncExternalStore(clock.subscribe,clock.read,()=>0);}
function readRecord(key:string):unknown{try{return JSON.parse(localStorage.getItem(key)??"null");}catch{return null;}}
function writeRecord(key:string,record:RollPresentationRecord){try{localStorage.setItem(key,JSON.stringify(record));}catch{/* storage unavailable */}}
export function BakuCorePresentationProvider({children,match:replayMatch,playerId:replayPlayerId,presentationMode="live"}:Props){
  const runtime=useMotionRuntime();
  const live=useMatchSelector(state=>({match:state.route==="match"?state.match:null,playerId:state.playerId}));
  const stored=presentationMode==="replay"?{match:replayMatch??null,playerId:replayPlayerId}:live;
  const reducedMotion=useReducedMotion();
  const transition=usePresentationTransition(),roll=transition.roll;
  const signature=roll?.payload.signature??"";
  const key=roll?.id??"";
  const storageKey=presentationMode==="live"&&stored.match?.id?rollPresentationStorageKey(stored.match.id,stored.playerId):"";
  const [clock]=useState(makeVisualClock);
  const [entry,setEntry]=useState<{key:string;stage:RollPresentationStage;snapshot:MatchState|null}>({key:"",stage:EMPTY_STAGE,snapshot:null});
  const completedKey=useRef("");
  const latestTransition=useRef(transition);latestTransition.current=transition;
  const latest=useRef(stored.match);latest.current=stored.match;
  const activeCancel=useRef<PresentationCancel|null>(null);
  useLayoutEffect(()=>{
    if(!signature){completedKey.current="";clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    if(!roll||completedKey.current===key){clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    const snapshot=latest.current,cells=roll.payload.cells,now=Date.now();
    const fresh=latestTransition.current.events.some(event=>event.kind==="roll-resolved"&&event.id===key);
    const raw=storageKey?readRecord(storageKey):null;
    const resumable=Boolean(raw&&typeof raw==="object"&&"signature" in raw&&raw.signature===signature&&(("startedAt" in raw&&typeof raw.startedAt==="number"&&Number.isFinite(raw.startedAt))||("dismissedAt" in raw&&typeof raw.dismissedAt==="number")));
    if(latestTransition.current.continuity==="discontinuous"||!fresh&&!resumable){completedKey.current=key;clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});return;}
    const record=restoreRollPresentationRecord(raw,signature,now);
    if(storageKey)writeRecord(storageKey,record);
    const total=rollPresentationDuration(cells,reducedMotion),elapsed=Math.max(0,Math.min(total,now-record.startedAt));
    let disposed=false,previousPhase:RollPresentationPhase|undefined;
    const publish=(time:number)=>{
      if(disposed)return;
      const stage=rollPresentationStage(signature,cells,{signature,startedAt:0},time,reducedMotion);
      clock.publish(stage.elapsedInPhase);
      if(stage.phase!==previousPhase){previousPhase=stage.phase;setEntry({key,stage,snapshot:stage.phase==="settled"?null:snapshot});}
    };
    const finish=()=>{
      if(disposed)return;
      completedKey.current=key;clock.publish(0);setEntry({key,stage:EMPTY_STAGE,snapshot:null});
      if(storageKey)writeRecord(storageKey,{signature,startedAt:Date.now()-ROLL_TOTAL_MS-1});
    };
    if(document.hidden||document.documentElement.dataset.viewportChanging==="true"||elapsed>=total){finish();return;}
    publish(elapsed);
    const cancel=dispatchPresentation(runtime,rollDefinition,roll,{reduced:reducedMotion,elapsed,attemptId:runtime.nextId(roll.id),audio:fresh},{onFrame:progress=>publish(elapsed+progress*(total-elapsed)),onSettle:finish});
    activeCancel.current=cancel;
    return()=>{disposed=true;activeCancel.current=null;cancel();};
  },[runtime,key,signature,roll,storageKey,reducedMotion,clock]);
  const stage=entry.key===key?entry.stage:EMPTY_STAGE,pending=rollPresentationIsPending(stage);
  const skipRollPresentation=useCallback(()=>activeCancel.current?.("skipped"),[]);
  const currentCellsKey=rollResultCells(stored.match).join("|");
  const currentCells=useMemo(()=>new Set(currentCellsKey?currentCellsKey.split("|"):[]),[currentCellsKey]);
  const deferredCoreCells=useMemo(()=>stage.deferredCoreCells.filter(cell=>currentCells.has(cell)),[stage.deferredCoreCells,currentCells]);
  const transferringCoreCells=useMemo(()=>stage.transferringCoreCells.filter(cell=>currentCells.has(cell)),[stage.transferringCoreCells,currentCells]);
  const hiddenCoreCells=useMemo(()=>new Set([...deferredCoreCells,...transferringCoreCells]),[deferredCoreCells,transferringCoreCells]);
  const value=useMemo<Value>(()=>({presentationMode,phase:stage.phase,presentationMatch:pending?entry.snapshot:null,reducedMotion,rollPresentationPending:pending,deferredCoreCells,transferringCoreCells,hiddenCoreCells,skipRollPresentation}),[presentationMode,stage,entry.snapshot,reducedMotion,pending,deferredCoreCells,transferringCoreCells,hiddenCoreCells,skipRollPresentation]);
  return <Context.Provider value={value}><VisualClockContext.Provider value={clock}>{children}</VisualClockContext.Provider></Context.Provider>;
}
export function useBakuCorePresentation(){return useContext(Context);}
