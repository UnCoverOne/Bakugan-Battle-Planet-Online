"use client";
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {captureCoreReturns} from "../../lib/coreReturns";
import type {MatchState} from "../../lib/game";
import type {PublicGameEvent} from "../../lib/engine/projection";
import {isCompletedSeriesResult,matchEndView} from "../../lib/match-result-navigation";
import {ALTERNATE_WIN_SETTLED_EVENT,alternateWinKey,alternateWinSettled,resolveAlternateWin,markAlternateWinSettled} from "./alternateWinPresentation";
import {useAppFields} from "../application/AppProvider";
import {useReducedMotion} from "../application/useReducedMotion";
import {useLobbySession} from "../application/LobbySessionProvider";
import {MATCH_UPDATE_EVENT,finalizeCompletedMatchExit,publishMatch,readMatchStore,matchRuntimeGeneration,useMatchSelector,useMatchTransport} from "./matchStore";
import {MatchEndWindow} from "./MatchEndWindow";
import {useBakuCorePresentation} from "./BakuCorePresentation";
export {MATCH_UPDATE_EVENT};
const GAME_ROUTE_PATHS:Record<string,string>={entry:"/",dashboard:"/dashboard",play:"/play",lobby:"/play/lobby",match:"/play/match",result:"/play/result"};
export function writeCoordinatedMatch(next:MatchState,events?:readonly PublicGameEvent[]){return publishMatch(captureCoreReturns(readMatchStore().match,next),true,events);}
export function pathnameForGameRoute(route:string){return GAME_ROUTE_PATHS[route]??null;}
const ResultContext=createContext({reopen:()=>{},ready:false});
export function useMatchEndWindow(){return useContext(ResultContext);}

export function MatchStateCoordinator({children}:{children:ReactNode}){
  const router=useRouter();
  const {nextSeriesGame}=useAppFields(["nextSeriesGame"]);
  const session=useLobbySession();
  useMatchTransport();
  const {match,playerId,route}=useMatchSelector(state=>({match:state.match,playerId:state.playerId,route:state.route}));
  const reduced=useReducedMotion();
  const {rollPresentationPending}=useBakuCorePresentation();
  const local=playerId??match?.players[0]?.id,opponent=match?.players.find(p=>p.id!==local)?.id;
  const view=route==="match"?matchEndView(match,local,opponent):null;
  const key=view?.key??"";
  const [ready,setReady]=useState(""),[dismissed,setDismissed]=useState("");
  const [pendingKey,setPendingKey]=useState(""),[failure,setFailure]=useState<{key:string;message:string}|null>(null);
  const inFlight=useRef("");
  const busy=Boolean(key&&pendingKey===key);
  const canShow=Boolean(key&&ready===key&&!rollPresentationPending);
  useEffect(()=>{
    if(!key||!match)return;
    const alternate=alternateWinKey(match);
    if(alternate){
      if(alternateWinSettled(alternate)){setReady(key);return;}
      const reveal=(event:Event)=>{if((event as CustomEvent<string>).detail===alternate)setReady(key);};
      window.addEventListener(ALTERNATE_WIN_SETTLED_EVENT,reveal);
      // Safety net only: normal handoff is driven by runtime settlement.
      const watchdog=window.setTimeout(()=>{markAlternateWinSettled(alternate);window.dispatchEvent(new CustomEvent(ALTERNATE_WIN_SETTLED_EVENT,{detail:alternate}));setReady(key);},(resolveAlternateWin(match)?.duration??4000)+1500);
      return()=>{clearTimeout(watchdog);window.removeEventListener(ALTERNATE_WIN_SETTLED_EVENT,reveal);};
    }
    const timer=window.setTimeout(()=>setReady(key),reduced?0:450);
    return()=>clearTimeout(timer);
  },[key,match,reduced]);
  const reopen=()=>{if(canShow)setDismissed("");};
  const proceed=async()=>{
    if(!key||!canShow||inFlight.current)return;
    const current=readMatchStore(),initial=current.match;
    if(current.route!=="match"||!initial||initial.id+":"+initial.gameNumber!==key||initial.phase!=="result")return;
    const generation=matchRuntimeGeneration();
    const stillCurrent=()=>generation===matchRuntimeGeneration()&&readMatchStore().match?.id===initial.id&&readMatchStore().route==="match";
    inFlight.current=key;setPendingKey(key);setFailure(null);
    try{
      const finish=async()=>{
        // Training completion must be checkpointed before loading the durable result.
        await session.finalizeTrainingResult(initial.id);
        if(!stillCurrent())return;
        if(!finalizeCompletedMatchExit())throw Error("Match result is no longer available.");
        router.replace("/play/result?seriesId="+encodeURIComponent(initial.id)+"&fresh=1");
      };
      if(isCompletedSeriesResult(initial)){await finish();return;}
      const actor=current.playerId??initial.players[0]?.id;
      if(!actor)throw Error("Player unavailable.");
      const acknowledged=(initial.resultAcknowledgedBy??[]).includes(actor);
      const next=acknowledged?initial:await nextSeriesGame();
      if(!stillCurrent())return;
      if(next)publishMatch(next);
      const latest=readMatchStore().match;
      if(isCompletedSeriesResult(latest)){await finish();return;}
      if(!latest||latest.id!==initial.id||latest.gameNumber===initial.gameNumber&&latest.phase==="result"&&!(latest.resultAcknowledgedBy??[]).includes(actor))throw Error("Could not continue to the lobby. Please retry.");
      await session.returnToLobby();
    }catch(cause){if(stillCurrent())setFailure({key,message:cause instanceof Error?cause.message:"Could not continue."});}
    finally{if(inFlight.current===key){inFlight.current="";setPendingKey("");}}
  };
  return <ResultContext.Provider value={{reopen,ready:canShow}}>
    {children}
    {view&&canShow&&dismissed!==key&&<MatchEndWindow key={key} view={view} busy={busy} error={failure?.key===key?failure.message:""} onClose={()=>{if(!inFlight.current)setDismissed(key);}} onContinue={()=>void proceed()}/>}
  </ResultContext.Provider>;
}
