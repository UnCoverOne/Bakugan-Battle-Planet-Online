"use client";
import {createContext,useContext,useLayoutEffect,useState,useSyncExternalStore,type ReactNode} from "react";
import {MotionRuntime} from "./motionRuntime";
import {useAudioMixer} from "../../../application/audio/AudioProvider";
const MotionContext=createContext<MotionRuntime|null>(null);
export function useMotionRuntime(){const runtime=useContext(MotionContext);if(!runtime)throw Error("Missing gameplay animation provider");return runtime;}
export function usePresentationBlocking(){const runtime=useMotionRuntime();return useSyncExternalStore(runtime.subscribeBlocking,runtime.readBlocking,()=>false);}
export function MotionRuntimeProvider({children,rate=1,paused=false,onBlockingChange}:{children:ReactNode;rate?:number;paused?:boolean;onBlockingChange?:(blocking:boolean)=>void}){
  const mixer=useAudioMixer();
  const [runtime]=useState(()=>new MotionRuntime(undefined,mixer?.createScope()));
  useLayoutEffect(()=>{if(!onBlockingChange)return;let last=runtime.blocking;onBlockingChange(last);return runtime.subscribe(()=>{const next=runtime.blocking;if(last!==next){last=next;onBlockingChange(next);}});},[runtime,onBlockingChange]);
  useLayoutEffect(()=>{runtime.configure(rate,paused);},[runtime,rate,paused]);
  useLayoutEffect(()=>{
    const cancel=()=>runtime.cancelAll(),visibility=()=>{if(document.hidden)cancel();};
    window.addEventListener("resize",cancel);window.addEventListener("orientationchange",cancel);window.visualViewport?.addEventListener("resize",cancel);document.addEventListener("visibilitychange",visibility);
    return()=>{cancel();window.removeEventListener("resize",cancel);window.removeEventListener("orientationchange",cancel);window.visualViewport?.removeEventListener("resize",cancel);document.removeEventListener("visibilitychange",visibility);};
  },[runtime]);
  return <MotionContext.Provider value={runtime}>{children}</MotionContext.Provider>;
}
