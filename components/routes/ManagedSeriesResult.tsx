"use client";
import { aiPlayerName, isTrainingBot } from "../../lib/ai-identity";
import { AiOpponentAvatar } from "../profile/AiOpponentAvatar";
import type {SeriesResult} from "../../lib/series-result-model";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useLobbySession} from "../application/LobbySessionProvider";
import {useAppFields} from "../application/AppProvider";
import {useReducedMotion} from "../application/useReducedMotion";
import {ProfileAvatar} from "../profile/ProfileAvatar";
import {MatchResultSocial} from "../social/MatchResultSocial";
import {LucideIcon} from "../design-system/LucideIcon";
import {OriginalImage} from "../media/OriginalImage";
import {FACTION_SYMBOLS} from "../../lib/card-filters";
import {rankForBp,rankProgress} from "../../lib/ranked";
import styles from "./ManagedSeriesResult.module.css";
import {LoadingScreen} from "../application/LoadingScreen";
import {SystemState} from "../application/SystemState";

const formatName=(format="")=>/^bo\d+$/i.test(format??"")?"Best of "+Number(format.slice(2)):format;
const label=(value:unknown)=>typeof value==="string"?value.replace(/[-_]/g," "):"";
const outcomeLabels:Record<string,string>={victory:"Victory",defeat:"Defeat",draw:"Draw",cancelled:"Cancelled",abandoned:"Abandoned",unknown:"Series ended"};

function Progression({progression:p,seriesId,fresh}:{progression:NonNullable<SeriesResult["progression"]>;seriesId:string;fresh:boolean}){
  const reduced=useReducedMotion();
  const [shown,setShown]=useState(p.after),[reveal,setReveal]=useState(false);
  const start=useRef<number|null>(null);
  useEffect(()=>{
    if(!fresh||reduced||window.matchMedia("(prefers-reduced-motion: reduce)").matches||!p.delta){setShown(p.after);setReveal(false);return;}
    const key="bb-series-progression:"+seriesId;
    if(start.current===null){
      try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,"1");}catch{/* Animation remains available without storage. */}
      start.current=performance.now();
    }
    const began=start.current;
    let frame=0;
    const tick=(now:number)=>{
      const elapsed=now-began;
      const t=Math.max(0,Math.min(1,(elapsed-350)/1400));
      const eased=t*t*(3-2*t);
      setShown(Math.round(p.before+p.delta*eased));
      const promotion=p.previousRank!==p.rank;
      setReveal(promotion&&elapsed>=1750&&elapsed<3450);
      if(elapsed<(promotion?3450:1750))frame=requestAnimationFrame(tick);
    };
    tick(performance.now());
    return ()=>cancelAnimationFrame(frame);
  },[seriesId,fresh,reduced,p.before,p.after,p.delta,p.previousRank,p.rank]);
  const {rank,nextRankAt:next}=rankProgress(shown);
  const floor=(next??1800)-p.interval;
  const percent=(value:number)=>Math.max(0,Math.min(100,(value-floor)/p.interval*100));
  const delta=p.delta>0?"+"+p.delta:p.delta<0?"−"+Math.abs(p.delta):"0";
  return <section className={styles.progression} aria-label="Ranked progression">
    <div className={styles.progressBody} data-reveal={reveal||undefined}>
      {reveal?<div className={styles.promotion}><span>{p.delta>0?"Rank promotion":"Rank demotion"}</span><strong data-rank={p.rank}>{p.rank}</strong><small>{p.previousRank} → {p.rank}</small></div>:
        <><div className={styles.progressHeading}><div><strong data-rank={rank}>{rank}</strong><span>{shown.toLocaleString("en-GB")} BP</span>{shown===p.after&&p.previousRank!==p.rank&&<small>{p.previousRank} → {p.rank}</small>}</div><b data-change={p.delta>0?"up":p.delta<0?"down":"none"}>{delta} BP</b></div>
        {next!==null&&<><div className={styles.track} role="progressbar" aria-label="Progress towards next rank" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(shown)}><div style={{width:percent(shown)+"%"}}/><span data-change={p.delta<0?"down":"up"} style={{left:percent(Math.min(p.before,shown))+"%",width:Math.abs(percent(shown)-percent(p.before))+"%"}}/></div><div className={styles.thresholds}><span>{floor.toLocaleString("en-GB")}</span><span>{next.toLocaleString("en-GB")} · {rankForBp(next)}</span></div></>}</>}
    </div>
  </section>;
}
function Participant({player}:{player:SeriesResult["participants"][number]}){
  const contents=<>{isTrainingBot(player.id)?<AiOpponentAvatar className={styles.portrait}/>:<span className={styles.portrait} data-faction={player.faction}><ProfileAvatar className={styles.avatar} profile={{name:player.name??"Brawler",avatar:player.avatar??""}}/></span>}<strong>{aiPlayerName(player)||"Brawler"}</strong>{player.faction&&FACTION_SYMBOLS[player.faction]&&<OriginalImage src={FACTION_SYMBOLS[player.faction]} alt={player.faction} width="20" height="20"/>}</>;
  return player.userId&&!isTrainingBot(player.id)?<Link className={styles.participant} href={"/brawlers/"+encodeURIComponent(player.userId)}>{contents}</Link>:<div className={styles.participant}>{contents}</div>;
}

