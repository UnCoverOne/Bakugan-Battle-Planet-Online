"use client";
import {useEffect,useState} from "react";
import type {MatchResultRecord} from "../../lib/persistence";
import {inspectLocalReplayRetention} from "../../lib/replay-local-store";

export function useRecordReplayAvailability(userId:string|undefined,records:readonly MatchResultRecord[],enabled=true){
  const serverKey=JSON.stringify((enabled?records:[]).filter(r=>r.replayStorage==="server").map(r=>r.replayId??r.id).sort());
  const localKey=JSON.stringify((enabled?records:[]).filter(r=>r.replayStorage==="local").map(r=>r.replayId??r.id).sort());
  const [server,setServer]=useState<{key:string;ids:ReadonlySet<string>|null}|null>(null);
  const [local,setLocal]=useState<{key:string;ids:ReadonlyMap<string,boolean|null>}|null>(null);
  const [attempt,setAttempt]=useState(0);
  const serverScope=(userId??"")+":"+serverKey+":"+attempt;
  const localScope=(userId??"")+":"+localKey+":"+attempt;
  useEffect(()=>{
    const ids=JSON.parse(serverKey) as string[];
    if(!userId||!ids.length)return;
    const controller=new AbortController();
    fetch("/api/replays",{cache:"no-store",credentials:"same-origin",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])}).then(async response=>{
      const data:unknown=await response.json();
      if(!response.ok||!data||typeof data!=="object"||!("records" in data)||!Array.isArray(data.records))throw Error("Replay status unavailable");
      const available=new Set<string>();
      for(const record of data.records){
        if(!record||typeof record!=="object")throw Error("Invalid replay status");
        const id=record.replayId??record.id;
        if(typeof id!=="string"||!id)throw Error("Invalid replay status");
        available.add(id);
      }
      if(!controller.signal.aborted)setServer({key:serverScope,ids:available});
    }).catch(()=>{if(!controller.signal.aborted)setServer({key:serverScope,ids:null});});
    return()=>controller.abort();
  },[userId,serverKey,serverScope]);
  useEffect(()=>{
    const ids=JSON.parse(localKey) as string[];
    if(!ids.length)return;
    let cancelled=false;
    void inspectLocalReplayRetention(ids).then(result=>{
      if(!cancelled)setLocal({key:localScope,ids:result});
    }).catch(()=>{if(!cancelled)setLocal({key:localScope,ids:new Map(ids.map(id=>[id,null]))});});
    return()=>{cancelled=true;};
  },[localKey,localScope]);
  useEffect(()=>{
    const refresh=()=>setAttempt(value=>value+1);
    const visible=()=>{if(document.visibilityState==="visible")refresh();};
    window.addEventListener("online",refresh);document.addEventListener("visibilitychange",visible);
    return()=>{window.removeEventListener("online",refresh);document.removeEventListener("visibilitychange",visible);};
  },[]);
  return {serverIds:server?.key===serverScope?server.ids:undefined,localIds:local?.key===localScope?local.ids:undefined};
}
