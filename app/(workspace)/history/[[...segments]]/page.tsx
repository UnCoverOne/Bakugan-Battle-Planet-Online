import { redirect } from "next/navigation";

export default async function HistoryRedirect({ params,searchParams }: { params: Promise<{ segments?: string[] }>;searchParams:Promise<Record<string,string|string[]|undefined>> }) {
  const { segments = [] } = await params;
  const query=new URLSearchParams();
  for(const [key,value] of Object.entries(await searchParams)){
    for(const item of Array.isArray(value)?value:typeof value==="string"?[value]:[])query.append(key,item);
  }
  redirect((segments[0] ? "/profile/records/"+encodeURIComponent(segments[0])+"/replay" : "/profile/records")+(query.size?"?"+query:""));
}
