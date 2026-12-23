"use client";
import {useEffect,useSyncExternalStore} from "react";

type Preferences={enabled:boolean;hints:boolean};
const defaults:Preferences={enabled:true,hints:true};
const storageKey="bb-gameplay-shortcuts";
let snapshot=defaults;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
function publish(next:Preferences){snapshot=next;listeners.forEach(listener=>listener());}
function load(){try{const saved=JSON.parse(localStorage.getItem(storageKey)||"null");if(saved)publish({enabled:saved.enabled!==false,hints:saved.hints!==false});}catch{/* storage unavailable */}}
// Match the persistent HUD's usable-surface density, including simulated viewports.
function shortcutUiSnapshot(){
  const hud=document.querySelector("[data-persistent-gameplay-hud]");
  return hud?.getAttribute("data-hud-density")!=="compact"&&!(!hud&&matchMedia("(max-width:760px), (max-height:500px)").matches);
}
function subscribeShortcutUi(listener:()=>void){
  const media=matchMedia("(max-width:760px), (max-height:500px)");
  const observer=new MutationObserver(listener);
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["data-hud-density"]});
  media.addEventListener("change",listener);
  return()=>{observer.disconnect();media.removeEventListener("change",listener);};
}
export function useShortcutUiVisible(){
  return useSyncExternalStore(subscribeShortcutUi,shortcutUiSnapshot,()=>false);
}
export function useShortcutPreferences(){
  const preferences=useSyncExternalStore(subscribe,()=>snapshot,()=>defaults);
  useEffect(()=>{load();},[]);
  return preferences;
}
export function setShortcutPreferences(next:Preferences){publish(next);try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{/* storage unavailable */}}
export const shortcutReference=[
  ["Space","Pass priority"],["Enter","Confirm selection"],["Esc","Cancel or open match menu"],
  ["D","Draw / flip damage or tie-break"],["E","Energize selected card"],["Q","Play selected card"],
  ["S","Skip optional action"],["Z","Undo"],["L","Event log"],["C","Open chat"],["?","Shortcut reference"],
] as const;
export function useGameplayShortcuts(active:boolean){
  const {enabled}=useShortcutPreferences();
  useEffect(()=>{
    if(!active||!enabled)return;
    const handle=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.repeat||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||(event.shiftKey&&event.key!=="?"))return;
      const target=event.target;
      if(target instanceof HTMLElement&&(target.isContentEditable||target.closest("input,textarea,select,[role=textbox],[contenteditable]:not([contenteditable=false])")))return;
      if(document.querySelector("dialog[open],[role=dialog][aria-modal=true]"))return;
      if((event.key===" "||event.key==="Enter")&&target instanceof HTMLElement&&target.closest("button,a[href],[role=button]"))return;
      const key=event.key.toLowerCase();
      if(key==="escape"&&document.querySelector("[data-game-utility][data-closing=false]"))return;
      const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-game-shortcut]")).filter(button=>button.dataset.gameShortcut===key&&!button.disabled&&!button.closest("[inert],[hidden]")&&button.getClientRects().length>0);
      if(key==="escape"&&buttons.length===0){const menu=document.querySelector<HTMLButtonElement>("button[data-game-menu-trigger]");if(menu&&!menu.disabled){event.preventDefault();menu.click();}return;}
      if(buttons.length!==1)return;
      event.preventDefault();
      if(key!=="c"||buttons[0].getAttribute("aria-expanded")!=="true")buttons[0].click();
      if(key==="c")requestAnimationFrame(()=>document.querySelector<HTMLElement>("#match-chat-panel textarea,#match-chat-panel input")?.focus());
    };
    window.addEventListener("keydown",handle);
    return()=>window.removeEventListener("keydown",handle);
  },[active,enabled]);
}
