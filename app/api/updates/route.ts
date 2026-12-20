import { publicWebsitePatches } from "../../../lib/patch-notes-public";
import {articleKey} from "../../../lib/patch-notes-presentation";
export const dynamic="force-dynamic";
export async function GET() {
  const patches=await publicWebsitePatches();
  const featured=patches.find(patch=>patch.articleType!=="hotfix");
  return Response.json({latest:featured?{
    version:featured.version,title:featured.title,articleType:featured.articleType??"patch",articleKey:articleKey(featured),
    status:featured.publishedAt?"Published":"Development update",
    publishedAt:featured.publishedAt,
  }:null},{headers:{"cache-control":"no-store"}});
}
