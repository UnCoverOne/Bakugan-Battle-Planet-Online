"use client";
import {useReflow} from "./animation/useReflow";
import {useEffect,useId,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode,type ComponentPropsWithoutRef} from "react";
import {createPortal} from "react-dom";
import {LucideIcon} from "../design-system/LucideIcon";
import {CardArt} from "../cards/CardArt";
import type {ChoiceCardPreview} from "../../lib/rules/choices";
import styles from "./CardZoneBrowser.module.css";
import dynamic from "next/dynamic";
import {CARD_BY_ID} from "../../lib/data";
import type {CardInspectorTab} from "../../lib/compendium";
const CardInspector=dynamic(()=>import("../cards/CardInspector").then(m=>m.CardInspector),{ssr:false});

export type ZoneBrowserCard=ChoiceCardPreview;
function ZoneCardTile({card,...props}:{card:ZoneBrowserCard}&ComponentPropsWithoutRef<"figure">){
 return <figure className={styles.card} data-card-id={card.id} data-card-type={card.type} data-card-catalog-id={card.catalogId} aria-label={card.displayName||card.name} {...props}><CardArt src={card.art} cardType={card.type} presentation="readable" alt={card.displayName||card.name} width="744" height="1039" loading="eager" decoding="async" draggable={false}/></figure>;
}
export function ZoneCardGallery({cards,selectedId,onSelect,onContextMenu,onMove,onDragChange,busy=false}:{cards:readonly ZoneBrowserCard[];selectedId?:string;onSelect:(id:string)=>void;onContextMenu:(id:string,event:{clientX:number;clientY:number;preventDefault:()=>void;stopPropagation:()=>void})=>void;onMove:(id:string,index:number)=>void;onDragChange?:(id:string|null)=>void;busy?:boolean}){
 const dragging=useRef(""),touch=useRef<{timer:number;x:number;y:number}|null>(null);
 const cancelTouch=()=>{if(touch.current){window.clearTimeout(touch.current.timer);touch.current=null;}};
 useEffect(()=>()=>{if(touch.current)window.clearTimeout(touch.current.timer);},[]);
 return <div className={styles.grid} data-ordered="true" style={{"--zone-columns":Math.max(1,Math.min(5,cards.length))} as CSSProperties}>{cards.map((card,index)=><div key={card.id} className={styles.item}><span className={styles.position}>{index+1}</span><ZoneCardTile card={card} data-browser-selected={selectedId===card.id} role="button" aria-pressed={selectedId===card.id} tabIndex={0} aria-label={card.displayName||card.name} draggable={!busy}
 onClick={()=>onSelect(card.id)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onSelect(card.id);}}} onContextMenu={event=>onContextMenu(card.id,event)}
 onPointerDown={event=>{if(event.pointerType!=="touch")return;cancelTouch();const {clientX:x,clientY:y}=event;touch.current={x,y,timer:window.setTimeout(()=>{touch.current=null;onContextMenu(card.id,{clientX:x,clientY:y,preventDefault:()=>{},stopPropagation:()=>{}});},500)};}} onPointerMove={event=>{if(touch.current&&Math.hypot(event.clientX-touch.current.x,event.clientY-touch.current.y)>10)cancelTouch();}} onPointerUp={cancelTouch} onPointerCancel={cancelTouch}
 onDragStart={event=>{if(busy){event.preventDefault();return;}dragging.current=card.id;onDragChange?.(card.id);event.dataTransfer.setData("text/plain",card.id);}} onDragEnd={()=>{dragging.current="";onDragChange?.(null);}} onDragOver={event=>{if(dragging.current&&!busy)event.preventDefault();}} onDrop={event=>{event.preventDefault();const id=dragging.current;dragging.current="";if(id&&id!==card.id&&!busy)onMove(id,index);onDragChange?.(null);}}/></div>)}</div>;
}
export type ZoneBrowserOrder={destination:"top"|"bottom";move:(id:string,targetId:string)=>void;reset:()=>void};
type Props={
  zone:"deck"|"discard";owner:"player"|"opponent";cards:readonly ZoneBrowserCard[];
  visibility?:"private"|"public";onClose?:()=>void;busy?:boolean;observer?:boolean;
  selection?:{selected:readonly string[];eligible:ReadonlySet<string>;minimum:number;maximum:number;instruction?:string};
  order?:ZoneBrowserOrder;showPositions?:boolean;owners?:readonly ("player"|"opponent")[];onSwitch?:(owner:"player"|"opponent")=>void;
  footer?:ReactNode;error?:string;targeting?:boolean;hudControlled?:boolean;playable?:ReadonlySet<string>;onPlay?:(id:string)=>void;onEdit?:()=>void;
};
export function CardZoneBrowser({zone,owner,cards,visibility,onClose,busy=false,observer=false,selection,order,showPositions,owners,onSwitch,footer,error,targeting=false,hudControlled=false,playable,onPlay,onEdit}:Props){
  const titleId=useId(),panel=useRef<HTMLElement>(null),dragging=useRef("");
  const [inspected,setInspected]=useState<string|null>(null),[inspectorTab,setInspectorTab]=useState<CardInspectorTab>("overview");
  const canInspect=!observer&&!busy&&!selection&&!order&&!targeting&&!hudControlled;
  const browseCards=canInspect?[...new Set(cards.map(card=>card.catalogId))].flatMap(id=>{const card=CARD_BY_ID.get(id);return card?[card]:[];}):[];
  const inspectedCard=browseCards.find(card=>card.catalogId===inspected);
  useEffect(()=>{if(inspected&&!inspectedCard)setInspected(null);},[inspected,inspectedCard]);
  const [root,setRoot]=useState<HTMLElement|null>(null);
  const grid=useReflow<HTMLDivElement>(cards.map(card=>card.id),Boolean(root&&order&&!observer));
  useEffect(()=>{setRoot(document.body);},[]);
  useLayoutEffect(()=>{
    if(!root||observer)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    panel.current?.focus();
    return()=>{if(previous?.isConnected)previous.focus();};
  },[root,observer]);
  useEffect(()=>{
    if(!root||observer)return;
    const key=(event:KeyboardEvent)=>{
      if(event.key==="Escape"&&!inspectedCard){event.preventDefault();event.stopPropagation();if(!busy)onClose?.();}
    };
    document.addEventListener("keydown",key,true);return()=>document.removeEventListener("keydown",key,true);
  },[root,observer,onClose,busy,inspectedCard]);
  if(!root)return null;
  const count=cards.length,columns=Math.max(1,Math.min(5,count));
  const move=(id:string,index:number,delta:number)=>{const target=cards[index+delta];if(!busy&&target)order?.move(id,target.id);};
  return <>{createPortal(<div className={styles.backdrop} data-observer={observer} data-hud-controlled={hudControlled} onPointerDown={event=>{if(event.target===event.currentTarget&&!busy)onClose?.();}}>
    <section ref={panel} tabIndex={-1} role="dialog" aria-modal={!observer&&!hudControlled} aria-labelledby={titleId} className={styles.panel}
      style={{"--zone-columns":columns} as CSSProperties} data-zone-kind={zone==="deck"?"deck-browser":"discard-browser"} data-zone-owner={owner}
      data-card-zone-browser="true" data-discard-targeting={zone==="discard"&&targeting} data-zone-targeting={targeting}
      onKeyDown={event=>{
        if(observer||hudControlled||event.key!=="Tab")return;
        const nodes=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),[tabindex="0"]')).filter(el=>el.tabIndex>=0&&el.getClientRects().length);
        if(!nodes.length){event.preventDefault();return;}
        const first=nodes[0],last=nodes[nodes.length-1];
        if(event.shiftKey&&(document.activeElement===first||document.activeElement===event.currentTarget)){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }}>
      <header className={styles.header}>
        <span className={styles.owner} title={owner==="player"?"Your cards":"Opponent's cards"} aria-label={owner==="player"?"Your cards":"Opponent's cards"}/>
        <h2 id={titleId}>{zone==="deck"?"Deck":"Discard Pile"}</h2><span className={styles.count}>{count}</span>
        {visibility&&<span title={visibility==="private"?"Private":"Public"} aria-label={visibility==="private"?"Private inspection":"Public reveal"}><LucideIcon name={visibility==="private"?"lock":"eye"} size={16}/></span>}
        {owners&&owners.length>1&&<div className={styles.owners}>{owners.map(side=><button type="button" key={side} aria-pressed={side===owner} disabled={busy} onClick={()=>onSwitch?.(side)}>{side==="player"?"You":"Opponent"}</button>)}</div>}
        <span className={styles.spacer}/>{onEdit&&!targeting&&!selection&&<button type="button" className={styles.iconButton} disabled={busy} aria-label="Edit zone" title="Edit zone" onClick={()=>{onClose?.();onEdit();}}><LucideIcon name="pencil" size={18}/></button>}
        {selection&&<span className={styles.counter} role="status" title={selection.instruction}><LucideIcon name="locate-fixed" size={16}/>{selection.selected.length}/{selection.minimum===selection.maximum?selection.maximum:selection.minimum+"–"+selection.maximum}</span>}
        {order&&<button type="button" className={styles.iconButton} disabled={busy} title="Reset order" aria-label="Reset order" onClick={order.reset}><LucideIcon name="refresh-cw" size={18}/></button>}
        {onClose&&<button type="button" className={styles.iconButton} disabled={busy} aria-label="Close" title="Close" onClick={onClose}><LucideIcon name="x" size={20}/></button>}
      </header>
      <div ref={grid} className={styles.grid} data-ordered={Boolean(order||showPositions)}>
        {!count&&<p className={styles.empty}>Empty</p>}
        {cards.map((card,index)=>{
          const selected=selection?.selected.includes(card.id)??false,eligible=!selection||selection.eligible.has(card.id);
          // The universal targeting renderer owns selection for both zones.
          return <div key={card.id} className={styles.item}>
            {(order||showPositions)&&<span className={styles.position}>{index+1}{index===0?(order?.destination==="bottom"?" · First":" · Top"):""}</span>}
            <ZoneCardTile card={card}
              data-browser-eligible={selection?String(eligible):undefined} data-browser-selected={selection?String(selected):undefined}
              tabIndex={0}
              onClick={canInspect&&CARD_BY_ID.has(card.catalogId)?()=>{setInspectorTab("overview");setInspected(card.catalogId);}:undefined}
              onKeyDown={canInspect&&CARD_BY_ID.has(card.catalogId)?event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setInspectorTab("overview");setInspected(card.catalogId);}}:undefined}
              role={canInspect&&CARD_BY_ID.has(card.catalogId)?"button":undefined}
              aria-label={card.displayName||card.name}
              draggable={Boolean(order&&!busy)} onDragStart={event=>{if(!order||busy){event.preventDefault();return;}dragging.current=card.id;event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",card.id);}}
              onDragEnd={()=>{dragging.current="";}} onDragOver={event=>{if(order&&!busy)event.preventDefault();}}
              onDrop={event=>{if(!order||busy)return;event.preventDefault();const id=dragging.current;dragging.current="";if(id)order.move(id,card.id);}}
              />
            {playable?.has(card.id)&&!targeting&&<ZoneBrowserButton disabled={busy} onClick={()=>onPlay?.(card.id)}>Play</ZoneBrowserButton>}
            {order&&<div className={styles.moves}><button type="button" disabled={busy||index===0} aria-label={"Move "+card.name+" earlier"} onClick={()=>move(card.id,index,-1)}><LucideIcon name="chevron-left" size={18}/></button><button type="button" disabled={busy||index===count-1} aria-label={"Move "+card.name+" later"} onClick={()=>move(card.id,index,1)}><LucideIcon name="chevron-right" size={18}/></button></div>}
          </div>;
        })}
      </div>
      {(footer||error)&&<footer className={styles.footer}>{error&&<p role="alert">{error}</p>}{footer}</footer>}
    </section>
  </div>,root)}{inspectedCard&&<CardInspector readOnly card={inspectedCard} allCards={browseCards} browseCards={browseCards} onBrowseCard={card=>setInspected(card.catalogId)} tab={inspectorTab} onTabChange={setInspectorTab} onClose={()=>setInspected(null)}/>}</>;
}
export function ZoneBrowserButton({children,onClick,disabled,secondary=false}:{children:ReactNode;onClick:()=>void;disabled?:boolean;secondary?:boolean}){
  return <button type="button" className={styles.action} data-secondary={secondary} disabled={disabled} onClick={onClick}>{children}</button>;
}
