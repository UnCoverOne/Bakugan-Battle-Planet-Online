"use client";
import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./PatchRichEditor.module.css";

export type EditorCommand={
  label:string;
  icon:ReactNode;
  action:(trigger:HTMLElement)=>void;
  active?:boolean;
  disabled?:boolean;
  expanded?:boolean;
  shortcut?:string;
  menuValue?:string;
};
export type EditorCommands=Record<string,EditorCommand>;
export type MenuAnchor={element?:HTMLElement;rect:DOMRect};
export const anchorFor=(element:HTMLElement):MenuAnchor=>({element,rect:element.getBoundingClientRect()});
export const anchorPoint=(x:number,y:number):MenuAnchor=>({rect:new DOMRect(x,y,0,0)});

export function ToolbarCommand({command,id,showLabel=false,className=""}:{command:EditorCommand;id?:string;showLabel?:boolean;className?:string}){
  return <button type="button" className={`${styles.command} ${showLabel?styles.menuCommand:""} ${className}`} data-editor-command={id}
    aria-label={command.label} title={command.shortcut?`${command.label} (${command.shortcut})`:command.label} aria-pressed={command.active}
    aria-expanded={command.expanded} aria-haspopup={command.expanded===undefined?undefined:"dialog"}
    disabled={command.disabled} onMouseDown={event=>event.preventDefault()} onClick={event=>command.action(event.currentTarget)}>
    {(!showLabel||command.menuValue===undefined)&&<span className={styles.commandIcon} aria-hidden="true">{command.icon}</span>}
    {showLabel&&<><span className={styles.commandLabel}>{command.label}</span>{command.menuValue!==undefined&&<span className={styles.menuValue}>{command.menuValue}</span>}{command.shortcut&&<kbd>{command.shortcut}</kbd>}{command.expanded!==undefined&&<LucideIcon name="chevron-right" size={14}/>}</>}
  </button>;
}
export function CommandItems({commands,ids,labels=false}:{commands:EditorCommands;ids:readonly string[];labels?:boolean}){
  return <>{ids.filter(id=>commands[id]).map(id=><ToolbarCommand key={id} id={id} command={commands[id]} showLabel={labels}/>)}</>;
}
export function CommandGroup({children,className=""}:{children:ReactNode;className?:string}){
  return <div className={`${styles.group} ${className}`}>{children}</div>;
}

/** All editing surfaces render the same command descriptors; narrow containers
 * promote common tools and move the rest into the anchored More menu. */
export function PatchEditorToolbar({commands,compact,table}:{commands:EditorCommands;compact:boolean;table:boolean}){
  const items=(ids:string[]) => <CommandItems commands={commands} ids={ids}/>;
  return <div className={styles.toolbar} role="toolbar" aria-label="Text formatting" data-compact={compact||undefined}>
    <div className={styles.primaryRow}>
      <CommandGroup>{items(["undo","redo"])}</CommandGroup>
      <CommandGroup className={styles.typeGroup}>
        {items(["style"])}
        <span className={styles.secondaryTypography}>{items(["family","size"])}</span>
      </CommandGroup>
      <CommandGroup className={styles.utilities}>{items(["find","expand"])}</CommandGroup>
    </div>
    <div className={styles.secondaryRow}>
      <CommandGroup>{items(["bold","italic","underline"])}<span className={styles.wideOnly}>{items(["strike"])}</span>{items(["color","highlight"])}</CommandGroup>
      <CommandGroup className={styles.paragraphGroup}><span className={styles.wideOnly}>{items(["alignment"])}</span>{items(["bullet","numbered"])}<span className={styles.wideOnly}>{items(["outdent","indent"])}</span></CommandGroup>
      <CommandGroup>{items(["link","insert"])}{table&&items(["table"])}{items(["more"])}</CommandGroup>
    </div>
  </div>;
}

type Position={left:number;top:number;width:number;maxHeight:number};
const viewport=()=>{
  const v=window.visualViewport;
  return {left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??window.innerWidth,height:v?.height??window.innerHeight};
};
/** Render beside the nearest open native dialog, not inside the editor's
 * clipping/containment context. Menu geometry follows the visual viewport. */
