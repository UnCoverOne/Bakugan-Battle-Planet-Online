"use client";

import { OrderedList } from "../design-system/OrderedList";
import { SkeletonRows } from "../design-system/Skeleton";

import {useEffect,useMemo,useState} from "react";
import {useAppFields} from "../application/AppProvider";
import {AdminModal} from "./AdminModal";
import {AchievementRewardManagement} from "./AchievementRewardManagement";
import {useSearchParams} from "next/navigation";
import {LucideIcon} from "../design-system/LucideIcon";
import {ACHIEVEMENT_CATEGORY_DETAILS,type Achievement,type AchievementDefinition} from "../../lib/achievements";
import type {AchievementRewardAssignments} from "../../lib/achievement-rewards";
import {CATALOGUE_CATEGORIES,DEFAULT_CATALOGUE_STATE,achievementCatalogue,achievementCatalogueHref,catalogueTotals,parseAchievementCatalogue,trainingLabel,type AchievementCatalogueState,type CatalogueEntry} from "../../lib/achievement-catalogue";
import {PROFILE_SHOWCASE_LIMIT} from "../../lib/profile-customization";
import {achievementRewardIndex} from "../../lib/achievement-catalogue-rewards";
import {AchievementCategoryIcon} from "./AchievementCategoryIcon";
import {AchievementToolbar} from "./AchievementToolbar";
import {AchievementDetailsDialog,AchievementProgress} from "./AchievementDetailsDialog";
import styles from "./AchievementsScreen.module.css";

