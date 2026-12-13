"use client";
import {useUtilityInset} from "./useGameplayViewport";
import {useEffect,useRef,useState,type ReactNode,type PointerEvent as ReactPointerEvent} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./MatchCommunicationLayer.module.css";
type Size={width:number;height:number};
export function GameplayUtilityWindow({closing,id,title,side,storageKey,defaultWidth,minWidth,children,onClose}:{closing:boolean;id:string;title:string;side:"left"|"right";storageKey:string;defaultWidth:number;minWidth:number;children:ReactNode;onClose:()=>void}){
  const panel=useUtilityInset(side);
  const [size,setSize]=useState<Size>({width:defaultWidth,height:400});
  const drag=useRef<{x:number;y:number;width:number;height:number;axis:"x"|"y"|"both"}|null>(null);
  useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem("bb-utility:"+storageKey)||"null");setSize(saved&&Number.isFinite(saved.width)&&Number.isFinite(saved.height)?{width:Math.max(minWidth,saved.width),height:Math.max(200,saved.height)}:{width:defaultWidth,height:400});}catch{setSize({width:defaultWidth,height:400});}},[storageKey,defaultWidth,minWidth]);
  const start=(event:ReactPointerEvent<HTMLDivElement>,axis:"x"|"y"|"both")=>{if(event.button!==0||!panel.current)return;event.preventDefault();const bounds=panel.current.getBoundingClientRect();drag.current={x:event.clientX,y:event.clientY,width:bounds.width,height:bounds.height,axis};event.currentTarget.setPointerCapture(event.pointerId);};
  const move=(event:ReactPointerEvent<HTMLDivElement>)=>{const d=drag.current;if(!d)return;const next={width:d.axis==="y"?d.width:Math.max(minWidth,Math.min(innerWidth*.45,d.width+(event.clientX-d.x)*(side==="left"?1:-1))),height:d.axis==="x"?d.height:Math.max(200,Math.min(innerHeight,d.height+d.y-event.clientY))};setSize(next);try{localStorage.setItem("bb-utility:"+storageKey,JSON.stringify(next));}catch{/* storage can be unavailable */}};
  return <section inert={closing} data-closing={closing} data-game-utility ref={panel} id={id} className={styles.utilityWindow} data-side={side} aria-label={title} style={{width:size.width,height:size.height}}>
    <header className={styles.windowHeader}><h2>{title}</h2><button type="button" className={styles.close} aria-label={"Close "+title} onClick={onClose}><LucideIcon name="x" size={16}/></button></header>
    <div className={styles.windowBody}>{children}</div>
    {(["x","y","both"] as const).map(axis=><div key={axis} aria-hidden="true" className={styles.resizeHandle} data-axis={axis} onPointerDown={event=>start(event,axis)} onPointerMove={move} onLostPointerCapture={()=>{drag.current=null;}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}/>)}
  </section>;
}
