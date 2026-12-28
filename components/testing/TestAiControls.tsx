"use client";
import {TestingWindow} from "./TestingWindow";
import type {TestSeat} from "../../lib/testing/ai";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./TestingWorkspace.module.css";

const seats=[{id:"test-a",label:"Player 1"},{id:"test-b",label:"Player 2"}] as const;
export function TestAiControls({seats:enabled,paused,message,canRun,canConfigure,onChange,onPause,onResume,onStep,onClose}:{
 seats:readonly TestSeat[];paused:boolean;message:string;canRun:boolean;canConfigure:boolean;
 onChange:(seat:TestSeat,enabled:boolean)=>void;onPause:()=>void;onResume:()=>void;onStep:()=>void;onClose:()=>void;
}){
 const engaged=enabled.length>0;
 return <TestingWindow label="AI controllers" size="compact" modal={false} onClose={onClose}>
  <header><h2>AI controllers</h2><button data-bb-control="button" aria-label="Close AI controllers" onClick={onClose}><LucideIcon name="x"/></button></header>
  <div className={styles.aiControlsBody}>
   {seats.map(seat=><label key={seat.id}>{seat.label}<select data-bb-control="field" aria-label={seat.label+" controller"} value={enabled.includes(seat.id)?"ai":"manual"} disabled={!canConfigure} onChange={event=>onChange(seat.id,event.target.value==="ai")}><option value="manual">Manual</option><option value="ai">Cubbo Bot</option></select></label>)}
   <p role="status">{!engaged?"Both players are manual.":paused?"AI paused — manual override available.":message||"AI engaged."}</p>
   {engaged&&paused&&message&&message!=="Thinking…"&&<p>{message}</p>}
   <div className={styles.aiMenuActions}>
    <button className="bb-button" type="button" disabled={!engaged||(paused&&!canRun)} onClick={paused?onResume:onPause}>{paused?"Resume AI":"Pause AI"}</button>
    <button className="bb-button" type="button" disabled={!engaged||!paused||!canRun} onClick={onStep}>Step AI</button>
   </div>
  </div>
 </TestingWindow>;
}
