"use client";
import {useEffect,useState} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./TestContextMenu.module.css";
export function TestNumericPopover({label,value,min=0,max=1000,step=1,commitOnStep=true,x,y,onApply,onClose}:{label:string;value:number;min?:number;max?:number;step?:number;commitOnStep?:boolean;x:number;y:number;onApply:(value:number)=>Promise<boolean>;onClose:()=>void}){
 const [input,setInput]=useState(String(value)),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const valid=input.trim()!==""&&Number.isSafeInteger(Number(input))&&Number(input)>=min&&Number(input)<=max;
 const apply=async(n:number,close:boolean)=>{if(busy)return;setBusy(true);setError("");try{if(await onApply(n)){setInput(String(n));if(close)onClose();}else setError("Change could not be applied.");}catch(e){setError(e instanceof Error?e.message:"Change could not be applied.");}finally{setBusy(false);}};
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!busy){e.preventDefault();onClose();}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[busy,onClose]);
 const change=(delta:number)=>{const next=Math.min(max,Math.max(min,(valid?Number(input):value)+delta));if(commitOnStep)void apply(next,false);else setInput(String(next));};
 return <div className={styles.overlay} onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><form className={styles.menu} role="dialog" aria-label={label} style={{left:Math.max(8,Math.min(x,window.innerWidth-275)),top:Math.max(8,Math.min(y,window.innerHeight-180))}} onSubmit={e=>{e.preventDefault();if(valid)void apply(Number(input),true);}}>
  <strong>{label}</strong><div data-bb-control="stepper" className={styles.numeric}><button data-bb-control="button" type="button" aria-label="Decrease" disabled={busy||Number(input)<=min} onClick={()=>change(-step)}><LucideIcon name="minus" size={16}/></button><input data-bb-control="field" autoFocus aria-label={label} type="number" min={min} max={max} step={1} value={input} onChange={e=>setInput(e.target.value)} onFocus={e=>e.target.select()}/><button data-bb-control="button" type="button" aria-label="Increase" disabled={busy||Number(input)>=max} onClick={()=>change(step)}><LucideIcon name="plus" size={16}/></button></div><button data-bb-control="button" type="submit" disabled={!valid||busy}>Done</button>{error&&<p role="alert">{error}</p>}
 </form></div>;
}
