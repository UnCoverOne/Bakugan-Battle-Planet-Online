"use client";
import {useEffect,useRef} from "react";
import type {TestSeat} from "../../lib/testing/ai";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./TestingWorkspace.module.css";

const seats=[{id:"test-a",label:"Player 1"},{id:"test-b",label:"Player 2"}] as const;
export function TestAiControls({seats:enabled,paused,message,canRun,canConfigure,onChange,onPause,onResume,onStep}:{
 seats:readonly TestSeat[];paused:boolean;message:string;canRun:boolean;canConfigure:boolean;
 onChange:(seat:TestSeat,enabled:boolean)=>void;onPause:()=>void;onResume:()=>void;onStep:()=>void;
}){
 const engaged=enabled.length>0;
 const menu=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  const outside=(event:PointerEvent)=>{
   if(menu.current?.open&&event.target instanceof Node&&!menu.current.contains(event.target))menu.current.open=false;
  };
  const escape=(event:KeyboardEvent)=>{
   if(event.key!=="Escape"||!menu.current?.open)return;
   event.stopPropagation();menu.current.open=false;menu.current.querySelector("summary")?.focus();
  };
  document.addEventListener("pointerdown",outside);
  document.addEventListener("keydown",escape);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
 },[]);
 return <details ref={menu} className={styles.aiMenu} data-engaged={engaged||undefined} data-running={engaged&&!paused||undefined}>
  <summary className={styles.iconButton} aria-label="AI controllers" title={engaged?(paused?"AI controllers · Paused":"AI controllers · Engaged"):"AI controllers"}>
   <LucideIcon name="bot"/>
  </summary>
  <div className={styles.aiMenuPanel}>
   <strong>AI controllers</strong>
   {seats.map(seat=><label key={seat.id}>{seat.label}<select aria-label={seat.label+" controller"} value={enabled.includes(seat.id)?"ai":"manual"} disabled={!canConfigure} onChange={event=>onChange(seat.id,event.target.value==="ai")}><option value="manual">Manual</option><option value="ai">Cubbo Bot</option></select></label>)}
   <p role="status">{!engaged?"Both players are manual.":paused?"AI paused — manual override available.":message||"AI engaged."}</p>
   {engaged&&paused&&message&&message!=="Thinking…"&&<p>{message}</p>}
   <div className={styles.aiMenuActions}>
    <button className="bb-button" type="button" disabled={!engaged||(paused&&!canRun)} onClick={paused?onResume:onPause}>{paused?"Resume AI":"Pause AI"}</button>
    <button className="bb-button" type="button" disabled={!engaged||!paused||!canRun} onClick={onStep}>Step AI</button>
   </div>
  </div>
 </details>;
}
