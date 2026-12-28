"use client";

import {useEffect,useId,useRef,useState,type KeyboardEvent} from "react";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {ACHIEVEMENT_SORT_OPTIONS,COMPLETION_OPTIONS,type AchievementCatalogueState,type CatalogueSort,type CatalogueStatus} from "../../lib/achievement-catalogue";
import styles from "./AchievementsScreen.module.css";

export function AchievementToolbar({state,onChange}:{state:AchievementCatalogueState;onChange:(patch:Partial<AchievementCatalogueState>)=>void}){
  const [open,setOpen]=useState<"status"|"sort"|null>(null);
  const scope=useRef<HTMLDivElement>(null),statusTrigger=useRef<HTMLButtonElement>(null),sortTrigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
  const menuId=useId();
  const statusLabel=COMPLETION_OPTIONS.find(item=>item.value===state.status)!.label;
  const sortLabel=ACHIEVEMENT_SORT_OPTIONS.find(item=>item.value===state.sort)!.shortLabel;
  const sortIcon:LucideIconName=state.sort==="progress-asc"||state.sort==="za"?"arrow-up-narrow-wide":"arrow-down-wide-narrow";
  const close=(restore=false)=>{
    if(restore)(open==="status"?statusTrigger:sortTrigger).current?.focus();
    setOpen(null);
  };
  useEffect(()=>{
    if(!open)return;
    const active=menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    active?.focus();
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!scope.current?.contains(event.target))setOpen(null);};
    document.addEventListener("pointerdown",outside);
    return()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  function onMenuKey(event:KeyboardEvent<HTMLDivElement>){
    const items=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')??[]);
    const index=items.indexOf(document.activeElement as HTMLButtonElement);
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close(true);return;}
    if(event.key==="Tab"){close(true);return;}
    const next=event.key==="ArrowDown"?(index+1)%items.length:event.key==="ArrowUp"?(index-1+items.length)%items.length:event.key==="Home"?0:event.key==="End"?items.length-1:-1;
    if(next>=0){event.preventDefault();items[next]?.focus();}
  }
  return <div className={styles.toolbar}>
    <div data-bb-control="search" className={styles.search}>
      <LucideIcon name="search" size={20}/>
      <input data-bb-control="field" type="search" aria-label="Search achievements" placeholder="Search achievements…" value={state.q} maxLength={200} onChange={event=>onChange({q:event.target.value})}/>
      {state.q&&<button data-bb-control="button" type="button" className={styles.searchClear} aria-label="Clear search" onClick={()=>onChange({q:""})}><LucideIcon name="x" size={18}/></button>}
    </div>
    <div className={styles.toolbarOptions} ref={scope} onBlur={event=>{if(event.relatedTarget instanceof Node&&!scope.current?.contains(event.relatedTarget))setOpen(null);}}>
      <button data-bb-control="button" type="button" ref={statusTrigger} className={styles.control} data-active={state.status!=="all"} aria-label={"Completion filter: "+statusLabel} title={"Completion filter: "+statusLabel}
        aria-haspopup="menu" aria-expanded={open==="status"} aria-controls={open==="status"?menuId:undefined} onClick={()=>setOpen(value=>value==="status"?null:"status")} onKeyDown={event=>{if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();setOpen("status");}}}>
        <LucideIcon name="list-filter" size={20}/><span>{statusLabel}</span><LucideIcon className={styles.controlChevron} name="chevron-down" size={16}/>
      </button>
      <button data-bb-control="button" type="button" ref={sortTrigger} className={styles.control} aria-label={"Sort achievements: "+sortLabel} title={"Sort achievements: "+sortLabel}
        aria-haspopup="menu" aria-expanded={open==="sort"} aria-controls={open==="sort"?menuId:undefined} onClick={()=>setOpen(value=>value==="sort"?null:"sort")} onKeyDown={event=>{if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();setOpen("sort");}}}>
        <LucideIcon name={sortIcon} size={20}/><span>{sortLabel}</span><LucideIcon className={styles.controlChevron} name="chevron-down" size={16}/>
      </button>
      {open&&<div className={styles.dropdown} data-kind={open} ref={menu} role="menu" id={menuId} aria-label={open==="status"?"Completion status":"Sort by"} onKeyDown={onMenuKey}>
        {(open==="status"?COMPLETION_OPTIONS:ACHIEVEMENT_SORT_OPTIONS).map(option=>{
          const selected=option.value===(open==="status"?state.status:state.sort);
          return <button key={option.value} type="button" role="menuitemradio" aria-checked={selected} tabIndex={-1} onClick={()=>{
            onChange(open==="status"?{status:option.value as CatalogueStatus}:{sort:option.value as CatalogueSort});close(true);
          }}><span>{option.label}</span>{selected&&<LucideIcon name="check" size={18}/>}</button>;
        })}
      </div>}
    </div>
  </div>;
}
