"use client";

import {useEffect,useId,useRef,useState} from "react";
import Link from "next/link";
import {LucideIcon} from "../design-system/LucideIcon";
import {OriginalImage} from "../media/OriginalImage";
import {ACHIEVEMENT_CATEGORY_DETAILS,type Achievement} from "../../lib/achievements";
import {PROFILE_SHOWCASE_LIMIT} from "../../lib/profile-customization";
import {achievementDestination,achievementFraction,trainingLabel,type CatalogueEntry} from "../../lib/achievement-catalogue";
import {AchievementCategoryIcon} from "./AchievementCategoryIcon";
import styles from "./AchievementsScreen.module.css";

export function AchievementProgress({achievement:a}:{achievement:Achievement}){
  const current=a.unlocked?a.target:Math.max(0,Math.min(a.target,a.current));
  return <span className={styles.progressRow} data-completed={a.unlocked}>
    <progress className={styles.progress} aria-label={a.name+" progress"} value={achievementFraction(a)} max={1}/>
    <span>{current} / {a.target}</span>
  </span>;
}
export function AchievementDetailsDialog({entry,achievements,showcaseIds,editable,onToggle,onReplace,onClose,onNavigate}:{
  entry:CatalogueEntry;achievements:Achievement[];showcaseIds:string[];editable:boolean;
  onToggle:(achievement:Achievement)=>void;onReplace:(achievementId:string,replaceId:string)=>boolean;onClose:()=>void;onNavigate?:()=>void;
}){
  const {achievement:a,reward,metric}=entry;
  const [replace,setReplace]=useState(false);
  const ref=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),origin=useRef<HTMLElement|null>(null);
  const titleId=useId();
  const showcased=showcaseIds.includes(a.id);
  const date=a.completedAt&&Number.isFinite(Date.parse(a.completedAt))?new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short",year:"numeric"}).format(new Date(a.completedAt)):null;
  const destination=achievementDestination(metric);
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    origin.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    // A containing profile modal already owns the scroll lock.
    const parent=dialog.parentElement?.closest("dialog[open]");
    const previous=document.body.style.overflow;
    if(!parent)document.body.style.overflow="hidden";
    dialog.showModal();
    return()=>{
      if(dialog.open)dialog.close();
      if(!parent)document.body.style.overflow=previous;
      requestAnimationFrame(()=>{
        const trigger=origin.current;
        if(!trigger?.isConnected)return;
        const open=Array.from(document.querySelectorAll("dialog[open]:modal"));
        if(!open.length||open.every(item=>item.contains(trigger)))trigger.focus();
      });
    };
  },[]);
  useEffect(()=>{heading.current?.focus();},[replace]);
  const status=a.unlocked?"Completed":a.status==="in-progress"?"In Progress":"Not Started";
  return <dialog data-bb-control="dialog" ref={ref} className={styles.dialog} data-achievement-details aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();event.stopPropagation();if(replace)setReplace(false);else onClose();}}
    onClick={event=>{
      if(event.target!==event.currentTarget||window.matchMedia("(max-width: 850px)").matches)return;
      const r=event.currentTarget.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();
    }}>
    <header className={styles.dialogHeader}>
      {replace&&<button data-bb-control="button" type="button" className={styles.iconButton} aria-label="Back" onClick={()=>setReplace(false)}><LucideIcon name="arrow-left" size={24}/></button>}
      <h2 id={titleId} ref={heading} tabIndex={-1}>{replace?"Replace Showcase":"Achievement"}</h2>
      <button data-bb-control="button" type="button" className={styles.iconButton} aria-label="Close achievement details" onClick={onClose}><LucideIcon name="x" size={24}/></button>
    </header>
    <div className={styles.dialogBody}>
      {replace?<div className={styles.detailSection}>
        <p>Choose an achievement to replace with {a.name}.</p>
        {showcaseIds.map(id=>{
          const item=achievements.find(achievement=>achievement.id===id);
          if(!item)return null;
          return <button data-bb-control="button" className={styles.replaceChoice} type="button" key={id} disabled={!editable} onClick={()=>{if(onReplace(a.id,id))setReplace(false);}}>
            <span style={{color:ACHIEVEMENT_CATEGORY_DETAILS[item.category].color}}><AchievementCategoryIcon category={item.category}/></span>
            <span><strong>{item.name}</strong><small>{item.description}</small></span><LucideIcon name="chevron-right" size={18}/>
          </button>;
        })}
        <button type="button" className="bb-button" onClick={()=>setReplace(false)}>Cancel</button>
      </div>:<>
        <div className={styles.detailIdentity}>
          <span style={{color:ACHIEVEMENT_CATEGORY_DETAILS[a.category].color}}><AchievementCategoryIcon category={a.category} width={48} height={48}/></span>
          <small>{a.category}</small><h3>{a.name}</h3>
          <span className={styles.detailStatus} data-completed={a.unlocked}>{a.unlocked&&<LucideIcon name="check" size={20}/>} {status}</span>
          <p>{a.description}</p>
        </div>
        <div className={styles.detailSection}>
          <strong>Progress</strong><AchievementProgress achievement={a}/>
          {trainingLabel(a.trainingRule)&&<p>{trainingLabel(a.trainingRule)}</p>}
          {a.unlocked&&date&&<p>Completed {date}</p>}
        </div>
        {reward&&<div className={styles.detailSection}>
          <strong>{a.unlocked?"Unlocked reward":"Reward"}</strong>
          <div className={styles.rewardPreview} data-kind={reward.kind}>
            {reward.src&&<OriginalImage src={reward.src} alt="" width={reward.kind==="banner"?1920:380} height={reward.kind==="banner"?480:380} loading="lazy"/>}
            <div className={styles.rewardCopy}><span>{reward.kind==="title"?"Profile title":reward.kind==="avatar"?"Profile picture":"Profile banner"}</span><strong>{reward.label}</strong></div>
            <LucideIcon name={a.unlocked?"check":"lock"} className={a.unlocked?styles.success:undefined}/>
          </div>
          {a.unlocked&&<p>Available in your Brawler Profile customisation.</p>}
        </div>}
        {a.unlocked?<div className={styles.detailSection}>
          <div className={styles.showcaseHeading}><strong>Profile showcase</strong><small>{showcaseIds.length} / {PROFILE_SHOWCASE_LIMIT} selected</small></div>
          <button type="button" className="bb-button" aria-pressed={showcased} disabled={!editable} onClick={()=>{
            if(!showcased&&showcaseIds.length>=PROFILE_SHOWCASE_LIMIT)setReplace(true);else onToggle(a);
          }}><LucideIcon name="star" size={20} fill={showcased?"currentColor":"none"}/>{showcased?"Remove from Showcase":"Showcase on Profile"}</button>
        </div>:destination&&<Link className="bb-button bb-button--primary" href={destination.href} onClick={()=>{onClose();onNavigate?.();}}>{destination.label}</Link>}
      </>}
    </div>
  </dialog>;
}
