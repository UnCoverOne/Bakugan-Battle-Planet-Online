"use client";
import { AI_IDENTITY } from "../../lib/ai-identity";
import { AiOpponentAvatar } from "../profile/AiOpponentAvatar";
import { MotionValue } from "../design-system/MotionValue";
import type {DisplayDeck} from "./LobbyDeckPicker";
import type {MatchState} from "../../lib/game";
type Seat={name:string;host?:boolean;connected:boolean;ready:boolean;deckCount:number;decks:DisplayDeck[];problem?:string|null;deckProblems?:(string|null)[]};
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";
import {useConfirmation} from "../application/ConfirmationProvider";

import {useEffect,useMemo,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {SeriesPreparation} from "./SeriesPreparation";
import {primeMatchStore,readMatchStore,matchRuntimeGeneration,useMatchSelector,useMatchTransport} from "../gameplay/matchStore";
import {isCompletedSeriesResult} from "../../lib/match-result-navigation";
import Link from "next/link";
import {useLobbySession} from "../application/LobbySessionProvider";
import {useAppFields} from "../application/AppProvider";
import {ProfileAvatar} from "../profile/ProfileAvatar";
import {LucideIcon} from "../design-system/LucideIcon";
import {AdminModal} from "./AdminModal";
import {MetaSetSelector} from "./MetaSetSelector";
import metaStyles from "./MetaSetSelector.module.css";
import {CARDS} from "../../lib/data-runtime";
import {LOBBY_METAS,metaName,availableMetaSets,type MetaSetCode} from "../../lib/meta-formats";
import {LobbyDeckArtwork,LobbyDeckDetails,LobbyDeckPicker} from "./LobbyDeckPicker";
import { LobbyWorkspace } from "./LobbyWorkspace";
import styles from "./ManagedLobby.module.css";

const formatNames={standard:"Standard",singleton:"Singleton",competitive:"Competitive"};
const modes={training:"Training",casual:"Casual",ranked:"Ranked"};
function DeckSlot({deck,hidden=false,selected=false,editable=false,onEdit,problem,disabled,slot,compact=false}:{deck?:DisplayDeck|null;hidden?:boolean;selected?:boolean;editable?:boolean;onEdit:()=>void;problem?:string|null;disabled:boolean;slot:number;compact?:boolean}){
  const contents=deck?<><LobbyDeckArtwork deck={deck}/><LobbyDeckDetails deck={deck} problem={problem}/></>:
    <><div className={styles.placeholderArt}><LucideIcon name={hidden&&selected?"lock":editable?"plus":"rectangle-vertical"} size={26}/></div>
      <div className={styles.deckDetails}><strong className={styles.deckName}>{hidden&&selected?"Hidden deck":editable?"Select deck":"Empty deck slot"}</strong>
        <span className={styles.deckSet}>{hidden&&selected?"Selected":editable?"Choose from My Decks":"Not selected"}</span></div></>;
  const className=`${styles.slot} ${compact?styles.compactSlot:""}`;
  return editable?<button data-bb-control="button" type="button" className={className} disabled={disabled} onClick={onEdit} aria-label={`${deck?"Change":"Select"} deck ${slot+1}${deck?`: ${deck.name}`:""}`}>
    {contents}<span className={styles.change}>{deck?"Change deck":<LucideIcon name="chevron-right" size={18}/>}</span>
  </button>:<div className={className}>{contents}</div>;
}

function BrawlerSeat({seat,mode,count,own=false,ai=false,active,busy,onEdit,onReady,readyDisabled,onSync,avatar}:{seat?:Seat|null;mode:string;count:number;own?:boolean;ai?:boolean;active:boolean;busy:boolean;onEdit?:(index:number)=>void;onReady?:()=>void;readyDisabled?:boolean;onSync?:()=>void;avatar?:string}){
  const missing=!seat,hidden=mode==="ranked"&&!own;
  const connected=ai||Boolean(seat?.connected),ready=Boolean(seat?.ready);
  const status=missing?"Waiting for opponent":!connected?"Disconnected":active?"Series in progress":ready?"Ready":ai?"No compatible AI deck":"Not ready";
  const name=ai?AI_IDENTITY.name:missing?"Opponent":seat.name;
  return <section className={styles.seat} data-seat={own?"local":"opponent"} data-mode={mode} aria-label={own?"Your seat":ai?"Training AI":"Opponent seat"}>
    <header className={styles.identity}>
      {ai?<AiOpponentAvatar className={styles.avatar}/>:missing?<span className={styles.avatar}><LucideIcon name="plus" size={22}/></span>:<ProfileAvatar profile={{name,avatar:avatar??""}} className={styles.avatar}/>}
      <div className={styles.identityText}><h2 title={name}>{name}</h2><span>{ai?"Training AI":missing?"Open seat":own?"You":seat?.host?"Host":"Brawler"}{own&&seat?.host?" · Host":""}</span></div>
      <div className={styles.status} data-ready={!active&&ready&&connected?"true":"false"}><span className={styles.statusDot}/><MotionValue value={status} kind="status" /></div>
    </header>
    <div className={styles.deckHeader}><span>{count===1?"Deck":"Decks"}</span><span>{ai?"Automatically assigned":count>1?`${seat?.deckCount??0}/${count} selected`:""}</span></div>
    <div className={styles.slots}>
      {Array.from({length:count},(_,index)=><DeckSlot key={index} slot={index} compact={count>1}
        deck={hidden?null:seat?.decks?.[index]} hidden={hidden} selected={index<(seat?.deckCount??0)}
        editable={own&&!active} disabled={busy} onEdit={()=>onEdit?.(index)} problem={own?seat?.deckProblems?.[index]:null}/>)}
    </div>
    <footer className={styles.seatFooter}>
      {own?<><span className={styles.seatHint}>{active?"Decks locked for this series":seat?.problem&&seat.deckCount>0?seat.problem:""}</span>
        <button data-bb-control="button" type="button" className={styles.readyButton} data-ready={ready?"true":"false"} disabled={busy||active||readyDisabled} onClick={onReady}>{ready?"Unready":"Ready"}</button></>:
        ai&&!seat?.ready&&!active?<><span className={styles.seatHint}>Automatic assignment unavailable</span><button data-bb-control="button" type="button" className={styles.textButton} disabled={busy} onClick={onSync}>Retry assignment</button></>:
        <span className={styles.seatHint}>{missing?"Share the room code to invite a Brawler.":ai?"AI deck selected automatically":hidden?"Opponent deck choices are hidden.":""}</span>}
    </footer>
  </section>;
}
function RuleField({label,value,editable,children,onChange,disabled=false}:React.PropsWithChildren<{label:string;value:string;editable?:boolean;onChange?:(value:string)=>void;disabled?:boolean}>){
  return <label className={styles.ruleField}><span>{label}</span>{editable?
    <select data-bb-control="field" value={value} disabled={disabled} aria-label={label} onChange={event=>onChange?.(event.target.value)}>{children}</select>:
    <span className={styles.ruleValue}>{value}</span>}</label>;
}
export function ManagedLobby(){
  const confirmAction=useConfirmation();
  const router=useRouter();
  const intermissionSeries=useRef<string|null>(null);
  const session=useLobbySession(),{decks,profile,match,playerId,catalogueRevision}=useAppFields(["decks","profile","match","playerId","catalogueRevision"]);
  const r=session.recovery,room=r.lobby,p=r.preparation;
  const own=p?.seats.find(s=>s.own),active=Boolean(room?.currentSeriesId),host=room?.hostMemberId===r.membership?.id;
  const localSeries=active&&!!match&&!!room&&match.id===room.currentSeriesId&&session.claimedSeries===room.currentSeriesId;
  const intermission=localSeries&&(match.phase==="result"&&!isCompletedSeriesResult(match)||match.phase==="lobby"&&((match.completedGames?.length??0)>0||Object.values(match.series).some(n=>n>0)));
  const [picker,setPicker]=useState<number|null>(null),[localError,setLocalError]=useState(""),[copyState,setCopyState]=useState(""),[pending,setPending]=useState<string|null>(null);
  const [customDraft,setCustomDraft]=useState<MetaSetCode[]|null>(null);
  const [inspectMeta,setInspectMeta]=useState(false);
  const availableSets=useMemo(()=>{void catalogueRevision;return availableMetaSets(CARDS.map(card=>card.catalogId));},[catalogueRevision]);
  const syncKey=useRef(""),copyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),inFlight=useRef(false),startId=useRef<{version:number;id:string}|null>(null);
  useEffect(()=>{
    if(!room||!r.membership||!p||active)return;
    const key=`${r.membership.id}:${room.previousSeriesId??"initial"}`;
    if(syncKey.current===key)return;
    syncKey.current=key;
    void session.command({action:"sync-preparation",membershipId:r.membership.id}).catch(()=>{});
  },[active,room,r.membership,p,session]);
  useEffect(()=>{setPicker(null);setCustomDraft(null);setInspectMeta(false);setLocalError("");setCopyState("");startId.current=null;},[r.membership?.id]);
  useEffect(()=>{if(active){setPicker(null);setCustomDraft(null);}},[active]);
  useEffect(()=>()=>clearTimeout(copyTimer.current),[]);
  useEffect(()=>{
    if(intermission){intermissionSeries.current=match.id;return;}
    if(localSeries&&intermissionSeries.current===match.id&&match.phase!=="lobby"&&match.phase!=="result"){
      intermissionSeries.current=null;router.replace("/play/match");
    }else if(!localSeries)intermissionSeries.current=null;
  },[intermission,localSeries,match?.id,match?.phase,router]);
  if(intermission&&r.membership)return <LobbyIntermission match={match} playerId={playerId} membershipId={r.membership.id}/>;
  if(!room||!r.membership||!p||!own)return session.unavailable||session.error?<SystemState tone="error" title="Lobby unavailable" description={session.error||"Could not recover your lobby."} actions={<button className="bb-button bb-button--primary" onClick={()=>void session.refresh()}>Retry</button>}/>:<LoadingScreen label="Recovering lobby…" actions={<button className="bb-button bb-button--quiet" onClick={()=>void session.refresh()}>Refresh</button>}/>;
  const busy=session.busy||Boolean(pending)||session.unavailable;
  const membershipId=r.membership.id;
  const send=async(action:string,extra={})=>{
    if(inFlight.current)return null;
    inFlight.current=true;setPending(action);setLocalError("");
    try{return await session.command({action,membershipId,expectedVersion:p.version,...extra});}
    catch(cause){setLocalError(cause instanceof Error?cause.message:"Lobby command failed.");return null;}
    finally{inFlight.current=false;setPending(null);}
  };
  const configuration=p.configuration,count=p.requiredDeckCount;
  const opponent=room.mode==="training"?{name:AI_IDENTITY.name,connected:true,ready:Boolean(p.ai?.ready),deckCount:p.ai?.deck?1:0,decks:p.ai?.deck?[p.ai.deck]:[]}:p.seats.find(s=>!s.own);
  const canEdit=host&&!active&&room.mode!=="ranked";
  const updateSettings=(patch:Record<string,unknown>)=>void send("update-settings",{...configuration,...patch});
  const copy=async(invitation=false)=>{
    try{
      await navigator.clipboard.writeText(invitation?new URL("/play?join="+encodeURIComponent(room.code),window.location.origin).href:room.code);
      setCopyState(invitation?"Link copied":"Code copied");
      clearTimeout(copyTimer.current);copyTimer.current=setTimeout(()=>setCopyState(""),1800);
    }catch{setLocalError("Could not copy invitation.");}
  };
  const leave=async()=>{if(await confirmAction({title:"Leave lobby",consequence:active?(room.mode==="training"?"The active Training series will be abandoned.":"Leaving will forfeit the active series."):"Leave this lobby?",confirmLabel:"Leave Lobby",danger:active}))void send("leave");};
  const start=async()=>{
    // Reuse a start ID after an uncertain response, but not after a
    // confirmed launch or a different preparation version.
    if(!startId.current||startId.current.version!==p.version)startId.current={version:p.version,id:crypto.randomUUID()};
    if(await send("start-series",{commandId:startId.current.id}))startId.current=null;
  };
  const readyDisabled=!own.ready&&(!own.connected||Boolean(own.problem)||(room.mode==="training"&&!p.ai?.ready)||((configuration.format==="competitive"||configuration.meta==="competitive")&&!p.ruleset));
  return <section className={styles.lobby} data-mode={room.mode}>
    <header className={styles.heading}>
      <div className={styles.titleGroup}><h1>{modes[room.mode].toUpperCase()} LOBBY</h1>
        {room.mode!=="training"&&<div className={styles.invitation}>
          <button data-bb-control="button" type="button" className={styles.code} onClick={()=>void copy()} aria-label={`Copy room code ${room.code}`}><span>{room.code}</span><LucideIcon name="copy" size={17}/></button>
          <button data-bb-control="button" type="button" className={styles.iconButton} aria-label="Copy invitation link" title="Copy invitation link" onClick={()=>void copy(true)}><LucideIcon name="link" size={18}/></button>
          <span className={styles.copyStatus} role="status">{copyState}</span>
        </div>}
      </div>
      <button data-bb-control="button" type="button" className={styles.leave} disabled={busy} onClick={leave}>Leave lobby</button>
    </header>
    <div className={styles.settings}>
      <RuleField label="Structure" value={configuration.structure==="bo3"?"Best of Three":"Best of One"}/>
      <RuleField label="Format" value={canEdit?configuration.format:formatNames[configuration.format]} editable={canEdit} disabled={busy} onChange={format=>updateSettings({format})}>
        <option value="standard">Standard</option><option value="singleton">Singleton</option><option value="competitive">Competitive</option>
      </RuleField>
      <RuleField label="Meta" value={canEdit?configuration.meta:metaName(configuration.meta)} editable={canEdit} disabled={busy} onChange={meta=>{if(meta==="custom"){setLocalError("");setCustomDraft((configuration.enabledSets??availableSets).filter(code=>availableSets.includes(code)));}else updateSettings({meta});}}>
        {LOBBY_METAS.map(meta=><option key={meta.id} value={meta.id}>{meta.name}</option>)}
      </RuleField>
      {(configuration.meta==="custom"||configuration.meta==="competitive")&&<button type="button" className={styles.textButton} onClick={()=>{setLocalError("");if(configuration.meta==="custom"&&canEdit)setCustomDraft((configuration.enabledSets??[]).filter(code=>availableSets.includes(code)));else setInspectMeta(true);}}>{configuration.meta==="custom"&&canEdit?"Configure sets":"View legal sets"}</button>}
    </div>
    {customDraft&&canEdit&&<AdminModal title="Configure Custom Meta" onClose={()=>{setLocalError("");setCustomDraft(null);}} busy={busy} className={metaStyles.dialog} contentClassName={metaStyles.dialogContent}>
      <MetaSetSelector value={customDraft} availableSets={availableSets} onChange={setCustomDraft} disabled={busy} dialog error={localError}
        footer={<><button type="button" className="bb-button" disabled={busy} onClick={()=>{setLocalError("");setCustomDraft(null);}}>Cancel</button><button type="button" className="bb-button bb-button--primary" disabled={busy||!customDraft.some(code=>availableSets.includes(code))} onClick={async()=>{if(await send("update-settings",{...configuration,meta:"custom",enabledSets:customDraft.filter(code=>availableSets.includes(code))}))setCustomDraft(null);}}>Apply Custom Meta</button></>}/>
    </AdminModal>}
    {inspectMeta&&<AdminModal title={metaName(configuration.meta)+" Meta"} onClose={()=>setInspectMeta(false)} className={metaStyles.dialog} contentClassName={metaStyles.dialogContent}>
      <MetaSetSelector value={configuration.meta==="competitive"?p.ruleset?.enabledSets??[]:configuration.enabledSets??[]} availableSets={availableSets} readOnly dialog
        footer={<>{configuration.meta==="competitive"&&<span className={metaStyles.notice}>{p.ruleset?.restrictions.length??0} individual card restrictions apply.</span>}<button type="button" className="bb-button" onClick={()=>setInspectMeta(false)}>Close</button></>}/>
    </AdminModal>}
    <LobbyWorkspace training={room.mode==="training"} actions={<>
      {!active&&room.previousSeriesId&&<Link className={styles.resultLink} href={"/play/result?seriesId="+encodeURIComponent(room.previousSeriesId)}>Last result</Link>}
      {active?<button data-bb-control="button" className={styles.start} type="button" onClick={session.returnToGame}>Return to Game</button>:
        host?<button data-bb-control="button" className={styles.start} type="button" disabled={busy||!p.canStart} onClick={()=>void start()}>{pending==="start-series"?"Starting…":"Start Game"}</button>:<span className={styles.guestAction}>Waiting for host</span>}
    </>}>
        <div className={styles.seats}>
          <BrawlerSeat seat={own} own mode={room.mode} count={count} active={active} busy={busy} avatar={profile?.avatar}
            onEdit={index=>{setLocalError("");setPicker(index);}} onReady={()=>void send("set-ready",{ready:!own.ready})} readyDisabled={readyDisabled}/>
          <BrawlerSeat seat={opponent} mode={room.mode} count={count} active={active} busy={busy} ai={room.mode==="training"} onSync={()=>void send("sync-preparation")}/>
        </div>
        <div className={styles.feedback} role="status">{localError||session.error||""}</div>
    </LobbyWorkspace>
    {picker!==null&&!active&&<LobbyDeckPicker decks={decks??[]} catalogueRevision={catalogueRevision} committed={own.decks.filter((deck):deck is import("../../lib/data").DeckRecord=>"cardIds" in deck)} configuration={configuration} ruleset={p.ruleset} mode={room.mode}
      limit={count} slot={picker} busy={busy} error={localError} onCancel={()=>{setPicker(null);setLocalError("");}}
      onConfirm={async selected=>{if(await send("select-decks",{decks:selected}))setPicker(null);}}/>}
  </section>;
}

