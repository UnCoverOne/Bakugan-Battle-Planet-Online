"use client";
import {useSyncExternalStore} from "react";
import {validIllustrationCrop,type IllustrationCrop} from "../../lib/content/card-illustration";
export type CropRecord={crop:IllustrationCrop|null;revision:number};
type State={records:Record<string,CropRecord>;status:"idle"|"loading"|"ready"|"error"};
const initial:State={records:{},status:"idle"};
let state=initial;
let generation=0;
let pending:Promise<void>|null=null;
let interval:ReturnType<typeof setInterval>|undefined;
const listeners=new Set<()=>void>();
function publish(next:State){state=next;for(const listener of listeners)listener();}
export function refreshIllustrationCrops(){
  if(pending)return pending;
  const current=generation;
  if(state.status==="idle")publish({...state,status:"loading"});
  pending=(async()=>{
    try{
      const response=await fetch("/api/card-illustrations",{cache:"no-store"});
      if(!response.ok)throw Error("Unable to load crop settings.");
      const body=await response.json() as {records:Record<string,CropRecord>};
      const records=Object.fromEntries(Object.entries(body.records??{}).filter(([,v])=>v&&Number.isSafeInteger(v.revision)&&(v.crop===null||validIllustrationCrop(v.crop))));
      if(current===generation)publish({records,status:"ready"});
    }catch{if(current===generation)publish({...state,status:"error"});}
    finally{pending=null;}
  })();
  return pending;
}
function subscribe(listener:()=>void){
  listeners.add(listener);
  if(listeners.size===1){void refreshIllustrationCrops();window.addEventListener("focus",refreshIllustrationCrops);interval=setInterval(refreshIllustrationCrops,60_000);}
  return()=>{listeners.delete(listener);if(!listeners.size){window.removeEventListener("focus",refreshIllustrationCrops);clearInterval(interval);}};
}
export function useIllustrationCrops(){return useSyncExternalStore(subscribe,()=>state,()=>initial);}
export async function saveIllustrationCrop(printingId:string,crop:IllustrationCrop|null,expectedRevision:number){
  const response=await fetch("/api/card-illustrations",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({printingId,crop,expectedRevision})});
  const body=await response.json() as {record?:CropRecord;error?:string};
  if(!response.ok||!body.record)throw Error(body.error??"Unable to save crop.");
  generation++;
  publish({records:{...state.records,[printingId]:body.record},status:"ready"});
  return body.record;
}
