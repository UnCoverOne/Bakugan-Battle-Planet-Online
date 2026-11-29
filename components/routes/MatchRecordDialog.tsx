"use client";

import {useEffect,useId,useRef} from "react";
import Link from "next/link";
import {LucideIcon} from "../design-system/LucideIcon";
import type {MatchResultRecord} from "../../lib/persistence";
import {availabilityLabel,canOpenRecording,recordDate,recordDuration,recordFormat,recordMode,recordOutcome,recordTone,type ReplayAvailability} from "../../lib/match-records";
import styles from "./MatchRecordsScreen.module.css";

export function MatchRecordDialog({record,availability,onClose,onWatch}:{record:MatchResultRecord;availability:ReplayAvailability;onClose:()=>void;onWatch:()=>void}){
  const ref=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),titleId=useId();
  useEffect(()=>{
    const dialog=ref.current;if(!dialog)return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.showModal();heading.current?.focus();
    return()=>{if(dialog.open)dialog.close();document.body.style.overflow=previous;requestAnimationFrame(()=>{if(origin?.isConnected&&!document.querySelector("dialog[open]:modal"))origin.focus();});};
  },[]);
  const duration=recordDuration(record);
  const fields=[["Mode",recordMode(record)],["Format",recordFormat(record)==="BO1"?"Best of One":recordFormat(record)==="BO3"?"Best of Three":"Unknown format"],["Completed",recordDate(record.at)],...(duration?[["Duration",duration]]:[]),...(record.reason?[["Result reason",record.reason]]:[])];
  return <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{
    if(event.target!==event.currentTarget||window.matchMedia("(max-width:850px)").matches)return;
    const rect=event.currentTarget.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)onClose();
  }}>
    <header className={styles.dialogHeader}><h2 id={titleId} ref={heading} tabIndex={-1}>Match Record</h2><button className={styles.iconButton} type="button" aria-label="Close match record" onClick={onClose}><LucideIcon name="x" size={24}/></button></header>
    <div className={styles.dialogBody}>
      <div className={styles.resultSummary}>
        <strong className={styles.outcome} data-tone={recordTone(record.result)}>{recordOutcome(record.result)}</strong>
        <span className={styles.detailScore}>{record.score||"—"}</span>
        <p>vs {record.opponent||"Unknown Brawler"}</p>
      </div>
      <dl className={styles.recordFields}>{fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <section className={styles.replaySection} aria-label="Replay availability">
        <p role="status">{availability==="available"?"Replay available":availability==="log"?"Recorded event log available":availability==="checking"?"Checking replay availability…":availability==="unknown"?"Replay availability could not be verified.": "The match result is retained, but its replay is no longer available."}</p>
        {canOpenRecording(availability)&&<button type="button" className="bb-button bb-button--primary" onClick={onWatch}><LucideIcon name={availability==="log"?"scroll-text":"play"}/>{availabilityLabel(availability)}</button>}
      </section>
      {record.opponentUserId&&record.mode!=="training"&&<Link className="bb-button" href={"/brawlers/"+encodeURIComponent(record.opponentUserId)}>View Opponent Profile</Link>}
    </div>
  </dialog>;
}
