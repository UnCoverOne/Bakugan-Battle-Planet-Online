"use client";
import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent,type KeyboardEvent} from "react";
import {createPortal} from "react-dom";
import styles from "./ContextMenu.module.css";

export type ContextAction={label:string;run:()=>void;disabled?:boolean};
export function useContextMenu(){
 const [menu,setMenu]=useState<{title:string;x:number;y:number;trigger:HTMLElement;actions:ContextAction[]}|null>(null);
 const ref=useRef<HTMLDivElement>(null);
 const close=(restore=false)=>{setMenu(null);if(restore)menu?.trigger.focus();};
 useLayoutEffect(()=>{
  if(!menu||!ref.current)return;
  const node=ref.current;
  node.style.left=Math.max(8,Math.min(menu.x,window.innerWidth-node.offsetWidth-8))+"px";
  node.style.top=Math.max(8,Math.min(menu.y,window.innerHeight-node.offsetHeight-8))+"px";
  node.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
 },[menu]);
 useEffect(()=>{
  if(!menu)return;
  const dismiss=()=>setMenu(null);
  const outside=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))dismiss();};
  window.addEventListener("pointerdown",outside);
  window.addEventListener("resize",dismiss);
  window.addEventListener("scroll",dismiss,true);
  window.addEventListener("blur",dismiss);
  return()=>{window.removeEventListener("pointerdown",outside);window.removeEventListener("resize",dismiss);window.removeEventListener("scroll",dismiss,true);window.removeEventListener("blur",dismiss);};
 },[menu]);
 const bind=(title:string,actions:ContextAction[])=>({
  onContextMenu:(e:MouseEvent<HTMLElement>)=>{
   if(e.defaultPrevented||!window.matchMedia("(any-pointer: fine)").matches||window.getSelection()?.toString())return;
   if((e.target as Element).closest("input,textarea,select,[contenteditable=true]"))return;
   e.preventDefault();e.stopPropagation();
   setMenu({title,actions,x:e.clientX,y:e.clientY,trigger:e.currentTarget});
  },
  onKeyDown:(e:KeyboardEvent<HTMLElement>)=>{
   if(e.defaultPrevented||e.target!==e.currentTarget||!(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")))return;
   e.preventDefault();e.stopPropagation();
   const rect=e.currentTarget.getBoundingClientRect();
   setMenu({title,actions,x:rect.left,y:rect.bottom,trigger:e.currentTarget});
  }
 });
 const popup=menu?createPortal(<div ref={ref} className={styles.menu} role="menu" aria-label={menu.title}
 onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{
  if(e.key==="Escape"||e.key==="Tab"){e.preventDefault();close(true);return;}
  if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
  e.preventDefault();
  const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")??[]);
  if(!buttons.length)return;
  const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[e.key==="Home"?0:e.key==="End"?buttons.length-1:(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
 }}>
 <strong>{menu.title}</strong>
 {menu.actions.map((action,i)=><button data-bb-control="button" key={i} type="button" role="menuitem" disabled={action.disabled} onClick={()=>{close(true);action.run();}}>{action.label}</button>)}
 </div>,document.body):null;
 return {bind,popup};
}