type CatalogueProps = {
  achievements:Achievement[];definitions:AchievementDefinition[];assignments:AchievementRewardAssignments;
  configuration:"loading"|"ready"|"fallback";showcaseIds:string[];
  onToggleShowcase:(achievement:Achievement)=>void;onReplaceShowcase:(achievementId:string,replaceId:string)=>boolean;
};
export function AchievementsScreen(props:CatalogueProps){
  return <AchievementCatalogue {...props}/>;
}
export function AchievementCatalogue({achievements,definitions,assignments,configuration,showcaseIds,onToggleShowcase,onReplaceShowcase,embedded=false,onNavigate}:CatalogueProps & {embedded?:boolean;onNavigate?:()=>void}){

  const searchParams=useSearchParams();
  const urlQuery=searchParams.toString();
  const [state,setState]=useState(()=>embedded?{...DEFAULT_CATALOGUE_STATE}:parseAchievementCatalogue(new URLSearchParams(urlQuery)));
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const {authUser}=useAppFields(["authUser"]);
  const [manage,setManage]=useState(false);
  useEffect(()=>{if(!embedded)setState(parseAchievementCatalogue(new URLSearchParams(urlQuery)));},[urlQuery,embedded]);
  useEffect(()=>{
    if(embedded)return;
    const pop=()=>{setState(parseAchievementCatalogue(new URLSearchParams(window.location.search)));setSelectedId(null);};
    window.addEventListener("popstate",pop);return()=>window.removeEventListener("popstate",pop);
  },[embedded]);
  function update(patch:Partial<AchievementCatalogueState>){
    const next={...state,...patch};
    setState(next);
    if(!embedded)window.history.replaceState(null,"",achievementCatalogueHref(next));
  }
  const entries=useMemo<CatalogueEntry[]>(()=>{
    const activeIds=new Set(achievements.map(a=>a.id));
    const metrics=new Map(definitions.map(d=>[d.id,d.metric]));
    const rewards=configuration==="ready"?achievementRewardIndex(assignments,activeIds):new Map();
    return achievements.map(achievement=>({achievement,reward:rewards.get(achievement.id),metric:metrics.get(achievement.id)}));
  },[achievements,definitions,assignments,configuration]);
  const visible=useMemo(()=>achievementCatalogue(entries,state),[entries,state]);
  const totals=catalogueTotals(visible);
  const selected=entries.find(entry=>entry.achievement.id===selectedId);
  return <div className={styles.route} data-achievement-catalogue={embedded?"showcase":"page"}>
    <header className={styles.header}>
      <div className={styles.heading}>
        {embedded?<span>{showcaseIds.length} / {PROFILE_SHOWCASE_LIMIT} showcased</span>:<h1>Achievements</h1>}
        {!embedded&&authUser?.roles?.includes("administrator")&&<button className={styles.manageButton} type="button" aria-label="Manage Achievements" title="Manage Achievements" onClick={()=>setManage(true)}>
          <LucideIcon name="settings" size={20}/><span>Manage Achievements</span>
        </button>}
      </div>
      <div className={styles.completionSummary}>
        <progress className={styles.overallProgress} aria-label="Filtered achievement completion" max={100} value={totals.percentage}/>
        <span className={styles.counter} role="status" aria-label={totals.completed+" of "+totals.total+" matching achievements completed"}>{totals.completed} / {totals.total}</span>
      </div>
    </header>
    <nav className={styles.categories} aria-label="Achievement categories">
      {CATALOGUE_CATEGORIES.map(category=><button type="button" key={category} aria-current={state.category===category?"page":undefined} onClick={()=>update({category})}>{category}</button>)}
    </nav>
    <AchievementToolbar state={state} onChange={update}/>
    {configuration!=="ready"&&<p className={styles.configurationNotice} role="status">{configuration==="loading"?"Loading configured achievements…":"Achievement configuration is unavailable. Showing bundled progress; rewards and showcase editing are unavailable until configuration loads."}</p>}
    {configuration==="loading"?<SkeletonRows height={84}/>:visible.length?<OrderedList as="ul" className={styles.list} aria-label="Achievements">
      {visible.map(({achievement:a,reward})=><li key={a.id}>
        <button type="button" className={styles.entry} onClick={()=>setSelectedId(a.id)} aria-label={"View achievement: "+a.name}>
          <span className={styles.glyph} style={{color:ACHIEVEMENT_CATEGORY_DETAILS[a.category].color}}><AchievementCategoryIcon category={a.category} width={36} height={36}/></span>
          <span className={styles.entryBody}>
            <span className={styles.entryHeading}><strong>{a.name}</strong>{a.unlocked&&<span className={styles.success} title="Completed"><LucideIcon name="check" size={18}/><span className={styles.srOnly}>Completed</span></span>}{showcaseIds.includes(a.id)&&<span className={styles.showcased} title="Showcased on Profile"><LucideIcon name="star" size={16} fill="currentColor"/><span className={styles.srOnly}>Showcased on Profile</span></span>}</span>
            <span className={styles.requirement}>{a.description}</span>
            {(a.trainingRule==="blocked"||a.trainingRule==="ranked")&&<small className={styles.metadata}>{trainingLabel(a.trainingRule)}</small>}
            <AchievementProgress achievement={a}/>
            {reward&&<span className={styles.rewardLine}><LucideIcon name={reward.kind==="avatar"?"user-round":reward.kind==="banner"?"image":"trophy"} size={16}/><span>{reward.kind==="title"?"Title":reward.kind==="avatar"?"Avatar":"Banner"}: {reward.label}</span></span>}
          </span>
          <LucideIcon name="chevron-right" className={styles.entryChevron} size={20}/>
        </button>
      </li>)}
    </OrderedList>:<div className={styles.empty}>
      <LucideIcon name="search" size={36}/><strong>No matching achievements</strong>
      <p>{state.q||state.status!=="all"?"Change your search or completion filter.":"There are no achievements in this category."}</p>
      {(state.q||state.status!=="all")&&<button type="button" className="bb-button" onClick={()=>update({q:"",status:"all"})}>Clear Filters</button>}
    </div>}
    {!embedded&&manage&&authUser?.roles?.includes("administrator")&&<AdminModal title="Manage Achievements" wide onClose={()=>setManage(false)}><AchievementRewardManagement/></AdminModal>}
    {selected&&<AchievementDetailsDialog key={selected.achievement.id} entry={selected} achievements={achievements} showcaseIds={showcaseIds} editable={configuration==="ready"}
      onToggle={onToggleShowcase} onReplace={onReplaceShowcase} onClose={()=>setSelectedId(null)} onNavigate={onNavigate}/>}
  </div>;
}
