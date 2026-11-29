import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileRewardRuntimeProvider } from "../../../../components/routes/ProfileRewardRuntimeProvider";
import { ProfileScreen } from "../../../../components/routes/ProfileScreen";
import { legacyAchievementHref } from "../../../../lib/achievement-catalogue";

export async function generateMetadata({params}:{params:Promise<{segments?:string[]}>}):Promise<Metadata>{
  const {segments=[]}=await params;
  return {title:segments[0]==="achievements"?"Achievements":segments[0]==="records"?segments[2]==="replay"?"Replay":"Match Records":"Brawler Profile"};
}
export default async function ProfilePage({ params, searchParams }: { params: Promise<{ segments?: string[] }>; searchParams:Promise<Record<string,string|string[]|undefined>> }) {
  const { segments = [] } = await params;
  if(segments[0]==="achievements"&&segments.length>1){
    const query=new URLSearchParams();
    for(const [key,value] of Object.entries(await searchParams)){
      for(const item of Array.isArray(value)?value:typeof value==="string"?[value]:[])query.append(key,item);
    }
    redirect(legacyAchievementHref(segments[1],query));
  }
  return (
    <ProfileRewardRuntimeProvider>
      <ProfileScreen segments={segments} />
    </ProfileRewardRuntimeProvider>
  );
}
