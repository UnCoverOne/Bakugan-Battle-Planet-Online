"use client";
import {useConfirmation} from "../application/ConfirmationProvider";
import {useCallback,useEffect,useRef,useState} from "react";
import {usePathname,useRouter} from "next/navigation";
import {useLobbySession} from "../application/LobbySessionProvider";
import {useAppFields} from "../application/AppProvider";
import {lobbyRouteDecision} from "../../lib/lobby-client-routing";
import {canRetainCompletedBattlefield} from "../../lib/match-result-navigation";
import {readMatchStore} from "../gameplay/matchStore";
const retainedFinal=(match:ReturnType<typeof readMatchStore>["match"],previousSeriesId?:string|null)=>canRetainCompletedBattlefield(match,previousSeriesId)||Boolean(match?.id===previousSeriesId&&canRetainCompletedBattlefield(readMatchStore().match,previousSeriesId));
import { SeriesPreparation } from "./SeriesPreparation";
import styles from "./PersistentPlayRoutes.module.css";
import {LoadingScreen} from "../application/LoadingScreen";
import {SystemState} from "../application/SystemState";

const Button=({children,...props}:React.ButtonHTMLAttributes<HTMLButtonElement>)=><button type="button" className="bb-button" {...props}>{children}</button>;
export function PersistentPlayGuard({children}:React.PropsWithChildren){
  const session=useLobbySession(),router=useRouter(),pathname=usePathname();
  const {match}=useAppFields(["match"]);
  const r=session.recovery;
  const completedHere=r.status==="member"&&pathname==="/play/match"&&retainedFinal(match,r.lobby.previousSeriesId);
  const decision=lobbyRouteDecision(pathname,session.unavailable?"unavailable":r.status,r.status==="member",r.status==="member"&&Boolean(r.lobby.currentSeriesId||completedHere));
  useEffect(()=>{if(decision.startsWith("/"))router.replace(decision);},[decision,router]);
  if(decision==="block"){
    // An already authenticated active runtime may survive a temporary poll
    // outage; do not unlock admission or start a fresh claim from stale data.
    if(completedHere||pathname==="/play/match"&&r.status==="member"&&match?.id===r.lobby.currentSeriesId&&session.claimedSeries===match.id)return <>{children}</>;
    return session.unavailable?<SystemState tone="error" title="Lobby unavailable" description={session.error||"Could not recover your lobby."} actions={<button className="bb-button bb-button--primary" onClick={()=>void session.refresh()}>Retry</button>}/>:<LoadingScreen label="Recovering lobby…"/>;
  }
  if(decision!=="allow")return <LoadingScreen label="Opening lobby…"/>;
  return children;
}
export function PersistentMatchRoute({children}:React.PropsWithChildren){
  return <PersistentPlayGuard><ManagedGame>{children}</ManagedGame></PersistentPlayGuard>;
}
function ManagedGame({children}:React.PropsWithChildren){
  const confirmAction=useConfirmation();
  const session=useLobbySession(),{match}=useAppFields(["match"]);
  const r=session.recovery;
  const seriesId=r.status==="member"?r.lobby.currentSeriesId:null;
  const [claimError,setClaimError]=useState(""),[claiming,setClaiming]=useState(false);
  const attempted=useRef<string|null>(null);
  const completed=r.status==="member"&&retainedFinal(match,r.lobby.previousSeriesId);
  const claimed=seriesId&&session.claimedSeries===seriesId&&match?.id===seriesId;
  const claim=useCallback(async(takeover=false)=>{
    setClaiming(true);setClaimError("");
    try{await session.claimGame(takeover);}catch(cause){setClaimError(cause instanceof Error?cause.message:"Game unavailable");}
    finally{setClaiming(false);}
  },[session]);
  useEffect(()=>{
    if(!seriesId||claimed||session.unavailable||attempted.current===seriesId)return;
    attempted.current=seriesId;
    void claim();
  },[seriesId, claimed, session.unavailable, claim]);
  // The already installed final state remains visible; the result modal owns exit.
  const retainFinal=completed&&!seriesId;
  if(!match||(!claimed&&!retainFinal)){const back=<button className="bb-button bb-button--quiet" onClick={()=>void session.returnToLobby()}>Return to Lobby</button>;return !claimError||claiming?<LoadingScreen variant="viewport" label="Connecting to game…" actions={back}/>:<SystemState variant="viewport" tone="error" title="Game unavailable" description={claimError} actions={<><button className="bb-button bb-button--primary" onClick={async()=>{await session.refresh();void claim();}}>Retry</button>{r.lobby?.mode!=="training"&&<Button onClick={async()=>{if(await confirmAction({title:"Take over game",consequence:"The controller on the other device will be disconnected.",confirmLabel:"Take Over",danger:false}))void claim(true);}}>Take over controller</Button>}{back}</>}/>;}
  if(!retainFinal&&session.checkpointError?.startsWith("Training checkpoint changed"))return <SystemState variant="viewport" tone="error" title="Training recovery required" description={session.checkpointError} actions={<><button className="bb-button bb-button--primary" disabled={claiming} onClick={()=>void claim()}>Recover checkpoint</button><button className="bb-button bb-button--quiet" onClick={()=>void session.returnToLobby()}>Return to Lobby</button></>}/>;
  if (!retainFinal&&match.phase === "lobby") return <SeriesPreparation />;
  return <>
    {children}
    {!retainFinal&&match.phase!=="result"&&<div className={styles.gameReturn}><Button onClick={()=>void session.returnToLobby()}>Return to Lobby</Button>
      {session.checkpointError&&<><span role="alert">{session.checkpointError}</span><Button disabled={claiming} onClick={()=>void claim()}>Recover checkpoint</Button></>}</div>}
  </>;
}