export function EditorPopover({owner,anchor,title,children,onClose,kind="menu",focus=true}:{owner:HTMLElement;anchor:MenuAnchor;title:string;children:ReactNode;onClose:()=>void;kind?:"menu"|"context"|"bubble";focus?:boolean}){
  const panel=useRef<HTMLDivElement>(null);
  const closeRef=useRef(onClose);
  const [position,setPosition]=useState<Position|null>(null);
  const host=owner.closest("dialog[open]")??document.body;
  useEffect(()=>{closeRef.current=onClose;},[onClose]);
  useLayoutEffect(()=>{
    const node=panel.current;if(!node)return;
    const measure=()=>{
      const v=viewport(),gutter=10;
      const rect=anchor.element?.isConnected?anchor.element.getBoundingClientRect():anchor.rect;
      const sheet=kind!=="bubble"&&(v.width<=600||window.matchMedia("(pointer: coarse)").matches);
      const width=sheet?Math.min(v.width-2*gutter,520):Math.min(v.width-2*gutter,kind==="bubble"?360:kind==="context"?260:320);
      const maxHeight=Math.max(100,Math.min(v.height-2*gutter,sheet?v.height*.65:460));
      const height=Math.min(node.scrollHeight||node.offsetHeight,maxHeight);
      const left=sheet?v.left+(v.width-width)/2:Math.min(Math.max(rect.left,v.left+gutter),v.left+v.width-width-gutter);
      const below=rect.bottom+6,above=rect.top-height-6;
      const top=sheet?v.top+v.height-height-gutter:kind==="bubble"&&above>=v.top+gutter?above:below+height<=v.top+v.height-gutter?below:Math.max(v.top+gutter,Math.min(above,v.top+v.height-height-gutter));
      const next={left,top,width,maxHeight};setPosition(old=>old&&old.left===left&&old.top===top&&old.width===width&&old.maxHeight===maxHeight?old:next);
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    window.addEventListener("resize",measure);document.addEventListener("scroll",measure,true);window.visualViewport?.addEventListener("resize",measure);window.visualViewport?.addEventListener("scroll",measure);
    return ()=>{observer.disconnect();window.removeEventListener("resize",measure);document.removeEventListener("scroll",measure,true);window.visualViewport?.removeEventListener("resize",measure);window.visualViewport?.removeEventListener("scroll",measure);};
  },[anchor,kind]);
  useEffect(()=>{
    if(!focus)return;
    const node=panel.current;
    const first=node?.querySelector<HTMLElement>("[data-menu-autofocus]")??node?.querySelector<HTMLElement>("button:not([aria-label=\"Close options\"]):not(:disabled),input:not(:disabled),select:not(:disabled)");
    first?.focus({preventScroll:true});
  },[focus]);
  useEffect(()=>{
    const outside=(event:PointerEvent)=>{if(!panel.current?.contains(event.target as Node)&&!anchor.element?.contains(event.target as Node))closeRef.current();};
    const keys=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closeRef.current();const target=anchor.element?.isConnected?anchor.element:owner.querySelector<HTMLElement>('[role="textbox"]');target?.focus({preventScroll:true});}
    };
    document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",keys,true);
    return ()=>{document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",keys,true);};
  },[anchor,owner]);
  const style:CSSProperties=position?{...position,visibility:"visible"}:{visibility:"hidden",left:0,top:0,width:kind==="bubble"?360:320};
  return createPortal(<div ref={panel} data-patch-editor-surface="" data-editor-popover={kind} data-patch-context={kind==="context"||undefined} className={`${styles.popover} ${kind==="bubble"?styles.bubble:kind==="context"?styles.context:""}`} style={style} role={kind==="bubble"?"toolbar":"dialog"} aria-label={title} onKeyDown={event=>{
      if(!(event.target instanceof HTMLButtonElement)||!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
      const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];const i=buttons.indexOf(event.target);if(i<0||!buttons.length)return;
      event.preventDefault();buttons[event.key==="Home"?0:event.key==="End"?buttons.length-1:(i+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
    }}>
    {kind!=="bubble"&&<div className={styles.popoverHeading}><strong>{title}</strong><button type="button" className={styles.dismiss} aria-label="Close options" onClick={()=>{onClose();const target=anchor.element?.isConnected?anchor.element:owner.querySelector<HTMLElement>('[role="textbox"]');target?.focus({preventScroll:true});}}><LucideIcon name="x" size={16}/></button></div>}
    {children}
  </div>,host);
}
