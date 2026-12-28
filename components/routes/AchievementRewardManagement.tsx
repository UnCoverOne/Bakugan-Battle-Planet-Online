"use client";

import Link from "next/link";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {useSearchParams} from "next/navigation";
import {useAppFields} from "../application/AppProvider";
import {useConfirmation} from "../application/ConfirmationProvider";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {OrderedList} from "../design-system/OrderedList";
import {SkeletonRows} from "../design-system/Skeleton";
import {OriginalImage} from "../media/OriginalImage";
import {AdminModal} from "./AdminModal";
import {AchievementCategoryIcon} from "./AchievementCategoryIcon";
import {AchievementProgress} from "./AchievementDetailsDialog";
import {ACHIEVEMENT_CATEGORIES,ACHIEVEMENT_CATEGORY_DETAILS,ACHIEVEMENT_METRICS,achievementTrainingConfigurable,achievementTrainingRule,type AchievementDefinition,type AchievementMetricKey} from "../../lib/achievements";
import {achievementCatalogueHref,parseAchievementCatalogue,CATALOGUE_CATEGORIES,trainingLabel,type CatalogueCategory} from "../../lib/achievement-catalogue";
import {ALWAYS_AVAILABLE_PROFILE_REWARDS,PROFILE_REWARD_UNAVAILABLE,rewardAssignmentIsAchievement,type AchievementRewardAssignments} from "../../lib/achievement-rewards";
import {PROFILE_AVATARS,PROFILE_COVER_CATALOGUE,PROFILE_TITLE_CATALOGUE} from "../../lib/profile-customization";
import {jsonObject,jsonErrorMessage} from "../../lib/json-response";
import styles from "./AchievementRewardManagement.module.css";

