import { getDatabase } from "../../../lib/account-server";
import { getHomeUpdateArticles, type ManagedPatch } from "../../../lib/patch-notes-server";
import { articleKey } from "../../../lib/patch-notes-presentation";

export const dynamic = "force-dynamic";

function summary(patch: ManagedPatch | null) {
  return patch && {
    version: patch.version,
    title: patch.title,
    articleType: patch.articleType ?? "patch",
    articleKey: articleKey(patch),
    status: patch.publishedAt ? "Published" : "Development update",
    publishedAt: patch.publishedAt,
  };
}

export async function GET() {
  const { latest, showcase } = await getHomeUpdateArticles(await getDatabase());
  return Response.json(
    { latest: summary(latest), showcase: summary(showcase) },
    { headers: { "cache-control": "no-store" } },
  );
}
