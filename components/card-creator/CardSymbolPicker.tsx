"use client";

import {useEffect,useId,useRef,useState} from "react";
import {fingerprintedAsset} from "../../lib/assets";
import {CREATOR_SYMBOLS} from "../../lib/card-creator/assets";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./CardCreator.module.css";
import {CreatorDialog} from "./CreatorDialog";

const groups = [
  {name:"Game symbols", symbols:CREATOR_SYMBOLS.filter(symbol=>!symbol.asset.includes("/factions/")&&!symbol.asset.includes("/bakucores/"))},
  {name:"Factions", symbols:CREATOR_SYMBOLS.filter(symbol=>symbol.asset.includes("/factions/"))},
  {name:"BakuCores", symbols:CREATOR_SYMBOLS.filter(symbol=>symbol.asset.includes("/bakucores/"))},
];

export function CardSymbolPicker({mobile,onOpen,onInsert}:{mobile:boolean;onOpen:()=>void;onInsert:(token:string)=>void}){
  const [open,setOpen]=useState(false),[placement,setPlacement]=useState<"above"|"below">("below"),[name,setName]=useState("");
  const root=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null),id=useId();
  function close(restoreFocus=false){
    setOpen(false);
    if(restoreFocus)trigger.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(!open||mobile)return;
    const frame=requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>("[data-symbol-tile]")?.focus({preventScroll:true}));
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key!=="Escape")return;event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus({preventScroll:true});};
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",escape);
    return()=>{cancelAnimationFrame(frame);document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
  },[open,mobile]);
  useEffect(() => { setOpen(false); }, [mobile]);
  function toggle(){
    if(open){close();return;}
    onOpen();
    if(mobile){setName("");setOpen(true);return;}
    const rect=trigger.current?.getBoundingClientRect();
    const below=rect?window.innerHeight-rect.bottom:window.innerHeight;
    setPlacement(rect&&below<Math.min(380,window.innerHeight*.55)&&rect.top>below?"above":"below");
    setName("");setOpen(true);
  }
  const tiles = <div className={styles.symbolGroups}>
      {groups.map(group=><div key={group.name} role="group" aria-label={group.name} className={styles.symbolGroup}>
        <span className={styles.symbolGroupLabel}>{group.name}</span>
        <div className={styles.symbolGrid}>{group.symbols.map(symbol=><button type="button" key={symbol.token} data-symbol-tile="" className={styles.symbolTile} aria-label={"Insert "+symbol.name+" symbol"} title={symbol.name} onFocus={()=>setName(symbol.name)} onMouseEnter={()=>setName(symbol.name)} onMouseDown={event=>event.preventDefault()} onClick={()=>{close();onInsert(symbol.token);}}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fingerprintedAsset(symbol.asset)} alt="" width={28} height={28}/>
        </button>)}</div>
      </div>)}
      <div className={styles.symbolName}>{name||"Select a symbol"}</div>
  </div>;
  return <div ref={root} className={styles.symbolPicker} onBlur={event=>{if(open&&!mobile&&event.relatedTarget instanceof Node&&!root.current?.contains(event.relatedTarget))close();}}>
    <button ref={trigger} className={"bb-button "+styles.symbolTrigger} type="button" aria-label="Insert symbol" aria-haspopup="dialog" aria-expanded={open} aria-controls={open&&!mobile?id:undefined} onMouseDown={event=>event.preventDefault()} onClick={toggle}>
      <LucideIcon name="plus" size={16}/> <span className={styles.symbolTriggerLabel}>Insert symbol</span> <LucideIcon className={styles.symbolChevron} name={open?"chevron-up":"chevron-down"} size={15}/>
    </button>
    {open && (mobile ? <CreatorDialog title="Insert symbol" onClose={() => close(true)}>{tiles}</CreatorDialog> : <div ref={panel} id={id} role="dialog" aria-label="Insert symbol" data-placement={placement} className={styles.symbolPanel}>
      <div className={styles.symbolPanelHeader}><strong>Insert symbol</strong><button type="button" className="bb-button bb-button--quiet" aria-label="Close symbol picker" onClick={()=>close(true)}><LucideIcon name="x" size={18}/></button></div>
      {tiles}
    </div>)}
  </div>;
}
