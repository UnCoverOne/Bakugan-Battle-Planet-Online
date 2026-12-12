"use client";
import {createContext,useContext,useEffect,useLayoutEffect,useState,type ReactNode} from "react";
import {useAppFields} from "../AppProvider";
import {AudioMixer} from "./AudioMixer";
import {shouldSuspendAudioInBackground} from "./audioEnvironment";
const Context=createContext<AudioMixer|null>(null);
export const useAudioMixer=()=>useContext(Context);
export function AudioProvider({children}:{children:ReactNode}){
 const {settings}=useAppFields(["settings"]);
 const [mixer]=useState(()=>new AudioMixer(settings));
 useLayoutEffect(()=>{mixer.configure(settings);},[mixer,settings]);
 useEffect(()=>{
   let last=-Infinity;
   const unlock=(event:Event)=>{if(event.isTrusted)mixer.unlock();};
   const click=(event:MouseEvent)=>{
     if(!event.isTrusted||!(event.target instanceof Element))return;
     const control=event.target.closest("button:not(:disabled),a[href],input[type=checkbox],select,[role=switch]");
     if(!control||control.closest("[aria-disabled=true]"))return;
     if(window.location.pathname==="/play/match"&&!control.closest("dialog[data-settings-menu],dialog[data-match-menu]")&&control.getAttribute("aria-label")!=="Open match menu")return;
     if(performance.now()-last<65)return;last=performance.now();if(!mixer.isUnlocked)mixer.unlock();mixer.click();
   };
   const visibility=()=>mixer.setHidden(document.hidden,shouldSuspendAudioInBackground());
   visibility();
   window.addEventListener("pointerdown",unlock,true);window.addEventListener("keydown",unlock,true);
   document.addEventListener("click",click);document.addEventListener("visibilitychange",visibility);
   return()=>{window.removeEventListener("pointerdown",unlock,true);window.removeEventListener("keydown",unlock,true);document.removeEventListener("click",click);document.removeEventListener("visibilitychange",visibility);mixer.dispose();};
 },[mixer]);
 return <Context.Provider value={mixer}>{children}</Context.Provider>;
}
