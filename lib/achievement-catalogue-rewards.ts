import type { AchievementRewardAssignments } from "./achievement-rewards";
import { PROFILE_AVATARS, PROFILE_COVER_CATALOGUE, PROFILE_TITLE_CATALOGUE } from "./profile-customization";
import { PROFILE_REWARD_UNAVAILABLE } from "./profile-reward-runtime";
import type { CatalogueReward } from "./achievement-catalogue";

/** Reverse the configured assignments, not the bundled default getters. */
export function achievementRewardIndex(assignments:AchievementRewardAssignments, activeIds:ReadonlySet<string>) {
  const rewards=new Map<string,CatalogueReward>();
  const add=(id:string|null|undefined,reward:CatalogueReward)=>{
    if(id&&id!==PROFILE_REWARD_UNAVAILABLE&&activeIds.has(id)&&!rewards.has(id))rewards.set(id,reward);
  };
  for(const item of PROFILE_TITLE_CATALOGUE)add(assignments.titles[item.id],{kind:"title",id:item.id,label:item.label});
  for(const item of PROFILE_COVER_CATALOGUE)add(assignments.covers[item.id],{kind:"banner",id:item.id,label:item.label,src:item.src});
  for(const item of PROFILE_AVATARS)add(assignments.avatars[item.id],{kind:"avatar",id:item.id,label:item.label,src:item.src});
  return rewards;
}
