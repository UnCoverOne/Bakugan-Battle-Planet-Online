"use client";
import {createContext,useCallback,useContext,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {usePathname} from "next/navigation";
import {useAppFields} from "./AppProvider";
import {useLobbySession} from "./LobbySessionProvider";
import {ConfirmationDialog,type ConfirmationOptions} from "./ConfirmationDialog";

type RequestConfirmation=(options:ConfirmationOptions)=>Promise<boolean>;
const Context=createContext<RequestConfirmation|null>(null);
export function useConfirmation(){
  const request=useContext(Context);
  if(!request)throw new Error("ConfirmationProvider is required.");
  return request;
}
export function ConfirmationProvider({children}:{children:ReactNode}){
  const pathname=usePathname(),{authUser,authChecking,match}=useAppFields(["authUser","authChecking","match"]);
  const lobby=useLobbySession(),room=lobby.recovery.status==="member"?lobby.recovery:null;
  const scope=JSON.stringify([pathname,authChecking?"checking":authUser?"account:"+authUser.id:"guest",room?.membership.id,room?.lobby.currentSeriesId,match?.id,match?.gameNumber]);
  const pending=useRef<{resolve:(accepted:boolean)=>void;scope:string}|null>(null);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [options,setOptions]=useState<ConfirmationOptions|null>(null);
  const finish=useCallback((accepted:boolean)=>{
    const current=pending.current;pending.current=null;setOptions(null);
    current?.resolve(accepted&&current.scope===scopeRef.current);
  },[]);
  const request=useCallback<RequestConfirmation>(next=>{
    if(pending.current)return Promise.resolve(false);
    return new Promise(resolve=>{pending.current={resolve,scope:scopeRef.current};setOptions(next);});
  },[]);
  useLayoutEffect(()=>{if(pending.current&&pending.current.scope!==scope)finish(false);},[scope,finish]);
  useLayoutEffect(()=>{const cancel=()=>finish(false);window.addEventListener("popstate",cancel);return()=>window.removeEventListener("popstate",cancel);},[finish]);
  useLayoutEffect(()=>()=>{pending.current?.resolve(false);pending.current=null;},[]);
  return <Context.Provider value={request}>{children}{options&&<ConfirmationDialog {...options} onCancel={()=>finish(false)} onConfirm={()=>finish(true)}/>}</Context.Provider>;
}
