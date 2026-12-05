"use client";

import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import type {MatchState} from "../../lib/game";
import {rollResultCells,rollResultSignature} from "../../lib/rolling";
import {ROLL_TOTAL_MS,restoreRollPresentationRecord,rollPresentationIsPending,rollPresentationStage,rollPresentationStorageKey,type RollPresentationRecord,type RollPresentationPhase} from "./bakuCorePresentationState";
import {useMatchSelector} from "./matchStore";
import {useReducedMotion} from "../application/useReducedMotion";

type PresentationMode = "live" | "replay";
type BakuCorePresentationProviderProps = {
  children: ReactNode;
  match?: MatchState | null;
  playerId?: string;
  presentationMode?: PresentationMode;
  playbackRate?: number;
  onRollPresentationStart?: () => void;
  onRollPresentationEnd?: () => void;
};
type BakuCorePresentationValue = {
  presentationMode: PresentationMode;
  phase: RollPresentationPhase;
  elapsedInPhase: number;
  rollPresentationPending: boolean;
  deferredCoreCells: readonly string[];
  transferringCoreCells: readonly string[];
  hiddenCoreCells: ReadonlySet<string>;
  skipRollPresentation: () => void;
};
const EMPTY_PRESENTATION:BakuCorePresentationValue = {
  presentationMode:"live", phase:"settled",elapsedInPhase:0,rollPresentationPending:false,
  deferredCoreCells:[],transferringCoreCells:[],hiddenCoreCells:new Set(),skipRollPresentation:()=>undefined,
};
const BakuCorePresentationContext=createContext<BakuCorePresentationValue>(EMPTY_PRESENTATION);
function readRecord(key:string):unknown {
  try {return JSON.parse(localStorage.getItem(key)??"null");} catch {return null;}
}
function writeRecord(key:string,record:RollPresentationRecord) {
  try {localStorage.setItem(key,JSON.stringify(record));} catch { /* presentation is still usable in memory */ }
}

export function BakuCorePresentationProvider({children,match:replayMatch,playerId:replayPlayerId,presentationMode="live",playbackRate=1,onRollPresentationStart,onRollPresentationEnd}:BakuCorePresentationProviderProps) {
  const live=useMatchSelector(state=>({match:state.route==="match"?state.match:null,playerId:state.playerId}));
  const stored=presentationMode==="replay"?{match:replayMatch??null,playerId:replayPlayerId}:live;
  const rate=presentationMode==="replay"?Math.max(.25,Math.min(4,playbackRate||1)):1;
  const reducedMotion=useReducedMotion();
  const signature=rollResultSignature(stored.match);
  const cellsKey=rollResultCells(stored.match).join("|");
  const cells=useMemo(()=>cellsKey?cellsKey.split("|"):[],[cellsKey]);
  const scope=stored.match?.id+":"+(stored.playerId??"local");
  const storageKey=presentationMode==="live"&&stored.match?.id?rollPresentationStorageKey(stored.match.id,stored.playerId):"";
  const [clock,setClock]=useState(()=>Date.now());
  const [entry,setEntry]=useState<{scope:string;record:RollPresentationRecord}|null>(()=>signature&&presentationMode==="replay"?{scope,record:{signature,startedAt:clock-(ROLL_TOTAL_MS+1)/rate}}:null);
  const record=entry?.scope===scope&&entry.record.signature===signature?entry.record:null;
  const initialReplay=useRef(presentationMode==="replay"?signature:"");
  useEffect(()=>{
    if(!signature){setEntry(null);return;}
    if(initialReplay.current===signature){initialReplay.current="";return;}
    initialReplay.current="";
    const now=Date.now();
    const next=restoreRollPresentationRecord(storageKey?readRecord(storageKey):null,signature,now);
    if(storageKey)writeRecord(storageKey,next);
    setEntry({scope,record:next});setClock(now);
  // A replay mount at a sought frame is already settled, but an adjacent
  // frame with a new signature starts a fresh presentation.
  },[signature,scope,storageKey]);
  const stageClock=record&&presentationMode==="replay"?record.startedAt+Math.max(0,clock-record.startedAt)*rate:clock;
  const stage=useMemo(()=>rollPresentationStage(signature,cells,record,stageClock,reducedMotion),[signature,cells,record,stageClock,reducedMotion]);
  const pending=rollPresentationIsPending(stage);
  useEffect(()=>{
    if(!record||stage.nextMs==null)return;
    const timer=window.setTimeout(()=>setClock(Date.now()),Math.max(1,Math.ceil(stage.nextMs/rate)));
    return()=>window.clearTimeout(timer);
  },[record,stage.nextMs,rate]);
  const replayPending=useRef(false);
  useEffect(()=>{
    if(presentationMode!=="replay")return;
    if(pending&&!replayPending.current){replayPending.current=true;onRollPresentationStart?.();}
    else if(!pending&&replayPending.current){replayPending.current=false;onRollPresentationEnd?.();}
  },[pending,presentationMode,onRollPresentationStart,onRollPresentationEnd]);
  const skipRollPresentation=useCallback(()=>{
    if(!signature)return;
    const now=Date.now(),next={signature,startedAt:now-ROLL_TOTAL_MS/rate};
    if(storageKey)writeRecord(storageKey,next);
    setEntry({scope,record:next});setClock(now);
  },[signature,scope,storageKey,rate]);
  const hiddenCoreCells=useMemo(()=>new Set([...stage.deferredCoreCells,...stage.transferringCoreCells]),[stage.deferredCoreCells,stage.transferringCoreCells]);
  const value:BakuCorePresentationValue={presentationMode,phase:stage.phase,elapsedInPhase:stage.elapsedInPhase,rollPresentationPending:pending,deferredCoreCells:stage.deferredCoreCells,transferringCoreCells:stage.transferringCoreCells,hiddenCoreCells,skipRollPresentation};
  return <BakuCorePresentationContext.Provider value={value}>{children}</BakuCorePresentationContext.Provider>;
}
export function useBakuCorePresentation(){return useContext(BakuCorePresentationContext);}
