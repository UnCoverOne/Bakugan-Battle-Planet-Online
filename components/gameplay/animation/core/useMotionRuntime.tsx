"use client";
import {createContext,useContext,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import {reportPresentation,type PresentationObserver} from "./observation";
import {MotionRuntime} from "./motionRuntime";
import {observePresentationEnvironment} from "./viewportStability";
import {useAudioMixer} from "../../../application/audio/AudioProvider";
const MotionContext=createContext<MotionRuntime|null>(null);
export function useMotionRuntime(){const runtime=useContext(MotionContext);if(!runtime)throw Error("Missing gameplay animation provider");return runtime;}
export function usePresentationBlocking(){const runtime=useMotionRuntime();return useSyncExternalStore(runtime.subscribeBlocking,runtime.readBlocking,()=>false);}
export function MotionRuntimeProvider({children,rate=1,paused=false,onBlockingChange,observe,cancelRequest,layoutWidth,layoutRoot}:{children:ReactNode;rate?:number;paused?:boolean;onBlockingChange?:(blocking:boolean)=>void;observe?:PresentationObserver;cancelRequest?:number;layoutWidth?:number;layoutRoot?:HTMLElement|null}){
  const mixer=useAudioMixer();
  const [runtime]=useState(()=>{const instance=new MotionRuntime(undefined,mixer?.createScope(observe?cue=>reportPresentation(observe,{source:"audio",label:cue.name,status:cue.status,detail:{group:cue.group,rate:cue.rate}}):undefined),observe);instance.configure(rate,paused);return instance;});
  useLayoutEffect(()=>{if(!onBlockingChange)return;let last=runtime.blocking;onBlockingChange(last);return runtime.subscribe(()=>{const next=runtime.blocking;if(last!==next){last=next;onBlockingChange(next);}});},[runtime,onBlockingChange]);
  useLayoutEffect(()=>{runtime.configure(rate,paused);},[runtime,rate,paused]);
  useLayoutEffect(()=>observePresentationEnvironment(reason=>runtime.cancelAll(reason)),[runtime]);
  const lastCancel=useRef(cancelRequest),lastWidth=useRef(layoutWidth);
  useLayoutEffect(()=>{
    if(lastCancel.current!==cancelRequest)runtime.cancelAll("Manual cancellation");
    lastCancel.current=cancelRequest;
  },[runtime,cancelRequest]);
  useLayoutEffect(()=>{
    if(lastWidth.current!==layoutWidth)runtime.cancelAll("Preview width changed");
    lastWidth.current=layoutWidth;
  },[runtime,layoutWidth]);
  useLayoutEffect(()=>{
    if(!observe||!layoutRoot||typeof ResizeObserver==="undefined")return;
    const measured=new ResizeObserver(([entry])=>{
      if(!entry)return;
      const {width,height}=entry.contentRect;
      reportPresentation(observe,{source:"environment",label:"Battlefield size",detail:{width:Math.round(width),height:Math.round(height)}});
    });
    measured.observe(layoutRoot);
    return()=>measured.disconnect();
  },[layoutRoot,observe]);
  return <MotionContext.Provider value={runtime}>{children}</MotionContext.Provider>;
}