export function ManagedSeriesResult(){
  const params=useSearchParams();
  const {recovery,unavailable,error:sessionError,refresh}=useLobbySession();
  const {history,authUser,authChecking}=useAppFields(["history","authUser","authChecking"]);
  const identity=authUser?.id??"guest";
  const reduced=useReducedMotion();
  const seriesId=params.get("seriesId")??(recovery.status==="member"?recovery.lobby.previousSeriesId:null);
  const fresh=params.get("fresh")==="1";
  const [result,setResult]=useState<{identity:string;data:SeriesResult}|null>(null),[error,setError]=useState(""),[attempt,setAttempt]=useState(0),[loading,setLoading]=useState(true);
  useEffect(()=>{
    if(!seriesId||authChecking){setResult(null);setError("");return;}
    const controller=new AbortController();
    setResult(null);setError("");setLoading(true);
    const recover=async()=>{
      for(let i=0;i<8;i++){
        const response=await fetch("/api/lobby/result?seriesId="+encodeURIComponent(seriesId),{cache:"no-store",headers:{"x-lobby-identity":authUser?"account:"+authUser.id:"guest"},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
        const data=await response.json() as {result?:SeriesResult;error?:string};
        if(response.ok&&data.result?.seriesId===seriesId){if(!controller.signal.aborted){setResult({identity,data:data.result});setLoading(false);}return;}
        if(response.status!==404||!fresh)throw Error(data.error||"Result unavailable.");
        await new Promise(resolve=>setTimeout(resolve,750));
        if(controller.signal.aborted)return;
      }
      throw Error("The series result is not available yet.");
    };
    void recover().catch(cause=>{if(!controller.signal.aborted){setError(cause.message||"Result unavailable.");setLoading(false);}});
    return ()=>controller.abort();
  },[seriesId,attempt,fresh,identity,authChecking,authUser]);
  const data=!authChecking&&result?.identity===identity&&result.data?.seriesId===seriesId?result.data:null;
  const hasLobby=recovery.status==="member";
  const back=hasLobby?"/play/lobby":"/play";
  const backLabel=hasLobby?"Return to Lobby":"Return to Play";
  const recordId=data&&(data.recordId??history?.find(record=>record.id===data.seriesId||record.id===data.seriesId+"-"+(data.games.at(-1)?.number??1))?.id);
  if(!data){const exit=<Link className="bb-button bb-button--quiet" href={back}>{backLabel}</Link>;if(!error&&(authChecking||seriesId||(!unavailable&&recovery.status==="checking")))return <LoadingScreen label="Loading result…" actions={exit}/>;return <SystemState tone={error||unavailable?"error":"empty"} title="Result unavailable" description={error||sessionError||"No completed series is available."} actions={<>{unavailable&&!seriesId&&<button className="bb-button bb-button--primary" onClick={()=>void refresh()}>Retry</button>}{seriesId&&!loading&&<button className="bb-button bb-button--primary" onClick={()=>setAttempt(n=>n+1)}>Retry</button>}{exit}</>}/>;}
  const players=data.participants,scoreAvailable=players.length===2&&players.every(p=>p.score!==null);
  const opponent=authUser&&players.find(player=>player.userId&&player.userId!==authUser.id);
  return <section className={styles.screen} data-outcome={data.outcome} data-reduced-motion={reduced||undefined}>
    <header className={styles.heading}>
      <div className={styles.metadata}>{[label(data.mode),formatName(data.format),label(data.rulesFormat)].filter(Boolean).join(" · ")}</div>
      <h1>{outcomeLabels[data.outcome]??"Series ended"}</h1>
      {data.reason&&<p>{data.reason}</p>}
    </header>
    {players.length===2?<div className={styles.scoreboard}>
      <Participant player={players[0]}/>
      <div className={styles.score}>{scoreAvailable&&<strong aria-label={players[0].name+" "+players[0].score+", "+players[1].name+" "+players[1].score}>{players[0].score}<span>:</span>{players[1].score}</strong>}{Number.isFinite(data.rounds)&&(data.rounds??0)>0&&<small>{data.rounds} {data.rounds===1?"round":"rounds"}</small>}</div>
      <Participant player={players[1]}/>
    </div>:<div className={styles.participantList}>{players.map(p=><div key={p.id}><Participant player={p}/>{p.score!==null&&<strong>{p.score}</strong>}</div>)}</div>}
    {opponent&&<div className={styles.socialActions}><MatchResultSocial opponentUserId={opponent.userId} opponentName={opponent.name??"Brawler"} compact actionsOnly/></div>}
    {data.games.length>1&&data.gamesComplete&&<details className={styles.games}><summary aria-label="Completed game outcomes"><span className={styles.markers}>{data.games.slice(0,24).map(g=><span key={g.number} title={"Game "+g.number+" · "+g.outcome} data-outcome={g.outcome}>{g.outcome==="victory"?"W":g.outcome==="defeat"?"L":g.outcome==="draw"?"D":"–"}</span>)}{data.games.length>24&&<span>+{data.games.length-24}</span>}</span><LucideIcon name="chevron-down" size={16}/></summary><ol>{data.games.map(g=><li key={g.number}>Game {g.number} · {outcomeLabels[g.outcome]??g.outcome}{g.reason?" · "+g.reason:""}</li>)}</ol></details>}
    {data.progression&&<Progression key={seriesId} progression={data.progression} seriesId={data.seriesId} fresh={fresh}/>}
    <div className={styles.actions}>{recordId&&<Link className="bb-button" href={"/profile/records/"+encodeURIComponent(recordId)}>Match Record</Link>}<Link className="bb-button bb-button--primary" href={back}>{backLabel}<LucideIcon name="chevron-right" size={18}/></Link></div>
  </section>;
}
