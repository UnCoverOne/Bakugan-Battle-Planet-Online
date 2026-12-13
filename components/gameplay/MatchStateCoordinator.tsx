"use client";
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {captureCoreReturns} from "../../lib/coreReturns";
import type {MatchState} from "../../lib/game";
import type {PublicGameEvent} from "../../lib/engine/projection";
import {isCompletedSeriesResult,matchEndView} from "../../lib/match-result-navigation";
import {dispatchPresentation,resultHoldDefinition,resultRecoveryDefinition} from "./animation/definitions/presentationDefinitions";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {useAppFields} from "../application/AppProvider";
import {useMotionRuntime,usePresentationBlocking} from "./animation/core/useMotionRuntime";
import {useReducedMotion} from "../application/useReducedMotion";
import {useLobbySession} from "../application/LobbySessionProvider";
import {finalizeCompletedMatchExit,publishMatch,readMatchStore,matchRuntimeGeneration,useMatchSelector,useMatchTransport} from "./matchStore";
import {MatchEndWindow} from "./MatchEndWindow";
const GAME_ROUTE_PATHS:Record<string,string>={entry:"/",dashboard:"/",play:"/play",lobby:"/play/lobby",match:"/play/match",result:"/play/result"};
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
  const reduced=useReducedMotion(),runtime=useMotionRuntime();
  const presentationBlocking=usePresentationBlocking();
  const local=playerId??match?.players[0]?.id,opponent=match?.players.find(p=>p.id!==local)?.id;
  const view=route==="match"?matchEndView(match,local,opponent):null;
  const key=view?.key??"";
  const {alternateWin,gameEnded,events}=usePresentationTransition();
  const [celebration,setCelebration]=useState("");
  useEffect(()=>{
    if(!key)setCelebration("");
    else if(events.some(event=>event.kind==="game-ended"))setCelebration(key);
  },[key,events]);
  const alternate=alternateWin?.id??"";
  const [ready,setReady]=useState(""),[dismissed,setDismissed]=useState("");
  const [pendingKey,setPendingKey]=useState(""),[failure,setFailure]=useState<{key:string;message:string}|null>(null);
  const inFlight=useRef("");
  const busy=Boolean(key&&pendingKey===key);
  const canShow=Boolean(key&&ready===key&&!presentationBlocking);
  useEffect(()=>{
    if(!key||!gameEnded)return;
    if(alternateWin){
      if(runtime.isSettled(alternate)){setReady(key);return;}
      const recovery:{cancel?:()=>void}={};
      const reveal=()=>{if(runtime.isSettled(alternate)){setReady(key);recovery.cancel?.();}};
      const unsubscribe=runtime.subscribe(reveal);
      // Safety net only: normal handoff is driven by runtime settlement.
      let disposed=false;
      recovery.cancel=dispatchPresentation(runtime,resultRecoveryDefinition,alternateWin,{reduced,attemptId:runtime.nextId(alternate+":recovery")},{onFrame:()=>{},onSettle:()=>{if(!disposed&&!runtime.isSettled(alternate)){runtime.settle(alternate);setReady(key);}}});
      reveal();
      return()=>{disposed=true;unsubscribe();recovery.cancel?.();};
    }
    if(reduced){setReady(key);return;}
    let disposed=false;
    const cancel=dispatchPresentation(runtime,resultHoldDefinition,gameEnded,{reduced,attemptId:runtime.nextId(gameEnded.id+":hold")},{onFrame:()=>{},onSettle:()=>{if(!disposed)setReady(key);}});
    return()=>{disposed=true;cancel();};
  },[key,alternate,alternateWin,gameEnded,reduced,runtime]);
  const reopen=()=>{if(canShow){setCelebration("");setDismissed("");}};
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
    {view&&canShow&&dismissed!==key&&<MatchEndWindow key={key} celebrate={celebration===key} view={view} busy={busy} error={failure?.key===key?failure.message:""} onClose={()=>{if(!inFlight.current)setDismissed(key);}} onContinue={()=>void proceed()}/>}
  </ResultContext.Provider>;
}
