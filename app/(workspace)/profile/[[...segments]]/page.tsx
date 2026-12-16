import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProfileScreen } from "../../../../components/routes/ProfileScreen";

export async function generateMetadata({params}:{params:Promise<{segments?:string[]}>}):Promise<Metadata>{
  const {segments=[]}=await params;
  return {title:segments[0]==="achievements"?segments[1]==="manage"?"Achievements Management":"Achievements":segments[0]==="records"?segments[2]==="replay"?"Replay":"Match Records":"Brawler Profile"};
}
export default async function ProfilePage({ params }: { params: Promise<{ segments?: string[] }> }) {
  const { segments = [] } = await params;
  if (segments[0] === "achievements" && segments.length > 1 && !(segments.length === 2 && segments[1] === "manage")) notFound();
  return <ProfileScreen segments={segments} />;
}
