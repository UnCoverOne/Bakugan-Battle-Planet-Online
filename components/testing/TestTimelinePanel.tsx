"use client";
import {TestingWindow} from "./TestingWindow";
import {useState} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {historyPath,historyChildren,type TestHistory} from "../../lib/testing/history";
import type {TestIntent} from "../../lib/testing/timeline";
import styles from "./TestExecution.module.css";
export function TestTimelinePanel({history,busy,onClose,onOperate}:{history:TestHistory;busy:boolean;onClose:()=>void;onOperate:(intent:TestIntent)=>void}){
 const [name,setName]=useState("");
 const path=new Set(historyPath(history).map(n=>n.id));
 const title=(id:number)=>history.checkpoints.find(c=>c.node===id)?.name;
 return <TestingWindow label="Test timeline" size="wide" modal={false} onClose={onClose} className={styles.panel}>
 <header><h2>Timeline</h2><button type="button" className={styles.icon} aria-label="Close timeline" onClick={onClose}><LucideIcon name="x"/></button></header>
 <div className={styles.timelineToolbar}><input data-bb-control="field" aria-label="Checkpoint name" maxLength={60} placeholder="Checkpoint name" value={name} onChange={e=>setName(e.target.value)}/><button className="bb-button" type="button" disabled={busy||!name.trim()} onClick={()=>{onOperate({type:"checkpoint",name});setName("");}}>Save</button></div>
 <div className={styles.body}>
 <div className={styles.timelineRow} data-active={history.cursor===0}><button type="button" disabled={busy} aria-current={history.cursor===0?"step":undefined} onClick={()=>onOperate({type:"seek",node:0})}>0 · Opening {title(0)&&" · "+title(0)}</button>{title(0)&&<button className={styles.icon} aria-label="Remove opening checkpoint" disabled={busy} type="button" onClick={()=>onOperate({type:"remove-checkpoint",node:0})}><LucideIcon name="x" size={16}/></button>}</div>
 {history.nodes.map(n=><div key={n.id} className={styles.timelineRow} data-active={n.id===history.cursor} data-path={path.has(n.id)}><button type="button" disabled={busy} aria-current={n.id===history.cursor?"step":undefined} aria-label={"Go to step "+n.id} onClick={()=>onOperate({type:"seek",node:n.id})}><strong>{n.id} · {n.intervention?.label??n.command.type.toLowerCase().replaceAll("_"," ")}</strong><small>{n.intervention?"Administrator":n.actor==="system"?"Clock":n.actor==="test-a"?"A":"B"} · Turn {n.turn} · {n.phase} · from {n.parent}{historyChildren(history,n.parent).length>1?" · Branch":""}{n.fault?" · Fault":""}</small>{title(n.id)&&<small>{title(n.id)}</small>}</button>{title(n.id)&&<button type="button" className={styles.icon} disabled={busy} aria-label={"Remove checkpoint "+title(n.id)} onClick={()=>onOperate({type:"remove-checkpoint",node:n.id})}><LucideIcon name="x" size={16}/></button>}</div>)}
 </div>
 <p className={styles.muted}>Play a new action from any earlier step to create a branch. Existing steps are retained.</p>
 </TestingWindow>;
}
