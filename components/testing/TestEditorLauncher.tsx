"use client";
import {useEffect} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import type {Seat} from "../../lib/testing/scenario";
import type {TestEditorTarget} from "./TestContextMenu";
import styles from "./TestEditorLauncher.module.css";
export function TestEditorLauncher({seat,onSelect,onMatrix,onClose}:{seat:Seat;onSelect:(target:TestEditorTarget)=>void;onMatrix:()=>void;onClose:()=>void}){
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[onClose]);
 return <div className={styles.overlay} onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}><section className={styles.dialog} role="dialog" aria-label="Edit Current State"><header><h2>Edit Current State</h2><button className="bb-button" aria-label="Close state editor" onClick={onClose}><LucideIcon name="x"/></button></header><div className={styles.grid}>
 <button onClick={()=>onSelect({seat,section:"Match"})}><LucideIcon name="sliders-horizontal"/>Match</button>
 <button onClick={()=>onSelect({seat,section:"Players"})}><LucideIcon name="users"/>Players</button>
 <button onClick={()=>onSelect({seat,section:"Cards"})}><LucideIcon name="layers"/>Cards</button>
 <button onClick={()=>onSelect({seat,section:"Bakugan"})}><LucideIcon name="swords"/>Bakugan</button>
 <button onClick={onMatrix}><LucideIcon name="hexagon"/>Hide Matrix</button>
 <button onClick={()=>onSelect({seat,section:"Effects"})}><LucideIcon name="zap"/>Effects</button>
 </div><button className={styles.advanced} onClick={()=>onSelect({seat,section:"Advanced"})}><LucideIcon name="file-text"/> Advanced state inspector <LucideIcon name="chevron-right"/></button></section></div>;
}
