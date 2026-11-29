import type { Achievement, AchievementCategory, AchievementMetricKey, AchievementStatus, AchievementTrainingRule } from "./achievements";

export const ACHIEVEMENTS_PATH = "/profile/achievements";
export const CATALOGUE_CATEGORIES = ["All", "Arsenal", "Arena", "Brawler Network", "Compendium"] as const satisfies readonly ("All" | AchievementCategory)[];
export const COMPLETION_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "in-progress", label: "In Progress" },
  { value: "locked", label: "Not Started" },
] as const satisfies readonly {value:"all"|AchievementStatus;label:string}[];
export const ACHIEVEMENT_SORT_OPTIONS = [
  { value: "progress-desc", label: "Completion — highest first", shortLabel: "Completion ↓" },
  { value: "progress-asc", label: "Completion — lowest first", shortLabel: "Completion ↑" },
  { value: "recent", label: "Recently completed", shortLabel: "Recently completed" },
  { value: "az", label: "Name — A to Z", shortLabel: "Name A–Z" },
  { value: "za", label: "Name — Z to A", shortLabel: "Name Z–A" },
] as const;
export type CatalogueCategory = typeof CATALOGUE_CATEGORIES[number];
export type CatalogueStatus = typeof COMPLETION_OPTIONS[number]["value"];
export type CatalogueSort = typeof ACHIEVEMENT_SORT_OPTIONS[number]["value"];
export type AchievementCatalogueState = { category:CatalogueCategory; status:CatalogueStatus; sort:CatalogueSort; q:string };
export const DEFAULT_CATALOGUE_STATE:AchievementCatalogueState = {category:"All",status:"all",sort:"progress-desc",q:""};

export function parseAchievementCatalogue(params: URLSearchParams, legacyView?:string):AchievementCatalogueState {
  const category=CATALOGUE_CATEGORIES.find(value=>value===params.get("category"))??"All";
  const status=COMPLETION_OPTIONS.find(option=>option.value===(legacyView??params.get("status")))?.value??"all";
  const sort=ACHIEVEMENT_SORT_OPTIONS.find(option=>option.value===params.get("sort"))?.value??"progress-desc";
  return {category,status,sort,q:(params.get("q")??"").slice(0,200)};
}
export function achievementCatalogueHref(state:AchievementCatalogueState) {
  const params=new URLSearchParams();
  if(state.category!=="All")params.set("category",state.category);
  if(state.status!=="all")params.set("status",state.status);
  if(state.sort!=="progress-desc")params.set("sort",state.sort);
  if(state.q)params.set("q",state.q);
  return ACHIEVEMENTS_PATH+(params.size?"?"+params.toString():"");
}
export function legacyAchievementHref(view:string,params:URLSearchParams) {
  return achievementCatalogueHref(parseAchievementCatalogue(params,view));
}
export type CatalogueReward = {kind:"title"|"avatar"|"banner";id:string;label:string;src?:string};
export type CatalogueEntry = {achievement:Achievement; reward?:CatalogueReward; metric?:AchievementMetricKey};
export function achievementFraction(a:Achievement) {
  return a.unlocked?1:a.target>0?Math.max(0,Math.min(1,a.current/a.target)):0;
}
const timestamp=(value:string|null)=>{const parsed=Date.parse(value??"");return Number.isFinite(parsed)?parsed:-Infinity;};
export function achievementCatalogue(entries:readonly CatalogueEntry[],state:AchievementCatalogueState) {
  const tokens=state.q.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(({achievement:a,reward})=>{
    if(state.category!=="All"&&a.category!==state.category)return false;
    if(state.status!=="all"&&a.status!==state.status)return false;
    const searchable=[a.name,a.description,a.category,reward?.label,reward?.kind].filter(Boolean).join(" ").toLocaleLowerCase();
    return tokens.every(token=>searchable.includes(token));
  }).sort((left,right)=>{
    const a=left.achievement,b=right.achievement;
    const name=a.name.localeCompare(b.name)||a.id.localeCompare(b.id);
    if(state.sort==="az")return name;
    if(state.sort==="za")return -name;
    if(state.sort==="recent"){
      if(a.unlocked!==b.unlocked)return a.unlocked?-1:1;
      const ad=timestamp(a.completedAt),bd=timestamp(b.completedAt);
      if(a.unlocked&&ad!==bd)return ad>bd?-1:1;
      return name;
    }
    const difference=achievementFraction(a)-achievementFraction(b);
    return (state.sort==="progress-asc"?difference:-difference)||name;
  });
}
export function catalogueTotals(entries:readonly CatalogueEntry[]) {
  const total=entries.length,completed=entries.filter(entry=>entry.achievement.unlocked).length;
  return {total,completed,percentage:total?completed/total*100:0};
}
export function trainingLabel(rule:AchievementTrainingRule) {
  switch(rule){
    case "allowed":return "Training matches count";
    case "blocked":return "Training matches do not count";
    case "ranked":return "Ranked matches only";
    case "derived":return "Requires completion of prerequisite achievements";
    default:return "";
  }
}
export function achievementDestination(metric:AchievementMetricKey|undefined) {
  if(!metric)return null;
  switch(metric){
    case "standardDecks":case "singletonDecks":case "competitiveDecks":case "characterCards":case "coreTypes":
      return {href:"/decks",label:"Open Deck Library"};
    case "publishedDecks":return {href:"/decks",label:"Open Deck Library"};
    default:return {href:"/play",label:"Play"};
  }
}
/** Atomic replacement; do not silently discard another showcase selection. */
export function replaceAchievementShowcase(current:readonly string[],next:string,replace:string,eligible:ReadonlySet<string>,limit:number) {
  const ids=[...new Set(current)].filter(id=>eligible.has(id)).slice(0,limit);
  if(!eligible.has(next)||ids.includes(next)||!ids.includes(replace)||ids.length!==limit)return null;
  return ids.map(id=>id===replace?next:id);
}
