import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { Achievement } from "../lib/achievements";
import { DEFAULT_CATALOGUE_STATE, achievementCatalogue, achievementCatalogueHref, achievementDestination, achievementFraction, catalogueTotals,  parseAchievementCatalogue, replaceAchievementShowcase, trainingLabel, type CatalogueEntry } from "../lib/achievement-catalogue";
import { achievementRewardIndex } from "../lib/achievement-catalogue-rewards";
import { PROFILE_REWARD_UNAVAILABLE } from "../lib/profile-reward-runtime";

const item=(id:string,name:string,current:number,target:number,category:Achievement["category"]="Arena",completedAt:string|null=null):CatalogueEntry=>({
  achievement:{id,name,current,target,category,description:"Requirement "+name,unlocked:current>=target,status:current>=target?"completed":current?"in-progress":"locked",completedAt,trainingRule:null},
});
const data=[item("b","Beta",4,5),item("a","Alpha",1,1,"Arsenal","2026-07-01"),item("c","Charlie",3,5),item("d","Delta",0,1,"Arsenal"),item("e","Echo",2,2,"Arena","2026-08-01"),item("f","Foxtrot",1,1,"Arena")];
data[1].reward={kind:"title",id:"battle-ready",label:"Battle Ready"};
const ids=(entries:CatalogueEntry[])=>entries.map(entry=>entry.achievement.id);

test("category, completion and search combine and the header counts exactly the result set",()=>{
  assert.deepEqual(ids(achievementCatalogue(data,DEFAULT_CATALOGUE_STATE)),["a","e","f","b","c","d"]);
  const arsenal=achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,category:"Arsenal"});
  assert.deepEqual(catalogueTotals(arsenal),{total:2,completed:1,percentage:50});
  const completed=achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,category:"Arsenal",status:"completed"});
  assert.deepEqual(catalogueTotals(completed),{total:1,completed:1,percentage:100});
  assert.deepEqual(ids(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,q:"battle ready"})),["a"]);
  assert.deepEqual(ids(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,category:"Arena",q:"requirement beta",status:"in-progress"})),["b"]);
  assert.deepEqual(catalogueTotals(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,q:"not found"})),{total:0,completed:0,percentage:0});
  assert.equal(achievementFraction({...data[0].achievement,current:99}),1);
});
test("sorting is deterministic and does not mutate the source",()=>{
  assert.deepEqual(ids(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,sort:"progress-asc"})),["d","c","b","a","e","f"]);
  assert.deepEqual(ids(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,sort:"recent"})),["e","a","f","b","c","d"]);
  assert.deepEqual(ids(achievementCatalogue(data,{...DEFAULT_CATALOGUE_STATE,sort:"za"})),["f","e","d","c","b","a"]);
  assert.deepEqual(ids(data),["b","a","c","d","e","f"]);
});
test("status URLs round trip and preserve category, query and sorting",()=>{
  const params=new URLSearchParams("category=Brawler+Network&status=completed&q=online&sort=recent&reward=assigned");
  assert.equal(achievementCatalogueHref(parseAchievementCatalogue(params)),"/profile/achievements?category=Brawler+Network&status=completed&sort=recent&q=online");
  assert.deepEqual(parseAchievementCatalogue(new URLSearchParams("category=invalid&sort=invalid&status=invalid")),DEFAULT_CATALOGUE_STATE);
  const state={...DEFAULT_CATALOGUE_STATE,category:"Arena" as const,status:"locked" as const,sort:"az" as const,q:"two words"};
  assert.deepEqual(parseAchievementCatalogue(new URLSearchParams(achievementCatalogueHref(state).split("?")[1])),state);
});
test("configured title, avatar and banner rewards resolve by active achievement ID",()=>{
  const rewards=achievementRewardIndex({
    titles:{"battle-ready":"new-title","winning-start":null},
    covers:{"aquos-hyper-trox-ultra":"new-banner","pyrus-webam-ultra":PROFILE_REWARD_UNAVAILABLE},
    avatars:{"shun-kazami":"new-avatar","strata":"deleted"},
  },new Set(["new-title","new-banner","new-avatar"]));
  assert.equal(rewards.size,3);
  assert.equal(rewards.get("new-title")?.label,"Battle Ready");
  assert.equal(rewards.get("new-banner")?.kind,"banner");
  assert.match(rewards.get("new-avatar")?.src??"",/shun-kazami\.png$/);
  assert.equal(rewards.has("first-deck"),false);
  assert.equal(rewards.has("deleted"),false);
});
test("full showcase replacement is atomic and only accepts completed IDs",()=>{
  const allowed=new Set(["a","b","c","d"]);
  assert.deepEqual(replaceAchievementShowcase(["a","b","c"],"d","b",allowed,3),["a","d","c"]);
  assert.equal(replaceAchievementShowcase(["a","b","c"],"locked","b",allowed,3),null);
  assert.equal(replaceAchievementShowcase(["a","b","c"],"d","missing",allowed,3),null);
  assert.equal(replaceAchievementShowcase(["a","b","c"],"a","b",allowed,3),null);
  assert.equal(replaceAchievementShowcase(["a","b"],"d","b",allowed,3),null);
});
test("eligibility and action destination follow the actual configured metric",()=>{
  assert.equal(trainingLabel("allowed"),"Training matches count");
  assert.equal(trainingLabel("blocked"),"Training matches do not count");
  assert.equal(trainingLabel("ranked"),"Ranked matches only");
  assert.equal(achievementDestination("publishedDecks")?.href,"/decks");
  assert.equal(achievementDestination("discoveredMainCards")?.href,"/play");
  assert.equal(achievementDestination(undefined),null);
});
test("page uses one catalogue and no obsolete preview, reward-filter or status navigation",()=>{
  const read=(path:string)=>readFileSync(path,"utf8");
  const screen=read("components/routes/AchievementsScreen.tsx"),toolbar=read("components/routes/AchievementToolbar.tsx"),css=read("components/routes/AchievementsScreen.module.css"),detail=read("components/routes/AchievementDetailsDialog.tsx"),owner=read("components/routes/ProfileScreen.tsx"),provider=read("components/routes/ProfileRewardRuntimeProvider.tsx");
  assert.match(screen,/CATALOGUE_CATEGORIES\.map/);
  assert.match(screen,/catalogueTotals\(visible\)/);
  assert.match(screen,/achievementCatalogueHref\(next\)/);
  assert.doesNotMatch(screen,/STATUS_ORDER|previewSection|View All|\.slice\(0, 3\)|sortAchievements/);
  assert.doesNotMatch(toolbar,/With rewards|Without rewards|Filters & Sorting/);
  assert.match(toolbar,/role="menuitemradio"/);
  assert.match(toolbar,/name="list-filter"/);
  assert.match(css,/\.toolbar\{display:flex/);
  assert.match(css,/\.control\{width:44px;padding:0\}/);
  assert.doesNotMatch(css,/\.previewGrid|\.allGrid|\.summary|\.showcaseToggle/);
  assert.match(detail,/dialog\.showModal\(\)/);
  assert.match(detail,/onReplace\(a.id,id\)/);
  assert.match(owner,/useProfileRewardCatalogue\(\)/);
  assert.doesNotMatch(owner,/achievementsForProfile\(/);
  assert.match(provider,/achievementsForProfile\(decks, history, effectiveStats/);
  assert.match(provider,/if \(!definitionsAuthoritative\) return/);
});