type Group=keyof AchievementRewardAssignments;
type Reward={group:Group;id:string;label:string;src?:string};
type Configuration={achievements:AchievementDefinition[];assignments:AchievementRewardAssignments;revision?:string};
const GROUPS=[{key:"titles",label:"Titles",icon:"trophy",items:PROFILE_TITLE_CATALOGUE},{key:"covers",label:"Banners",icon:"image",items:PROFILE_COVER_CATALOGUE},{key:"avatars",label:"Avatars",icon:"user-round",items:PROFILE_AVATARS}] as const;
const REWARDS:Reward[]=GROUPS.flatMap(g=>g.items.map(r=>({group:g.key,id:r.id,label:r.label,src:"src" in r?r.src:undefined})));
const METRICS:Record<AchievementMetricKey,string>={
  standardDecks:"Distinct legal Standard decks",singletonDecks:"Distinct legal Singleton decks",competitiveDecks:"Distinct legal Competitive decks",publishedDecks:"Published distinct legal Standard decks",characterCards:"Different Character Cards in legal Standard decks",coreTypes:"Different BakuCore types in legal Standard decks",matches:"Completed games",wins:"Game victories",bo1Wins:"Best-of-one victories",bo3Wins:"Best-of-three victories",rankedWins:"Ranked victories",onlineGames:"Completed online games",onlineOpponents:"Different online opponents",discoveredMainCards:"Main Deck cards discovered in qualifying completed games",winningFactions:"Factions represented in winning Standard decks",monoPyrusWins:"Legal mono-Pyrus Standard victories",monoAquosWins:"Legal mono-Aquos Standard victories",monoVentusWins:"Legal mono-Ventus Standard victories",monoHaosWins:"Legal mono-Haos Standard victories",monoDarkusWins:"Legal mono-Darkus Standard victories",elementalMastery:"Complete the six prerequisite achievements",
};
const PREREQUISITES=["all-factions","games-five","games-ten","games-twenty-five","games-fifty","games-one-hundred"];
const FILTERS=[{value:"all",label:"All achievements"},{value:"assigned",label:"Has reward"},{value:"unassigned",label:"No reward"}];
const SORTS=[{value:"catalogue",label:"Catalogue order"},{value:"az",label:"Name A–Z"},{value:"za",label:"Name Z–A"},{value:"metric",label:"Progress metric"}];
const AVAILABILITY=[{value:"all",label:"All rewards"},{value:"assigned",label:"Achievement rewards"},{value:"available",label:"Available by default"},{value:"unavailable",label:"Unavailable"},{value:"mandatory",label:"Mandatory defaults"}];
function rewardFor(c:Configuration,id:string){return REWARDS.find(r=>c.assignments[r.group][r.id]===id);}
function mandatory(r:Reward){return (ALWAYS_AVAILABLE_PROFILE_REWARDS[r.group] as ReadonlySet<string>).has(r.id);}
function groupIcon(g:Group):LucideIconName{return GROUPS.find(x=>x.key===g)!.icon;}
function availability(c:Configuration,r:Reward){const a=c.assignments[r.group][r.id];return mandatory(r)?"mandatory":rewardAssignmentIsAchievement(a)?"assigned":a===PROFILE_REWARD_UNAVAILABLE?"unavailable":"available";}
const availabilityIcon:Record<string,LucideIconName>={mandatory:"lock",assigned:"link",available:"eye",unavailable:"eye-off"};
function rewardKey(r:Reward){return r.group+":"+r.id;}
function assignmentFor(c:Configuration,r:Reward){return c.achievements.find(a=>a.id===c.assignments[r.group][r.id]);}
function clone(c:Configuration){return {titles:{...c.assignments.titles},covers:{...c.assignments.covers},avatars:{...c.assignments.avatars}};}
function assign(c:Configuration,id:string,reward?:Reward){
  const next=clone(c);
  for(const r of REWARDS)if(next[r.group][r.id]===id)next[r.group][r.id]=null;
  if(reward)next[reward.group][reward.id]=id;
  return next;
}
function matches(query:string,...values:(string|undefined)[]){const haystack=values.join(" ").toLocaleLowerCase();return query.trim().toLocaleLowerCase().split(/\s+/).every(token=>haystack.includes(token));}
class ConfigurationConflict extends Error {}
async function requestConfiguration(init?:RequestInit):Promise<Configuration>{
  const response=await fetch("/api/admin/achievement-rewards",{cache:"no-store",...init});
  const body=jsonObject(await response.json());
  if(response.status===409)throw new ConfigurationConflict(jsonErrorMessage(body.error,"Configuration changed. Reload before saving."));
  if(!response.ok)throw Error(jsonErrorMessage(body.error,"Achievement configuration is unavailable."));
  if(!Array.isArray(body.achievements)||!body.assignments||typeof body.assignments!=="object")throw Error("Invalid achievement configuration.");
  const a=body.assignments as AchievementRewardAssignments;
  if(!a.titles||!a.covers||!a.avatars)throw Error("Incomplete reward configuration.");
  return {achievements:body.achievements as AchievementDefinition[],assignments:a,revision:typeof body.revision==="string"?body.revision:undefined};
}
function IconButton({icon,label,onClick,disabled=false}:{icon:LucideIconName;label:string;onClick:()=>void;disabled?:boolean}){
  return <button data-bb-control="button" type="button" className={styles.iconButton} aria-label={label} title={label} onClick={onClick} disabled={disabled}><LucideIcon name={icon} size={20}/></button>;
}
function IconMenu({icon,label,options,value,onChange}:{icon:LucideIconName;label:string;options:{value:string;label:string}[];value:string;onChange:(value:string)=>void}){
  const [open,setOpen]=useState(false);
  const scope=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
  const id=useId();
  const close=()=>{setOpen(false);trigger.current?.focus();};
  useEffect(()=>{
    if(!open)return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!scope.current?.contains(e.target))setOpen(false);};
    document.addEventListener("pointerdown",outside);return()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  const name=label+": "+(options.find(o=>o.value===value)?.label??value);
  return <div ref={scope} className={styles.menuScope} onBlur={e=>{if(e.relatedTarget instanceof Node&&!scope.current?.contains(e.relatedTarget))setOpen(false);}}>
    <button data-bb-control="button" ref={trigger} type="button" className={styles.iconButton} data-active={value!==options[0].value} aria-label={name} title={name} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)} onKeyDown={e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();setOpen(true);}}}><LucideIcon name={icon} size={20}/></button>
    {open&&<div id={id} ref={menu} className={styles.menu} role="menu" aria-label={label} onKeyDown={e=>{
      const items=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button")??[]),i=items.indexOf(document.activeElement as HTMLButtonElement);
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();}
      else if(e.key==="Tab"){setOpen(false);}
      else{const next=e.key==="ArrowDown"?(i+1)%items.length:e.key==="ArrowUp"?(i-1+items.length)%items.length:e.key==="Home"?0:e.key==="End"?items.length-1:-1;if(next>=0){e.preventDefault();items[next]?.focus();}}
    }}>{options.map(o=><button type="button" key={o.value} role="menuitemradio" aria-checked={o.value===value} tabIndex={-1} onClick={()=>{onChange(o.value);close();}}>{o.label}{o.value===value&&<LucideIcon name="check" size={18}/>}</button>)}</div>}
  </div>;
}
function Search({value,onChange,label}:{value:string;onChange:(s:string)=>void;label:string}){
  return <div className={styles.search}><LucideIcon name="search" size={20}/><input data-bb-control="field" type="search" aria-label={label} placeholder="Search…" value={value} maxLength={200} onChange={e=>onChange(e.target.value)}/>{value&&<IconButton icon="x" label="Clear search" onClick={()=>onChange("")}/>}</div>;
}
function Glyph({category,size=28}:{category:AchievementDefinition["category"];size?:number}){
  return <span className={styles.glyph} style={{color:ACHIEVEMENT_CATEGORY_DETAILS[category].color}} title={category}><AchievementCategoryIcon category={category} width={size} height={size}/></span>;
}
function Eligibility({achievement}:{achievement:AchievementDefinition}){
  const rule=achievementTrainingRule(achievement);
  if(!rule)return null;
  const icon:LucideIconName=rule==="allowed"?"bot":rule==="blocked"?"bot-off":rule==="ranked"?"flag":"waypoints";
  return <span className={styles.status} title={trainingLabel(rule)} role="img" aria-label={trainingLabel(rule)}><LucideIcon name={icon} size={16}/></span>;
}
function RewardArt({reward}:{reward:Reward}){
  return reward.src?<OriginalImage className={styles.art} data-kind={reward.group} src={reward.src} alt="" width={reward.group==="covers"?1920:128} height={reward.group==="covers"?480:128} loading="lazy"/>:<LucideIcon name={groupIcon(reward.group)} size={20}/>;
}
function RewardTabs({group,onChange}:{group:Group;onChange:(g:Group)=>void}){
  return <nav className={styles.tabs} aria-label="Reward types">{GROUPS.map(g=><button data-bb-control="button" key={g.key} type="button" aria-label={g.label} title={g.label} aria-current={group===g.key?"page":undefined} onClick={()=>onChange(g.key)}><LucideIcon name={g.icon} size={24}/></button>)}</nav>;
}
function Empty({children}:{children:ReactNode}){return <div className={styles.empty}><LucideIcon name="search" size={28}/>{children}</div>;}

