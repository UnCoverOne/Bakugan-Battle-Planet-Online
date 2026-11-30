"use client";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {captureCoreReturns} from "../../lib/coreReturns";
import type {MatchState} from "../../lib/game";
import {isCompletedSeriesResult} from "../../lib/match-result-navigation";
import {CoreReturnPlacementLayer} from "./CoreReturnPlacementLayer";
import {DRAGONOID_MAXIMUS_SKIP_EVENT,dragonoidMaximusResultDelay,dragonoidMaximusResultRemaining,isDragonoidMaximusResult} from "./alternateWinPresentation";
import {useAppFields} from "../application/AppProvider";
import {useReducedMotion} from "../application/useReducedMotion";
import {useLobbySession} from "../application/LobbySessionProvider";
import {MATCH_UPDATE_EVENT,finalizeCompletedMatchExit,publishMatch,readMatchStore,matchRuntimeGeneration,useMatchSelector,useMatchTransport} from "./matchStore";
export {MATCH_UPDATE_EVENT};
const GAME_ROUTE_PATHS:Record<string,string>={entry:"/",dashboard:"/dashboard",play:"/play",lobby:"/play/lobby",match:"/play/match",result:"/play/result"};
export function writeCoordinatedMatch(next: MatchState) {
  return publishMatch(captureCoreReturns(readMatchStore().match, next));
}

export function pathnameForGameRoute(route: string) {
  return GAME_ROUTE_PATHS[route] ?? null;
}

export function MatchStateCoordinator(){
  const router=useRouter();
  const {nextSeriesGame}=useAppFields(["nextSeriesGame"]);
  const session=useLobbySession();
  useMatchTransport();
  const {match,playerId,route}=useMatchSelector(state=>({match:state.match,playerId:state.playerId,route:state.route}));
  const reduced=useReducedMotion();
  const [skipped,setSkipped]=useState("");
  const [ready,setReady]=useState("");
  const [error,setError]=useState("");
  const handled=useRef("");
  const key=route==="match"&&match?.phase==="result"?match.id+":"+match.gameNumber:"";
  useEffect(()=>{
    if(!key||!match)return;
    const reveal=()=>setSkipped(key);
    window.addEventListener(DRAGONOID_MAXIMUS_SKIP_EVENT,reveal);
    const delay=isDragonoidMaximusResult(match)&&skipped!==key?dragonoidMaximusResultRemaining(match,Date.now(),dragonoidMaximusResultDelay(reduced)):0;
    const timer=window.setTimeout(()=>setReady(key),Math.max(0,delay));
    return ()=>{clearTimeout(timer);window.removeEventListener(DRAGONOID_MAXIMUS_SKIP_EVENT,reveal);};
  },[key,match,reduced,skipped]);
  useEffect(()=>{
    if(!key||ready!==key||!match||handled.current===key)return;
    handled.current=key;
    if(isCompletedSeriesResult(match)){
      finalizeCompletedMatchExit();
      void session.flushTraining();
      router.replace("/play/result?seriesId="+encodeURIComponent(match.id)+"&fresh=1");
    }else{
      const generation=matchRuntimeGeneration();
      void (async()=>{
        const acknowledged=Boolean(playerId&&(match.resultAcknowledgedBy??[]).includes(playerId));
        const next=acknowledged?match:await nextSeriesGame();
        if(generation!==matchRuntimeGeneration()||readMatchStore().match?.id!==match.id)return;
        if(next)publishMatch(next);
        const latest=next??readMatchStore().match;
        if(latest&&isCompletedSeriesResult(latest)){router.replace("/play/result?seriesId="+encodeURIComponent(latest.id)+"&fresh=1");return;}
        if(latest?.id===match.id&&latest.phase==="result"&&!(latest.resultAcknowledgedBy??[]).includes(playerId??"")){
          handled.current="";setError("Could not return to the lobby.");return;
        }
        await session.returnToLobby();
      })().catch(()=>{handled.current="";setError("Could not return to the lobby.");});
    }
  },[key,ready,match,playerId,nextSeriesGame,router,session]);
  return <>{route==="match"&&match?.phase==="retract"&&<CoreReturnPlacementLayer match={match} playerId={playerId}/>}
    {error&&key&&<div role="alert" className="bb-panel">{error} <button type="button" className="bb-button" onClick={()=>{handled.current="";setError("");setReady("");setSkipped(key);window.setTimeout(()=>setReady(key),0);}}>Retry</button></div>}</>;
}
