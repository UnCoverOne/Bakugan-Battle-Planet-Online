"use client";
import {createContext,useContext,useEffect,useState} from "react";
import {useAppFields} from "./AppProvider";

export const BattlefieldReducedMotion = createContext(false);

/** Both the player's shared preference and the OS accessibility preference apply. */
export function useReducedMotion(){
  const forceReduced=useContext(BattlefieldReducedMotion);
  const {settings}=useAppFields(["settings"]);
  const [systemReduced,setSystemReduced]=useState(false);
  useEffect(()=>{
    const query=window.matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setSystemReduced(query.matches);
    update();query.addEventListener("change",update);
    return()=>query.removeEventListener("change",update);
  },[]);
  return forceReduced||Boolean(settings.reducedMotion)||systemReduced;
}