export function AchievementRewardManagement(){
  const {notify}=useAppFields(["notify"]);
  const confirm=useConfirmation();
  const params=useSearchParams();
  const back=achievementCatalogueHref(parseAchievementCatalogue(new URLSearchParams(params.toString())));
  const [config,setConfig]=useState<Configuration|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[attempt,setAttempt]=useState(0);
  const [view,setView]=useState<"achievements"|"rewards">("achievements");
  const [category,setCategory]=useState<CatalogueCategory>("All"),[query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[sort,setSort]=useState("catalogue");
  const [group,setGroup]=useState<Group>("titles"),[rewardQuery,setRewardQuery]=useState(""),[availabilityFilter,setAvailabilityFilter]=useState("all"),[rewardSort,setRewardSort]=useState("az");
  const [selected,setSelected]=useState<string|null>(null);
  const [conflict,setConflict]=useState(false);
  const busy=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{const controller=new AbortController();setLoading(true);setError("");setConfig(null);setConflict(false);
    requestConfiguration({signal:controller.signal}).then(c=>{if(!controller.signal.aborted)setConfig(c);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Unable to load achievements.");}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[attempt]);
  useEffect(()=>{heading.current?.focus();},[view]);
  async function persist(achievements:AchievementDefinition[],assignments:AchievementRewardAssignments,message:string){
    if(!config||busy.current||conflict)return false;
    busy.current=true;setSaving(true);setError("");
    try{
      const latest=await requestConfiguration();
      if(JSON.stringify(latest.achievements)!==JSON.stringify(config.achievements)||JSON.stringify(latest.assignments)!==JSON.stringify(config.assignments)){
        setConflict(true);throw Error("Configuration changed elsewhere. Close the editor and reload before making further changes.");
      }
      const next=await requestConfiguration({method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({achievements,assignments,revision:config.revision})});
      setConfig(next);notify(message);return true;
    }catch(e){if(e instanceof ConfigurationConflict)setConflict(true);const message=e instanceof Error?e.message:"Unable to save changes.";setError(message);return false;}
    finally{busy.current=false;setSaving(false);}
  }
  const visible=(config?.achievements??[]).filter(a=>{
    const reward=config&&rewardFor(config,a.id);
    return (category==="All"||a.category===category)&&(filter==="all"||(filter==="assigned"?Boolean(reward):!reward))&&matches(query,a.name,a.description,a.category,METRICS[a.metric],reward?.label);
  }).sort((a,b)=>sort==="az"?a.name.localeCompare(b.name):sort==="za"?b.name.localeCompare(a.name):sort==="metric"?METRICS[a.metric].localeCompare(METRICS[b.metric])||a.target-b.target||a.name.localeCompare(b.name):0);
  const rewards=config?REWARDS.filter(r=>r.group===group&&(availabilityFilter==="all"||availability(config,r)===availabilityFilter)&&matches(rewardQuery,r.label,assignmentFor(config,r)?.name)).sort((a,b)=>(rewardSort==="za"?-1:1)*a.label.localeCompare(b.label)):[];
  const achievement=config?.achievements.find(a=>a.id===selected);
  async function changeAvailability(r:Reward){
    if(!config||mandatory(r)||assignmentFor(config,r)||saving||conflict)return;
    const available=availability(config,r)==="unavailable";
    if(!await confirm({title:available?"Make reward available":"Make reward unavailable",objectName:r.label,consequence:available?"Players will be able to select this reward without completing an achievement.":"Players will no longer be able to select this reward and equipped selections may revert.",confirmLabel:available?"Make Available":"Make Unavailable",danger:!available}))return;
    const next=clone(config);next[r.group][r.id]=available?null:PROFILE_REWARD_UNAVAILABLE;
    await persist(config.achievements,next,"Reward availability updated.");
  }
  return <section className={styles.route} aria-busy={loading||saving}>
    <header className={styles.heading}>
      {view==="rewards"?<IconButton icon="arrow-left" label="Back to achievements management" onClick={()=>setView("achievements")} disabled={saving}/>:<Link className={styles.iconButton} aria-label="Back to achievements" title="Back to achievements" href={back}><LucideIcon name="arrow-left" size={20}/></Link>}
      <h1 ref={heading} tabIndex={-1}>{view==="achievements"?"Achievements Management":"Profile Rewards"}</h1>
      {view==="achievements"&&<IconButton icon="gift" label="Manage Profile Rewards" onClick={()=>setView("rewards")} disabled={!config||saving||conflict}/>}
    </header>
    {error&&!achievement&&<div className={styles.notice} role="alert"><LucideIcon name="circle-alert" size={20}/><span>{error}</span>{(!config||conflict)&&<button type="button" className="bb-button" onClick={()=>setAttempt(a=>a+1)} disabled={saving}><LucideIcon name="refresh-cw" size={18}/> Retry</button>}</div>}
    {loading?<SkeletonRows height={74}/>:config&&view==="achievements"?<>
      <nav className={styles.tabs} aria-label="Achievement categories">{CATALOGUE_CATEGORIES.map(c=><button data-bb-control="button" type="button" key={c} title={c} aria-label={c} aria-current={category===c?"page":undefined} onClick={()=>setCategory(c)}>{c==="All"?<LucideIcon name="layout-grid" size={24}/>:<Glyph category={c} size={24}/>}</button>)}</nav>
      <div className={styles.toolbar}><Search value={query} onChange={setQuery} label="Search achievements"/><IconMenu icon="list-filter" label="Reward filter" options={FILTERS} value={filter} onChange={setFilter}/><IconMenu icon={sort==="za"?"arrow-up-narrow-wide":"arrow-down-wide-narrow"} label="Sort achievements" options={SORTS} value={sort} onChange={setSort}/></div>
      <p className={styles.count} role="status">{visible.length} {visible.length===1?"achievement":"achievements"}</p>
      {visible.length?<OrderedList as="ul" className={styles.list} aria-label="Manage achievements">{visible.map(a=>{const reward=rewardFor(config,a.id);return <li key={a.id}><button data-bb-control="button" type="button" className={styles.row} aria-label={"Edit achievement: "+a.name} title={[a.category,a.description,trainingLabel(achievementTrainingRule(a)),reward?.label??"No reward"].filter(Boolean).join(". ")} disabled={saving||conflict} onClick={()=>{setError("");setSelected(a.id);}}>
        <Glyph category={a.category}/><span className={styles.copy}><strong>{a.name}</strong><span>{a.description}</span></span><Eligibility achievement={a}/><span className={styles.rewardSummary} title={reward?.label??"No reward"}>{reward?<><RewardArt reward={reward}/><span>{reward.label}</span></>:<LucideIcon name="minus" size={16}/>}</span><LucideIcon className={styles.chevron} name="chevron-right" size={18}/>
      </button></li>;})}</OrderedList>:<Empty>No matching achievements <button type="button" className="bb-button" onClick={()=>{setQuery("");setFilter("all");setCategory("All");}}>Clear Filters</button></Empty>}
    </>:config&&view==="rewards"?<>
      <RewardTabs group={group} onChange={setGroup}/>
      <div className={styles.toolbar}><Search value={rewardQuery} onChange={setRewardQuery} label="Search rewards"/><IconMenu icon="list-filter" label="Availability filter" options={AVAILABILITY} value={availabilityFilter} onChange={setAvailabilityFilter}/><IconMenu icon={rewardSort==="za"?"arrow-up-narrow-wide":"arrow-down-wide-narrow"} label="Sort rewards" options={SORTS.filter(o=>o.value==="az"||o.value==="za")} value={rewardSort} onChange={setRewardSort}/></div>
      <p className={styles.count} role="status">{rewards.length} {rewards.length===1?"reward":"rewards"}</p>
      {rewards.length?<OrderedList as="ul" className={group==="titles"?styles.list:styles.artGrid} aria-label="Profile rewards">{rewards.map(r=>{const state=availability(config,r),owner=assignmentFor(config,r),label=AVAILABILITY.find(o=>o.value===state)!.label;return <li key={rewardKey(r)}><button data-bb-control="button" type="button" className={styles.rewardRow} title={label} aria-label={r.label+": "+label+(owner?" — "+owner.name:"")} disabled={saving||conflict||mandatory(r)} onClick={()=>{setError("");if(owner)setSelected(owner.id);else void changeAvailability(r);}}>
        <RewardArt reward={r}/><span className={styles.copy}><strong>{r.label}</strong>{owner&&<span>{owner.name}</span>}</span><LucideIcon name={availabilityIcon[state]} size={20}/>{!mandatory(r)&&<LucideIcon className={styles.chevron} name="chevron-right" size={16}/>}
      </button></li>;})}</OrderedList>:<Empty>No matching rewards <button type="button" className="bb-button" onClick={()=>{setRewardQuery("");setAvailabilityFilter("all");}}>Clear Filters</button></Empty>}
    </>:null}
    {config&&achievement&&<AchievementEditor key={achievement.id} config={config} achievement={achievement} saving={saving} conflict={conflict} error={error} onClose={()=>{setSelected(null);if(!conflict)setError("");}} onSave={async(draft,reward)=>{if(await persist(config.achievements.map(a=>a.id===draft.id?draft:a),assign(config,draft.id,reward),"Achievement updated."))setSelected(null);}} onDelete={async()=>{if(await persist(config.achievements.filter(a=>a.id!==achievement.id),assign(config,achievement.id),"Achievement deleted."))setSelected(null);}}/>}
  </section>;
}
function AchievementEditor({config,achievement,saving,conflict,error,onClose,onSave,onDelete}:{config:Configuration;achievement:AchievementDefinition;saving:boolean;conflict:boolean;error:string;onClose:()=>void;onSave:(a:AchievementDefinition,r?:Reward)=>Promise<void>;onDelete:()=>Promise<void>}){
  const confirm=useConfirmation();
  const [draft,setDraft]=useState({...achievement}),[target,setTarget]=useState(String(achievement.target));
  const original=rewardFor(config,achievement.id);
  const [reward,setReward]=useState<Reward|undefined>(original),[picking,setPicking]=useState(false);
  const [group,setGroup]=useState<Group>(original?.group??"titles"),[query,setQuery]=useState("");
  const editorRef=useRef<HTMLDivElement>(null),wasPicking=useRef(false);
  useEffect(()=>{const root=editorRef.current;if(picking)root?.querySelector<HTMLInputElement>("input[type=search]")?.focus();else if(wasPicking.current)root?.querySelector<HTMLButtonElement>("[data-reward-picker]")?.focus();wasPicking.current=picking;},[picking]);
  const rule=achievementTrainingRule(draft);
  const dirty=JSON.stringify(draft)!==JSON.stringify(achievement)||target!==String(achievement.target)||(reward&&rewardKey(reward))!==(original&&rewardKey(original));
  const amount=Number(target);
  const invalid=!draft.name.trim()||!draft.description.trim()||!Number.isInteger(amount)||amount<1||amount>1000000||(draft.metric==="elementalMastery"&&(amount!==1||PREREQUISITES.includes(draft.id)));
  const rewardChanged=(reward&&rewardKey(reward))!==(original&&rewardKey(original));
  const close=async()=>{if(!dirty||await confirm({title:"Discard changes?",consequence:"Unsaved achievement and reward changes will be lost.",confirmLabel:"Discard Changes"}))onClose();};
  const save=async()=>{
    if(invalid||!dirty||saving||conflict)return;
    const changes:string[]=[];
    if(draft.metric!==achievement.metric||amount!==achievement.target||draft.category!==achievement.category||draft.trainingAllowed!==achievement.trainingAllowed)changes.push("Future completion eligibility may change. Existing recorded completions are retained.");
    if(rewardChanged&&original)changes.push(original.label+" will become available by default.");
    if(rewardChanged&&reward)changes.push(reward.label+" will require completion of this achievement; players who have not earned it may lose access.");
    if(changes.length&&!await confirm({title:"Update progression configuration",objectName:draft.name,consequence:changes.join(" "),confirmLabel:"Save Changes",danger:false}))return;
    const next={...draft,name:draft.name.trim(),description:draft.description.trim(),target:amount};
    if(!achievementTrainingConfigurable(next))delete next.trainingAllowed;
    await onSave(next,reward);
  };
  const remove=async()=>{
    const consequence=["Player progress for this achievement will no longer be shown.",original?original.label+" will become available by default.":"",PREREQUISITES.includes(achievement.id)?"Elemental Mastery depends on this achievement and may become impossible to complete.":""].filter(Boolean).join(" ");
    if(await confirm({title:"Delete achievement",objectName:achievement.name,consequence,confirmLabel:"Delete Achievement"}))await onDelete();
  };
  return <AdminModal title={picking?"Select Reward":achievement.name} wide busy={saving} onClose={()=>{if(picking)setPicking(false);else void close();}}>
    <div ref={editorRef} className={styles.editor}>
    {error&&<p className={styles.notice} role="alert">{error}</p>}
    {picking?<div className={styles.editor}><RewardTabs group={group} onChange={setGroup}/><Search value={query} onChange={setQuery} label="Search rewards"/>
      <button className="bb-button" type="button" onClick={()=>{setReward(undefined);setPicking(false);}}>No reward</button>
      <div className={group==="titles"?styles.list:styles.artGrid}>{REWARDS.filter(r=>r.group===group&&matches(query,r.label,assignmentFor(config,r)?.name)).map(r=>{const owner=assignmentFor(config,r),blocked=mandatory(r)||Boolean(owner&&owner.id!==achievement.id),isSelected=reward&&rewardKey(reward)===rewardKey(r);return <button data-bb-control="button" type="button" key={rewardKey(r)} className={styles.rewardRow} disabled={blocked||saving} aria-pressed={Boolean(isSelected)} onClick={()=>{setReward(r);setPicking(false);}}><RewardArt reward={r}/><span className={styles.copy}><strong>{r.label}</strong>{mandatory(r)?<span>Mandatory default</span>:owner&&owner.id!==achievement.id?<span>{owner.name}</span>:null}</span><LucideIcon name={isSelected?"check":availabilityIcon[availability(config,r)]} size={18}/></button>;})}</div>
    </div>:<form className={styles.editor} onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={saving||conflict}>
        <legend>General</legend>
        <label>Name<input className="bb-field" required maxLength={80} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label>Description<textarea className="bb-field" required maxLength={300} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
        <label>Category<select className="bb-field" value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value as AchievementDefinition["category"]})}>{ACHIEVEMENT_CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
      </fieldset>
      <fieldset disabled={saving||conflict}>
        <legend>Completion requirements</legend>
        <div className={styles.fieldPair}><label>Progress metric<select className="bb-field" value={draft.metric} onChange={e=>{const metric=e.target.value as AchievementMetricKey;setDraft({...draft,metric});if(metric==="elementalMastery")setTarget("1");}}>{ACHIEVEMENT_METRICS.map(m=><option key={m} value={m} disabled={m==="elementalMastery"&&PREREQUISITES.includes(draft.id)}>{METRICS[m]}</option>)}</select></label>
        <label>Target<input className="bb-field" type="number" min={1} max={1000000} step={1} required value={target} readOnly={draft.metric==="elementalMastery"} onChange={e=>setTarget(e.target.value)}/></label></div>
        {draft.metric==="elementalMastery"&&<ul className={styles.prerequisites}>{PREREQUISITES.map(id=><li key={id}>{config.achievements.find(a=>a.id===id)?.name??"Missing prerequisite: "+id}</li>)}</ul>}
        {achievementTrainingConfigurable(draft)?<label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={Boolean(draft.trainingAllowed)} onChange={e=>setDraft({...draft,trainingAllowed:e.target.checked})}/> Allow progress through Training</label>:rule&&<p className={styles.hint}>{trainingLabel(rule)}</p>}
      </fieldset>
      <fieldset disabled={saving||conflict}>
        <legend>Reward</legend>
        <button data-bb-control="button" type="button" className={styles.rewardRow} data-reward-picker="" onClick={()=>{setGroup(reward?.group??"titles");setQuery("");setPicking(true);}}>{reward?<RewardArt reward={reward}/>:<LucideIcon name="gift" size={20}/>}<span className={styles.copy}><strong>{reward?.label??"No reward"}</strong></span><LucideIcon name="chevron-right" size={18}/></button>
        {reward&&<button type="button" className="bb-button bb-button--quiet" onClick={()=>setReward(undefined)}><LucideIcon name="x" size={18}/> Remove reward</button>}
        {rewardChanged&&original&&<p className={styles.hint}>{original.label} will become available by default.</p>}
      </fieldset>
      <fieldset><legend>Player-facing preview</legend><div className={styles.preview}><Glyph category={draft.category} size={36}/><div className={styles.copy}><strong>{draft.name||"Unnamed achievement"}</strong><span>{draft.description}</span>{(rule==="blocked"||rule==="ranked")&&<span>{trainingLabel(rule)}</span>}<AchievementProgress achievement={{...draft,target:Number.isInteger(amount)&&amount>0?amount:1,current:0,unlocked:false,status:"locked",completedAt:null,trainingRule:rule}}/>{reward&&<span className={styles.rewardSummary}><LucideIcon name={groupIcon(reward.group)} size={16}/>{reward.label}</span>}</div></div></fieldset>
      <footer className={styles.actions}><IconButton icon="trash-2" label="Delete Achievement" onClick={()=>void remove()} disabled={saving||conflict}/><span/><button type="button" className="bb-button bb-button--quiet" disabled={saving} onClick={()=>void close()}>Cancel</button><button type="submit" className="bb-button bb-button--primary" disabled={saving||conflict||invalid||!dirty}>{saving?"Saving…":"Save Changes"}</button></footer>
    </form>}
    </div>
  </AdminModal>
}
