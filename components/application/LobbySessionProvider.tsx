"use client";
import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {usePathname,useRouter} from "next/navigation";
import {shouldEnterStartedSeries} from "../../lib/lobby-client-routing";
import {isCompletedSeriesResult,canRetainCompletedBattlefield} from "../../lib/match-result-navigation";
import {useAppFields} from "./AppProvider";
import {registerIdentityPreflight,readControllerCache,writeControllerCache,removeControllerCache} from "../../lib/identity-transition";
import {readMatchStore} from "../gameplay/matchStore";

/** @type {import("react").Context<any>} */
import type {MatchState} from "../../lib/game";
import type {SeriesResult} from "../../lib/series-result-model";
type ServerRecovery=Awaited<ReturnType<typeof import("../../lib/lobby-session-commands").lobbyRecovery>>;
type Member=Extract<ServerRecovery,{status:"member"}>;
type Recovery=(ServerRecovery | {status:"checking"|"unavailable"}) & Partial<Omit<Member,"status">>;
type SessionResponse=Recovery & {
  error?:string;
  claim?:{state:MatchState;playerId:string;capability:string;controllerId:string};
  training?:{state:MatchState;revision:number};
  result?:SeriesResult;
};
type Checkpoint={membershipId:string;seriesId:string;version:number;revision:number;blocked:boolean;pending?:Promise<void>|null};
type Requester=(body:Record<string,unknown>|null,headers?:HeadersInit)=>ReturnType<typeof requestSession>;
const Context=createContext<ReturnType<typeof useSessionState>|null>(null);
const initial={status:"checking"} as const;
const memberOf=(value:Recovery)=>value?.status==="member"?value:null;
const seriesOf=(value:Recovery)=>value?.status==="member"?{lobbyId:value.lobby.id,seriesId:value.lobby.currentSeriesId}:null;
const HEARTBEAT_MS=12000;
const SOCKET_RECONCILE_MS=45000;
async function requestSession(body:Record<string,unknown>|null,headers:HeadersInit={},signal:AbortSignal|undefined,identity:string){
  const timeout=AbortSignal.timeout(10000);
  const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  const response=await fetch("/api/lobby/session",{
    method:body?"POST":"GET",cache:"no-store",credentials:"same-origin",signal:requestSignal,
    headers:{"content-type":"application/json",...headers,"x-lobby-identity":identity},...(body?{body:JSON.stringify(body)}:{}),
  });
  const result=await response.json().catch(()=>null) as SessionResponse|null;
  if(!response.ok||!result){
    const error=new Error(result?.error||"Lobby session unavailable.");
    throw Object.assign(error,{status:response.status});
  }
  if(!["member","none","identity-required"].includes(result.status))throw new Error("Invalid lobby recovery response.");
  if(result.status==="member"&&(!result.lobby?.id||!result.membership?.id||result.membership.lobbyId!==result.lobby.id))throw new Error("Incomplete lobby recovery response.");
  return result;
}
/** @returns {any} Session contract is supplied by the enabled provider. */
export function useLobbySession(){const session=useContext(Context);if(!session)throw Error("Missing lobby session");return session;}
function useSessionState(){
  const app=useAppFields(["ready","authChecking","authUser","accountDataReady","match","matchCapability","matchControllerId","playerId","installManagedMatch","clearManagedMatch","notify","invalidateAccountSession"]);
  const router=useRouter(),pathname=usePathname();
  const routerRef=useRef(router);routerRef.current=router;
  const appRef=useRef(app),pathRef=useRef(pathname);
  appRef.current=app;pathRef.current=pathname;
  const [recovery,setRecovery]=useState<Recovery>(initial),[error,setError]=useState(""),[unavailable,setUnavailable]=useState(false),[busy,setBusy]=useState(false);
  const [claimedSeries,setClaimedSeries]=useState<string|null>(null),[checkpointError,setCheckpointError]=useState("");
  const [realtimeConnected,setRealtimeConnected]=useState(false);
  const recoveryRef=useRef<Recovery>(initial),epoch=useRef(0),queue=useRef<Promise<unknown>>(Promise.resolve()),abort=useRef<AbortController|null>(null),refreshing=useRef<Promise<unknown>|null>(null),availability=useRef(false);
  const realtimeRef=useRef(false),lastReconciled=useRef(0),queuedRefresh=useRef(false),commandRevision=useRef(0),heartbeatPending=useRef(false);
  const checkpoint=useRef<Checkpoint|null>(null);
  const identity=app.authChecking?"checking":app.authUser?"account:"+app.authUser.id:"guest";
  const identityRef=useRef(identity);
  const authenticatedReady=app.ready&&!app.authChecking&&(!app.authUser||app.accountDataReady);
  const accept=useCallback((result:Awaited<ReturnType<typeof requestSession>>,generation:number)=>{
    if(generation!==epoch.current)throw new Error("Account changed during lobby recovery.");
    const expectedAccount=appRef.current.authUser?.id??null;
    if((result.accountId??null)!==expectedAccount){appRef.current.invalidateAccountSession();throw new Error("Account session changed.");}
    const old=recoveryRef.current,prior=memberOf(old),next=memberOf(result);
    // Keep controller secrets in the existing session credential store, never in the lobby response cache.
    const publicResult={...result};delete publicResult.claim;delete publicResult.training;delete publicResult.result;
    recoveryRef.current=publicResult;lastReconciled.current=Date.now();setRecovery(publicResult);availability.current=false;setUnavailable(false);setError("");
    if(prior&&(!next||prior.membership.id!==next.membership.id)){
      const oldSeries=prior.lobby.currentSeriesId??prior.lobby.previousSeriesId;
      if(oldSeries){removeControllerCache(identityRef.current,prior.membership.id,oldSeries);appRef.current.clearManagedMatch(oldSeries);}
      checkpoint.current=null;setClaimedSeries(null);
      if(!next&&result.status==="none")appRef.current.notify("Lobby membership ended.");
    }
    // Do not announce every heartbeat. Compare two verified observations of
    // the same membership while the user is browsing elsewhere.
    if(prior&&next&&prior.membership.id===next.membership.id&&!["/play/lobby","/play/match"].includes(pathRef.current)){
      const before=prior.preparation?.seats?.find(s=>!s.own),after=next.preparation?.seats?.find(s=>!s.own);
      const oldSeries=prior.lobby.currentSeriesId,newSeries=next.lobby.currentSeriesId;
      const message=!oldSeries&&newSeries?"Game started. Return to your lobby to play."
        :oldSeries&&!newSeries?"Series completed."
        :after&&before?.membershipId!==after.membershipId?"Opponent joined your lobby."
        :before&&!after?"Opponent left your lobby."
        :before?.connected&&!after?.connected?"Opponent disconnected."
        :!before?.ready&&after?.ready?"Opponent is ready.":"";
      if(message)appRef.current.notify(message);
    }
    const installed=appRef.current.match?.id;
    if(installed&&installed!==next?.lobby.currentSeriesId&&installed!==next?.lobby.previousSeriesId)appRef.current.clearManagedMatch(installed);
    const ended=prior?.lobby.currentSeriesId;
    const retainFinal=pathRef.current==="/play/match"&&prior?.membership.id===next?.membership.id&&!next?.lobby.currentSeriesId&&(canRetainCompletedBattlefield(appRef.current.match,next?.lobby.previousSeriesId)||Boolean(appRef.current.match?.id===ended&&canRetainCompletedBattlefield(readMatchStore().match,next?.lobby.previousSeriesId)));
    // Do not navigate away from an observed final battlefield. If recovery
    // has no matching final snapshot, the durable result route remains the fallback.
    if(!retainFinal&&ended && (result.status==="none" || next?.lobby.previousSeriesId===ended && !next.lobby.currentSeriesId) && ["/play/match","/play/lobby"].includes(pathRef.current))routerRef.current.replace("/play/result?seriesId="+encodeURIComponent(ended)+"&fresh=1");
    else if(shouldEnterStartedSeries(pathRef.current,seriesOf(old),seriesOf(result)))routerRef.current.push("/play/match");
    return result;
  },[]);
  const enqueue=useCallback(<T,>(operation:(generation:number,signal:AbortSignal|undefined,request:Requester)=>Promise<T>)=>{
    const generation=epoch.current,signal=abort.current?.signal,expectedIdentity=identityRef.current;
    const run=async()=>{
      if(generation!==epoch.current||signal?.aborted)throw new Error("Lobby identity changed.");
      const result=await operation(generation,signal,(body,headers={})=>requestSession(body,headers,signal,expectedIdentity));
      if(generation!==epoch.current)throw new Error("Lobby identity changed.");
      return result;
    };
    const next=queue.current.catch(()=>{}).then(run);
    queue.current=next.catch(()=>{});
    return next;
  },[]);
  // Authoritative UI reconciliation never waits behind the command queue.
  // A response which raced with a mutation is discarded rather than overwriting it.
  const refresh=useCallback(()=>{
    if(refreshing.current){queuedRefresh.current=true;return refreshing.current;}
    const generation=epoch.current,revision=commandRevision.current;
    const signal=abort.current?.signal,expectedIdentity=identityRef.current;
    const started=performance.now();
    const pending=(async()=>{
      const result=await requestSession(null,{},signal,expectedIdentity);
      if(generation!==epoch.current||revision!==commandRevision.current)return null;
      const accepted=accept(result,generation);
      console.info(JSON.stringify({event:"lobby_recovery_latency",durationMs:Math.round(performance.now()-started),via:realtimeRef.current?"realtime":"fallback"}));
      return accepted;
    })().catch(cause=>{
      if(generation===epoch.current&&revision===commandRevision.current){
        if(cause.status===409&&cause.message==="Lobby identity changed. Refresh and retry.")appRef.current.invalidateAccountSession();
        availability.current=true;setUnavailable(true);setError(cause.message||"Lobby recovery failed.");
      }
      return null;
    }).finally(()=>{
      if(generation!==epoch.current||refreshing.current!==pending)return;
      refreshing.current=null;
      if(queuedRefresh.current){queuedRefresh.current=false;void refresh();}
    });
    refreshing.current=pending;return pending;
  },[accept]);
  const renewMembership=useCallback(async()=>{
    const current=memberOf(recoveryRef.current),generation=epoch.current;
    if(!current||heartbeatPending.current)return;
    const controller=abort.current,expectedIdentity=identityRef.current;
    heartbeatPending.current=true;
    const started=performance.now();
    try{
      const response=await fetch("/api/lobby/session",{
        method:"POST",cache:"no-store",credentials:"same-origin",
        headers:{"content-type":"application/json","x-lobby-identity":expectedIdentity},
        body:JSON.stringify({action:"heartbeat-only",membershipId:current.membership.id}),
        signal:controller?AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),
      });
      if(generation!==epoch.current)return;
      if(!response.ok){
        if([401,403,409].includes(response.status))void refresh();
        else console.warn("Lobby heartbeat failed",response.status);
        return;
      }
      console.info(JSON.stringify({event:"lobby_heartbeat_latency",durationMs:Math.round(performance.now()-started)}));
    }catch(error){
      if(generation===epoch.current&&!controller?.signal.aborted)console.warn("Lobby membership renewal unavailable",String(error));
    }finally{if(generation===epoch.current)heartbeatPending.current=false;}
  },[refresh]);
  useLayoutEffect(()=>{
    epoch.current+=1;abort.current?.abort();abort.current=new AbortController();
    queue.current=Promise.resolve();refreshing.current=null;queuedRefresh.current=false;heartbeatPending.current=false;
    commandRevision.current+=1;availability.current=false;lastReconciled.current=0;
    realtimeRef.current=false;setRealtimeConnected(false);
    const old=memberOf(recoveryRef.current);
    if(identityRef.current!==identity){
      const series=appRef.current.match?.id??old?.lobby.currentSeriesId??old?.lobby.previousSeriesId;
      if(series)appRef.current.clearManagedMatch(series);
      identityRef.current=identity;
    }
    recoveryRef.current=initial;setRecovery(initial);setError("");setUnavailable(false);setBusy(false);checkpoint.current=null;setClaimedSeries(null);setCheckpointError("");
    if(!authenticatedReady)return ()=>abort.current?.abort();
    void refresh();
    // Heartbeats are cheap writes and are intentionally independent of UI
    // refreshes and game commands. A connected socket makes routine reads rare.
    const timer=window.setInterval(()=>{
      void renewMembership();
      if(!navigator.onLine)return;
      if(!realtimeRef.current||Date.now()-lastReconciled.current>=SOCKET_RECONCILE_MS)void refresh();
    },HEARTBEAT_MS);
    let lastWake=0;
    const wake=()=>{if(document.visibilityState!=="visible"||!navigator.onLine||Date.now()-lastWake<1000)return;lastWake=Date.now();void refresh();void renewMembership();};
    window.addEventListener("online",wake);window.addEventListener("focus",wake);document.addEventListener("visibilitychange",wake);
    return ()=>{epoch.current+=1;abort.current?.abort();clearInterval(timer);window.removeEventListener("online",wake);window.removeEventListener("focus",wake);document.removeEventListener("visibilitychange",wake);};
  },[identity,authenticatedReady,refresh,renewMembership]);
  const socketMember=memberOf(recovery)?.membership.id??null;
  const socketLobby=memberOf(recovery)?.lobby.id??null;
  useEffect(()=>{
    if(!authenticatedReady||!socketMember||!socketLobby)return;
    let socket:WebSocket|null=null,retry:number|undefined,disposed=false,attempts=0;
    const connection=(connected:boolean)=>{
      if(disposed)return;
      realtimeRef.current=connected;setRealtimeConnected(connected);
    };
    const connect=()=>{
      if(disposed||!navigator.onLine||socket?.readyState===WebSocket.OPEN||socket?.readyState===WebSocket.CONNECTING)return;
      if(retry!==undefined){clearTimeout(retry);retry=undefined;}
      const protocol=location.protocol==="https:"?"wss:":"ws:";
      socket=new WebSocket(protocol+"//"+location.host+"/api/lobby/socket?lobbyId="+encodeURIComponent(socketLobby)+"&membershipId="+encodeURIComponent(socketMember),"bbp-lobby-v1");
      socket.addEventListener("open",()=>{if(disposed)return;attempts=0;connection(true);void renewMembership();void refresh();});
      socket.addEventListener("message",event=>{
        if(disposed)return;
        let message:{type?:string}={};
        try{message=JSON.parse(String(event.data)) as {type?:string};}catch{return;}
        if(message.type==="lobby.changed"){
          // D1 also writes system chat events for joins, readiness and series transitions.
          window.dispatchEvent(new Event("bbp:lobby-chat-changed"));
          const started=performance.now();
          void refresh().then(()=>console.info(JSON.stringify({event:"lobby_invalidation_recovery",durationMs:Math.round(performance.now()-started)})));
        }else if(message.type==="lobby.chat-changed")window.dispatchEvent(new Event("bbp:lobby-chat-changed"));
      });
      socket.addEventListener("close",()=>{
        if(disposed)return;
        connection(false);void refresh();
        const delay=Math.min(15000,1000*2**Math.min(attempts++,4))*(0.8+Math.random()*0.4);
        retry=window.setTimeout(connect,delay);
      });
      socket.addEventListener("error",()=>{try{socket?.close();}catch{}});
    };
    const ping=window.setInterval(()=>{if(socket?.readyState===WebSocket.OPEN)socket.send("ping");},25000);
    const wake=()=>{if(navigator.onLine)connect();};
    connect();window.addEventListener("online",wake);
    return ()=>{disposed=true;realtimeRef.current=false;setRealtimeConnected(false);
      if(retry!==undefined)clearTimeout(retry);clearInterval(ping);window.removeEventListener("online",wake);socket?.close(1000,"Lobby view closed");};
  },[authenticatedReady,identity,socketMember,socketLobby,refresh,renewMembership]);
  const command=useCallback((body:Record<string,unknown>,headers:HeadersInit={})=>{
    const generation=epoch.current;commandRevision.current+=1;setBusy(true);
    let stale=false;const started=performance.now();
    return enqueue(async(g,signal,request)=>{
      let current=recoveryRef.current;
      if(["create","join"].includes(String(body.action))){
        if(availability.current)throw new Error("Verify membership before creating or joining a lobby.");
        if(current.status==="identity-required"){
          await request({action:"bootstrap"});
          current=accept(await request(null),g);
        }
        if(current.status!=="none")throw new Error("You already belong to a lobby, or membership has not been verified.");
      }
      const result=await request(body,headers);
      return accept(result,g);
    }).catch(cause=>{if(generation===epoch.current){
      if(!cause.status||cause.status>=500){availability.current=true;setUnavailable(true);}
      if(cause.status===409)stale=true;
      setError(cause.message||"Lobby command failed.");
    }throw cause;})
      .finally(()=>{
        if(generation===epoch.current){
          commandRevision.current+=1;setBusy(false);
          if(stale)void refresh();
        }
        console.info(JSON.stringify({event:"lobby_command_latency",action:String(body.action),durationMs:Math.round(performance.now()-started)}));
      });
  },[accept,enqueue,refresh]);
  const claimGame=useCallback(async(takeover=false)=>{
    const generation=epoch.current;
    const current=memberOf(recoveryRef.current),seriesId=current?.lobby.currentSeriesId;
    if(!seriesId)throw new Error("No active series.");
    const isTraining=current.lobby.mode==="training";
    const appNow=appRef.current;
    let result;
    if(isTraining){
      result=await command({action:"recover-training",membershipId:current.membership.id,seriesId});
      if(generation!==epoch.current)throw new Error("Identity changed during recovery.");
      const saved=result.training;
      if(!saved?.state||saved.state.id!==seriesId)throw new Error("Invalid Training checkpoint.");
      checkpoint.current={seriesId,membershipId:current.membership.id,revision:saved.revision,version:saved.state.version,blocked:false};
      setCheckpointError("");
      result={state:saved.state,playerId:current.membership.id,capability:"",controllerId:"",checkpointRevision:saved.revision};
    }else{
      const offer=current.controller;
      if(!offer||offer.seriesId!==seriesId)throw new Error("Controller recovery unavailable. Refresh the lobby.");
      const headers=appNow.match?.id===seriesId&&appNow.matchCapability&&appNow.matchControllerId?{"x-match-capability":appNow.matchCapability,"x-match-controller":appNow.matchControllerId}:readControllerCache(identityRef.current,current.membership.id,seriesId);
      const response=await command({action:"claim-controller",membershipId:current.membership.id,seriesId,expectedCapabilityVersion:offer.capabilityVersion,takeover},headers);
      result=response.claim;
      if(!result?.capability||!result?.controllerId||result.state?.id!==seriesId)throw new Error("Incomplete controller recovery.");
    }
    if(generation!==epoch.current||memberOf(recoveryRef.current)?.lobby.currentSeriesId!==seriesId)throw new Error("Series changed during recovery.");
    const isCurrent=()=>generation===epoch.current&&memberOf(recoveryRef.current)?.lobby.currentSeriesId===seriesId;
    if(!await appRef.current.installManagedMatch({...result,online:!isTraining,isCurrent})||!isCurrent())throw new Error("Series changed during recovery.");
    if(!isTraining)writeControllerCache(identityRef.current,current.membership.id,seriesId,result.capability,result.controllerId);
    setClaimedSeries(seriesId);
    return result.state;
  },[command]);
  const flushTraining=useCallback(()=>{
    const saved=checkpoint.current,current=memberOf(recoveryRef.current),state=readMatchStore().match??appRef.current.match;
    if(!saved||saved.blocked||current?.lobby.currentSeriesId!==saved.seriesId||state?.id!==saved.seriesId||state.version<=saved.version)return Promise.resolve();
    if(saved.pending)return saved.pending;
    const action=isCompletedSeriesResult(state)?"complete-training":"checkpoint-training";
    const pending=command({action,membershipId:saved.membershipId,seriesId:saved.seriesId,expectedRevision:saved.revision,state})
      .then(result=>{if(checkpoint.current!==saved)return;if(!result.training)throw Error("Missing Training revision.");saved.version=state.version;saved.revision=result.training.revision;if(action==="complete-training")checkpoint.current=null;setCheckpointError("");})
      .catch(cause=>{if(checkpoint.current!==saved)return;if(cause.status===409||cause.status===403){saved.blocked=true;setCheckpointError("Training checkpoint changed on another device. Return to the game and recover the saved state before continuing.");}else setCheckpointError("Training checkpoint not saved. Retrying while connected.");})
      .finally(()=>{saved.pending=null;});
    saved.pending=pending;return pending;
  },[command]);
  useLayoutEffect(()=>registerIdentityPreflight(async()=>{
    const saved=checkpoint.current;if(!saved)return;
    await flushTraining();
    if(checkpoint.current===saved)await flushTraining();
    const latest=readMatchStore().match??appRef.current.match;
    if(checkpoint.current===saved&&(saved.blocked||latest?.id===saved.seriesId&&latest.version>saved.version))throw new Error("Training progress could not be saved. Retry before changing identity.");
  }),[flushTraining]);
  useEffect(()=>{
    if(!authenticatedReady)return;
    const timer=window.setInterval(()=>void flushTraining(),3000);
    return ()=>clearInterval(timer);
  },[authenticatedReady,flushTraining]);
  useEffect(()=>{
    if(!authenticatedReady||!claimedSeries)return;
    const timer=window.setTimeout(()=>void flushTraining(),500);
    return ()=>clearTimeout(timer);
  },[app.match?.version,claimedSeries,authenticatedReady,flushTraining]);
  useEffect(()=>{
    const replaced=()=>{setClaimedSeries(null);void refresh();};
    window.addEventListener("bbp-match-session-replaced",replaced);
    return ()=>window.removeEventListener("bbp-match-session-replaced",replaced);
  },[refresh]);
  const finalizeTrainingResult=useCallback(async(seriesId:string)=>{
    const generation=epoch.current;
    await flushTraining();
    if(checkpoint.current?.seriesId===seriesId)await flushTraining();
    if(generation!==epoch.current)throw Error("Lobby identity changed.");
    const saved=checkpoint.current;
    if(saved?.seriesId===seriesId)throw Error("Could not save the training result. Please retry.");
  },[flushTraining]);
  const returnToLobby=useCallback(async()=>{const generation=epoch.current;await flushTraining();if(generation===epoch.current)router.push("/play/lobby");},[flushTraining,router]);
  const returnToGame=useCallback(()=>router.push("/play/match"),[router]);
  const recoverResult=useCallback(async()=>{
    const current=memberOf(recoveryRef.current),seriesId=current?.lobby.previousSeriesId;
    if(!seriesId)throw new Error("No previous series.");
    const response=await command({action:"recover-result",membershipId:current.membership.id,seriesId});
    return response.result;
  },[command]);
  const value=useMemo(()=>({recovery,error,unavailable,busy,realtimeConnected,refresh,command,claimGame,claimedSeries,checkpointError,flushTraining,finalizeTrainingResult,returnToLobby,returnToGame,recoverResult}),
    [recovery,error,unavailable,busy,realtimeConnected,refresh,command,claimGame,claimedSeries,checkpointError,flushTraining,finalizeTrainingResult,returnToLobby,returnToGame,recoverResult]);
  return value;
}
export function LobbySessionProvider({children}:React.PropsWithChildren){
  const value=useSessionState();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
