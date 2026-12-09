"use client";
import {createContext,useContext,useLayoutEffect,useState,useSyncExternalStore,type ReactNode} from "react";
import {MotionRuntime} from "./motionRuntime";
import {observePresentationEnvironment} from "./viewportStability";
import {useAudioMixer} from "../../../application/audio/AudioProvider";
const MotionContext=createContext<MotionRuntime|null>(null);
export function useMotionRuntime(){const runtime=useContext(MotionContext);if(!runtime)throw Error("Missing gameplay animation provider");return runtime;}
export function usePresentationBlocking(){const runtime=useMotionRuntime();return useSyncExternalStore(runtime.subscribeBlocking,runtime.readBlocking,()=>false);}
export function MotionRuntimeProvider({children,rate=1,paused=false,onBlockingChange}:{children:ReactNode;rate?:number;paused?:boolean;onBlockingChange?:(blocking:boolean)=>void}){
  const mixer=useAudioMixer();
  const [runtime]=useState(()=>{const instance=new MotionRuntime(undefined,mixer?.createScope());instance.configure(rate,paused);return instance;});
  useLayoutEffect(()=>{if(!onBlockingChange)return;let last=runtime.blocking;onBlockingChange(last);return runtime.subscribe(()=>{const next=runtime.blocking;if(last!==next){last=next;onBlockingChange(next);}});},[runtime,onBlockingChange]);
  useLayoutEffect(()=>{runtime.configure(rate,paused);},[runtime,rate,paused]);
  useLayoutEffect(()=>observePresentationEnvironment(()=>runtime.cancelAll()),[runtime]);
  return <MotionContext.Provider value={runtime}>{children}</MotionContext.Provider>;
}
