import { getDatabase, requireAdministrator } from "../../../../lib/account-server";
import { patchHistory, listManagedPatches, saveManagedPatch, deleteManagedArticle } from "../../../../lib/patch-notes-server";
import {listCardPublicationRevisions,loadCardPublicationRevision,loadPublishedCards} from "../../../../lib/card-publication-server";
import { CARDS, CORES } from "../../../../lib/data";
import { assertSameOrigin, enforceD1RateLimit, requestClientKey } from "../../../../lib/request-security";
import { serverErrorResponse, ValidationError } from "../../../../lib/server-errors";

export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") || crypto.randomUUID();
  try {
    await requireAdministrator(request);
    const db = await getDatabase();
    const params = new URL(request.url).searchParams;
    const cardId=params.get("card");
    if(cardId){
      if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(cardId))throw new ValidationError("Invalid catalogue reference.");
      if(params.has("cardRevision")){
        const revision=await loadCardPublicationRevision(db,cardId,Number(params.get("cardRevision")));
        return json({effect:revision.card.effect});
      }
      return json({revisions:await listCardPublicationRevisions(db,cardId)});
    }
    const version = params.get("history");
    if (version)
      return json(
        await patchHistory(db, version, params.has("revision") ? Number(params.get("revision")) : undefined),
      );
    const patches = await listManagedPatches(db);
    const publicCards=[...new Map([...CARDS,...await loadPublishedCards(db)].map(c=>[c.catalogId,c])).values()];
    const elements = [
      ...publicCards.map(c=>({id:c.catalogId,name:c.displayName||c.name,kind:c.type==="Character"?"bakugan":"card",art:c.art,effect:c.effect})),
      ...CORES.map((c) => ({ id: c.catalogId || c.id, name: c.name, kind: "core", art: c.art })),
    ];
    return json({ patches, elements });
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Patch notes administration is unavailable.", {
      route: "/api/admin/patch-notes",
      method: "GET",
    });
  }
}
export async function POST(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") || crypto.randomUUID();
  try {
    assertSameOrigin(request);
    const administrator = await requireAdministrator(request);
    const db = await getDatabase();
    await enforceD1RateLimit(
      db,
      `admin-patches:${administrator.id}:${requestClientKey(request)}`,
      60,
      60_000,
    );
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 200_000)
      throw new ValidationError("Patch notes exceed the 200 KB limit.");
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Invalid JSON.");
    }
    const patch = await saveManagedPatch(db, body.patch, administrator.id, Number(body.expectedRevision));
    return json({ patch });
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Patch notes could not be saved.", {
      route: "/api/admin/patch-notes",
      method: "POST",
    });
  }
}

export async function DELETE(request:Request){
  const correlationId=request.headers.get("x-correlation-id")||crypto.randomUUID();
  try{
    assertSameOrigin(request);
    const administrator=await requireAdministrator(request),db=await getDatabase();
    await enforceD1RateLimit(db,`admin-patches:${administrator.id}:${requestClientKey(request)}`,60,60_000);
    const params=new URL(request.url).searchParams;
    await deleteManagedArticle(db,params.get("id")??"",Number(params.get("revision")),administrator.id);
    return json({ok:true});
  }catch(error){
    return serverErrorResponse(error,correlationId,"Article could not be deleted.",{route:"/api/admin/patch-notes",method:"DELETE"});
  }
}
