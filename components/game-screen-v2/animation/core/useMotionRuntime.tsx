"use client";
import {createContext,useContext,useLayoutEffect,useState,type ReactNode} from "react";
import {MotionRuntime} from "./motionRuntime";
const MotionContext=createContext<MotionRuntime|null>(null);
export function useMotionRuntime(){const runtime=useContext(MotionContext);if(!runtime)throw Error("Missing gameplay animation provider");return runtime;}
export function MotionRuntimeProvider({children,rate=1,paused=false}:{children:ReactNode;rate?:number;paused?:boolean}){
  const [runtime]=useState(()=>new MotionRuntime());
  useLayoutEffect(()=>{runtime.configure(rate,paused);},[runtime,rate,paused]);
  useLayoutEffect(()=>{
    const cancel=()=>runtime.cancelAll(),visibility=()=>{if(document.hidden)cancel();};
    window.addEventListener("resize",cancel);window.addEventListener("orientationchange",cancel);window.visualViewport?.addEventListener("resize",cancel);document.addEventListener("visibilitychange",visibility);
    return()=>{cancel();window.removeEventListener("resize",cancel);window.removeEventListener("orientationchange",cancel);window.visualViewport?.removeEventListener("resize",cancel);document.removeEventListener("visibilitychange",visibility);};
  },[runtime]);
  return <MotionContext.Provider value={runtime}>{children}</MotionContext.Provider>;
}
