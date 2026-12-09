"use client";
import {useEffect,useRef} from "react";
import {useMotionRuntime} from "../core/useMotionRuntime";
import {usePresentationTransition} from "../events/PresentationEventsProvider";
import type {PresentationTransition} from "../events/presentationEvents";
import {semanticImmediateCues} from "./soundCues";
/** Static semantic cues only. Timed sequence cues are owned by their motion job. */
export function PresentationAudioCues({reduced,viewerId}:{reduced:boolean;viewerId?:string}){
 const runtime=useMotionRuntime(),transition=usePresentationTransition();
 const consumed=useRef<PresentationTransition|null>(null);
 useEffect(()=>{
   if(consumed.current===transition)return;consumed.current=transition;
   if(transition.continuity==="discontinuous"||transition.continuity==="baseline"){runtime.stopCues();return;}
   if(document.hidden)return;
   for(const sound of semanticImmediateCues(transition,reduced,viewerId)){
     runtime.playCue(sound,JSON.stringify([transition.events[0]?.id,sound]));
   }
 },[runtime,transition,reduced,viewerId]);
 return null;
}
