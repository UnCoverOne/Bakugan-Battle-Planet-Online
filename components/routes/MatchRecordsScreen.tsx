"use client";

import { OrderedList } from "../design-system/OrderedList";
import { SkeletonRows } from "../design-system/Skeleton";

import {LoadingScreen} from "../application/LoadingScreen";

import Link from "next/link";
import dynamic from "next/dynamic";
import {useRouter,useSearchParams} from "next/navigation";
import {useEffect,useMemo,useRef} from "react";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {useAppFields} from "../application/AppProvider";
import {useMatchArchiveStatus} from "../application/AccountHistorySync";
import {MAX_MATCH_RECORDS,type MatchResultRecord} from "../../lib/persistence";
import {RECORD_MODES,availabilityLabel,canOpenRecording,displayMatchRecord,matchRecordsHref,parseRecordMode,recentMatchRecords,recordDate,recordFormat,recordMode,recordOutcome,recordTone,replayAvailability,visibleMatchRecords,type RecordMode,type ReplayAvailability} from "../../lib/match-records";
import {MatchRecordDialog} from "./MatchRecordDialog";
import {useRecordReplayAvailability} from "./useRecordReplayAvailability";
import styles from "./MatchRecordsScreen.module.css";

const ReplayTheatre=dynamic(()=>import("../replay/ReplayTheatre").then(module=>module.ReplayTheatre),{ssr:false,loading:()=> <LoadingScreen variant="viewport" label="Loading replay…"/>});
const modeIcons:Record<RecordMode,LucideIconName>={All:"list",Training:"bot",Casual:"swords",Ranked:"trophy"};
const replayIcons:Record<ReplayAvailability,LucideIconName>={checking:"history",available:"play",unavailable:"film",unknown:"circle-alert"};

export function MatchRecordsScreen({recordId="",playback=false}:{recordId?:string;playback?:boolean}){
  const router=useRouter(),params=useSearchParams();
  const mode=parseRecordMode(params.get("mode"));
  const {history,authUser,accountDataReady}=useAppFields(["history","authUser","accountDataReady"]);
  const archiveStatus=useMatchArchiveStatus(authUser?.id);
  const records=useMemo(()=>recentMatchRecords(history as MatchResultRecord[],MAX_MATCH_RECORDS).map(displayMatchRecord),[history]);
  const active=useMemo(()=>{
    const record=recordId?(history as MatchResultRecord[]).find(item=>item.id===recordId):undefined;
    return record?displayMatchRecord(record):undefined;
  },[history,recordId]);
  const candidates=useMemo(()=>active&&!records.some(record=>record.id===active.id)?[...records,active]:records,[active,records]);
  const {serverIds,localIds}=useRecordReplayAvailability(authUser?.id,candidates,!playback);
  const visible=visibleMatchRecords(records,mode);
  const returnHref=matchRecordsHref(mode);
  const heading=useRef<HTMLHeadingElement>(null);
  const opened=useRef<string|null>(null);
  useEffect(()=>{
    if(recordId)opened.current=recordId;
    else if(opened.current){
      const id=opened.current;opened.current=null;
      requestAnimationFrame(()=>{
        const trigger=[...document.querySelectorAll<HTMLAnchorElement>("[data-record-id]")].find(element=>element.dataset.recordId===id);
        (trigger??heading.current)?.focus();
      });
    }
  },[recordId]);
  const close=()=>router.replace(returnHref,{scroll:false});
  const watch=(id:string)=>router.push(matchRecordsHref(mode,id,true),{scroll:false});
  // Do not display a prior account's cached replay or stale selection.
  if(!authUser||!accountDataReady)return <LoadingScreen label="Loading match records…"/>;
  if(playback&&active)return <ReplayTheatre key={authUser.id+":"+active.id} record={active} onBack={close}/>;
  return <div className={styles.route}>
    <header className={styles.header}><h1 ref={heading} tabIndex={-1}>Match Records</h1><span className={styles.counter} role="status">{visible.length} {visible.length===1?"record":"records"}</span></header>
    <nav className={styles.modes} aria-label="Match modes">
      {RECORD_MODES.map(item=><Link key={item} href={matchRecordsHref(item)} scroll={false} aria-current={mode===item?"page":undefined}><LucideIcon name={modeIcons[item]} size={20}/><span>{item}</span></Link>)}
    </nav>
    {archiveStatus==="unavailable"&&<p role="status" className={styles.notice}>Account history is unavailable. Showing the last available records.</p>}
    {archiveStatus==="loading"&&<p role="status" className={styles.notice}>Synchronising match records…</p>}
    {visible.length?<OrderedList as="ul" className={styles.list} aria-label="Match records">
      {visible.map(record=>{
        const status=replayAvailability(record,serverIds,localIds);
        return <li key={record.id} className={styles.record} data-tone={recordTone(record.result)}>
          <Link className={styles.recordLink} href={matchRecordsHref(mode,record.id)} scroll={false} data-record-id={record.id} aria-label={"View match record: "+(record.opponent||"Unknown Brawler")+", "+recordOutcome(record.result)+", "+recordDate(record.at)}>
            <span className={styles.recordIdentity}><strong className={styles.outcome} data-tone={recordTone(record.result)}>{recordOutcome(record.result)}</strong><strong className={styles.opponent}>{record.opponent||"Unknown Brawler"}</strong><span className={styles.metadata}>{recordMode(record)} · {recordFormat(record)}</span></span>
            <span className={styles.score}>{record.score||"—"}</span>
            <time className={styles.recordDate} dateTime={record.at}>{recordDate(record.at)}</time>
            <LucideIcon className={styles.chevron} name="chevron-right" size={18}/>
          </Link>
          {canOpenRecording(status)?<Link href={matchRecordsHref(mode,record.id,true)} scroll={false} className={styles.replayShortcut} data-status={status} aria-label={availabilityLabel(status)+" against "+(record.opponent||"Unknown Brawler")} title={availabilityLabel(status)}><LucideIcon name={replayIcons[status]} size={20}/></Link>
            :<span className={styles.replayShortcut} data-status={status} title={availabilityLabel(status)} aria-label={availabilityLabel(status)}><LucideIcon name={replayIcons[status]} size={20}/></span>}
        </li>;
      })}
    </OrderedList>:archiveStatus==="loading"?<SkeletonRows height={64}/>:<div className={styles.empty}>
      <LucideIcon name="history" size={36}/>
      <strong>{records.length?"No records in this mode":archiveStatus==="unavailable"?"Match records unavailable":"No match records yet"}</strong>
      <p>{records.length?"Select another match mode.":archiveStatus==="unavailable"?"Reconnect to synchronise your account history.":"Complete a match to create a record."}</p>
      {records.length?<Link className="bb-button" href={matchRecordsHref()}>All Records</Link>:archiveStatus==="ready"?<Link className="bb-button bb-button--primary" href="/play">Play</Link>:null}
    </div>}
    {recordId&&!active&&archiveStatus!=="loading"&&<div className={styles.notice} role="alert"><strong>Match record unavailable</strong><p>{archiveStatus==="unavailable"?"The record could not be retrieved. Reconnect and try again.":"This record may have been removed or reset."}</p><Link className="bb-button" href={returnHref}>Return to Records</Link></div>}
    {active&&!playback&&<MatchRecordDialog key={active.id} record={active} availability={replayAvailability(active,serverIds,localIds)} onClose={close} onWatch={()=>watch(active.id)}/>}
  </div>;
}
