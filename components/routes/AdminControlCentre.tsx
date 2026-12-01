"use client";
import {useSearchParams} from "next/navigation";
import {AchievementRewardManagement} from "./AchievementRewardManagement";
import {AdminScreen} from "./AdminScreen";
export function AdminControlCentre(){
  const params=useSearchParams();
  if(params.get("tab")==="rewards"||params.get("tab")==="achievements")return <AchievementRewardManagement/>;
  return <AdminScreen/>;
}
