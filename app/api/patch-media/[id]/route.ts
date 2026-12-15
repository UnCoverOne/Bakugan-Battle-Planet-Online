import { getDatabase, getMusicBucket, requireAdministrator } from "../../../../lib/account-server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id)) return new Response(null, { status: 404 });
  // A draft may share its row with the published snapshot. Only the public
  // snapshot can grant anonymous access to an uploaded image.
  const db = await getDatabase();
  const published = await db
    .prepare(
      `SELECT 1 FROM admin_resources
 WHERE resource_type='website-patch' AND enabled=1 AND instr(
 CASE json_extract(data_json,'$.status') WHEN 'published' THEN COALESCE(json_extract(data_json,'$.sections'),'') || COALESCE(json_extract(data_json,'$.cover'),'')
 WHEN 'draft' THEN COALESCE(json_extract(data_json,'$.live.sections'),'') || COALESCE(json_extract(data_json,'$.live.cover'),'') END,?)>0 LIMIT 1`,
    )
    .bind('"/api/patch-media/' + id + '"')
    .first();
  if (!published) {
    try {
      await requireAdministrator(request);
    } catch {
      return new Response(null, { status: 404 });
    }
  }
  const object = await (await getMusicBucket()).get("patch-media/" + id);
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": published ? "public,max-age=300" : "private,no-store",
      Vary: "Cookie",
    },
  });
}