function LobbyIntermission({match,playerId,membershipId}:{match:MatchState;playerId:string;membershipId:string}){
  const confirmAction=useConfirmation();
  const session=useLobbySession();
  const {nextSeriesGame}=useAppFields(["nextSeriesGame"]);
  const current=useMatchSelector(s=>s.match);
  const attempted=useRef("");
  const [error,setError]=useState("");
  useEffect(()=>{primeMatchStore({route:"lobby"});},[]);
  useMatchTransport();
  const state=current?.id===match.id&&current.version>=match.version?current:match;
  useEffect(()=>{
    if(state.phase!=="result"||isCompletedSeriesResult(state)||!playerId||(state.resultAcknowledgedBy??[]).includes(playerId))return;
    const key=state.id+":"+state.gameNumber;
    if(attempted.current===key)return;
    attempted.current=key;
    const generation=matchRuntimeGeneration();
    void nextSeriesGame().then(next=>{if(generation!==matchRuntimeGeneration()||readMatchStore().match?.id!==state.id)return;if(!next){attempted.current="";setError("Could not acknowledge the completed game.");}}).catch(()=>{attempted.current="";setError("Could not acknowledge the completed game.");});
  },[state,playerId,nextSeriesGame]);
  if(state.phase==="lobby")return <SeriesPreparation inLobby membershipId={membershipId}/>;
  const leave=<button className="bb-button bb-button--quiet" disabled={session.busy} onClick={async()=>{if(await confirmAction({title:"Leave lobby",consequence:"Leaving will end your active series.",confirmLabel:"Leave Lobby"}))void session.command({action:"leave",membershipId}).catch(()=>{});}}>Leave Lobby</button>;
  return error?<SystemState tone="error" title="Intermission unavailable" description={error} actions={<><button className="bb-button bb-button--primary" onClick={()=>{setError("");attempted.current="";void nextSeriesGame();}}>Retry</button>{leave}</>}/>:<LoadingScreen label="Waiting for the next game…" actions={leave}/>;
}
