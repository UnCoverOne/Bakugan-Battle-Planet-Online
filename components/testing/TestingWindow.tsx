"use client";
import {useEffect,useRef,useState,type ReactNode,type CSSProperties,type KeyboardEventHandler} from "react";
import {createPortal} from "react-dom";
import styles from "./TestingWindow.module.css";

export function TestingWindow({label,size="standard",className="",children,onClose,modal=true,hidden=false,panelRef,onKeyDown}:{
 label:string;size?:"compact"|"standard"|"wide"|"expanded";className?:string;children:ReactNode;onClose?:()=>void;
 modal?:boolean;hidden?:boolean;panelRef?:{current:HTMLElement|null};onKeyDown?:KeyboardEventHandler<HTMLElement>;
}){
 const [root,setRoot]=useState<HTMLElement|null>(null),[offset,setOffset]=useState({x:0,y:0});
 const panel=useRef<HTMLElement|null>(null),drag=useRef<{x:number;y:number;ox:number;oy:number}|null>(null);
 useEffect(()=>{setRoot(document.querySelector<HTMLElement>("[data-testing-workspace]")??document.body);},[]);
 useEffect(()=>{if(!root||hidden||!modal)return;const previous=document.activeElement;const frame=panel.current;const focus=frame?.querySelector<HTMLElement>("[autofocus],header button:not(:disabled),input:not(:disabled)");(focus??frame)?.focus();return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};},[root,hidden,modal]);
 if(!root)return null;
 return createPortal(<div className={styles.overlay} data-modal={modal} hidden={hidden} onPointerDown={e=>{if(e.target===e.currentTarget&&modal)onClose?.();}}>
  <section ref={node=>{panel.current=node;if(panelRef)panelRef.current=node;}} className={styles.window+" "+className} data-testing-window={size} style={{"--test-window-x":offset.x+"px","--test-window-y":offset.y+"px"} as CSSProperties} role="dialog" aria-modal={modal||undefined} aria-label={label} tabIndex={-1}
   onKeyDown={e=>{onKeyDown?.(e);if(e.defaultPrevented)return;if(e.key==="Escape"&&onClose){e.preventDefault();e.stopPropagation();onClose();}if(e.key==="Tab"&&modal){const nodes=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']")).filter(n=>n.getClientRects().length);if(nodes.length){const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}}
   onPointerDown={e=>{const target=e.target instanceof Element?e.target:null;if(e.pointerType!=="mouse"||e.button!==0||!target?.closest("header")||target.closest("button,input,select,a")||window.innerWidth<=760)return;drag.current={x:e.clientX,y:e.clientY,ox:offset.x,oy:offset.y};e.currentTarget.setPointerCapture(e.pointerId);}}
   onPointerMove={e=>{const d=drag.current;if(!d)return;const bounds=e.currentTarget.getBoundingClientRect();const area=e.currentTarget.parentElement!.getBoundingClientRect();const nx=d.ox+e.clientX-d.x,ny=d.oy+e.clientY-d.y;setOffset({x:Math.min(area.right-bounds.right+offset.x,Math.max(area.left-bounds.left+offset.x,nx)),y:Math.min(area.bottom-bounds.bottom+offset.y,Math.max(area.top-bounds.top+offset.y,ny))});}}
   onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>{children}</section>
 </div>,root);
}
