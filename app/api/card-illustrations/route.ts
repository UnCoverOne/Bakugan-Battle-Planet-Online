import { getDatabase, requireAdministrator } from "../../../lib/account-server";
import { auditStatement, ensureAuditSchema } from "../../../lib/admin-audit-server";
import { CONTROLLED_CATALOGUE } from "../../../lib/content/catalogue";
import { validIllustrationCrop, type IllustrationCrop } from "../../../lib/content/card-illustration";
import { assertSameOrigin, enforceD1RateLimit, requestClientKey } from "../../../lib/request-security";
import { ConflictError, ValidationError, serverErrorResponse } from "../../../lib/server-errors";

export const dynamic = "force-dynamic";
type Row = {printing_id:string;crop_json:string|null;revision:number};
function record(row:Row){ const crop:unknown=row.crop_json===null?null:JSON.parse(row.crop_json);return {crop:validIllustrationCrop(crop)?crop:null,revision:row.revision}; }
const json=(value:unknown)=>Response.json(value,{headers:{"cache-control":"no-store"}});
export async function GET(request:Request){
  const correlationId=request.headers.get("x-correlation-id")??crypto.randomUUID();
  try{
    const db=await getDatabase();
    const rows=await db.prepare("SELECT printing_id,crop_json,revision FROM card_illustration_crops").all<Row>();
    return json({records:Object.fromEntries((rows.results??[]).map(row=>[row.printing_id,record(row)]))});
  }catch(error){return serverErrorResponse(error,correlationId,"Illustration settings are unavailable.",{route:"/api/card-illustrations",method:"GET"});}
}
export async function POST(request:Request){
  const correlationId=request.headers.get("x-correlation-id")??crypto.randomUUID();
  try{
    assertSameOrigin(request);
    const administrator=await requireAdministrator(request);
    const db=await getDatabase();
    await enforceD1RateLimit(db,`card-illustrations:${administrator.id}:${requestClientKey(request)}`,60,60_000);
    const raw=await request.text();
    if(new TextEncoder().encode(raw).byteLength>4096)throw new ValidationError("Illustration request is too large.");
    let body:Record<string,unknown>;
    try{body=JSON.parse(raw);}catch{throw new ValidationError("Invalid JSON.");}
    if(!body||typeof body!=="object"||Array.isArray(body))throw new ValidationError("Invalid illustration request.");
    const card=CONTROLLED_CATALOGUE.find(card=>card.id===body.printingId);
    if(!card||!card.hasProvidedScan)throw new ValidationError("Select a printing with a supplied scan.");
    if(body.crop!==null&&!validIllustrationCrop(body.crop))throw new ValidationError("Invalid illustration crop.");
    if(typeof body.expectedRevision!=="number"||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)throw new ValidationError("Invalid revision.");
    const crop:IllustrationCrop|null=body.crop===null?null:{width:body.crop.width,centerX:body.crop.centerX,centerY:body.crop.centerY};
    const before=await db.prepare("SELECT printing_id,crop_json,revision FROM card_illustration_crops WHERE printing_id=?").bind(card.id).first<Row>();
    const revision=before?.revision??0;
    if(revision!==body.expectedRevision)throw new ConflictError("This crop has changed. Reopen the editor before saving.");
    const after={crop,revision:revision+1};
    const data=crop===null?null:JSON.stringify(crop);
    await ensureAuditSchema(db);
    const statement=before
      ?db.prepare("UPDATE card_illustration_crops SET crop_json=?,revision=revision+1,updated_at=?,updated_by=? WHERE printing_id=? AND revision=?").bind(data,Date.now(),administrator.id,card.id,revision)
      :db.prepare("INSERT OR IGNORE INTO card_illustration_crops(printing_id,crop_json,revision,updated_at,updated_by) VALUES(?,?,1,?,?)").bind(card.id,data,Date.now(),administrator.id);
    const results=await db.batch([statement,auditStatement(db,{actorId:administrator.id,category:"Cards",action:crop?"Updated illustration crop":"Reset illustration crop",resourceId:card.id,resourceName:card.displayName,before:before?record(before):null,after},true)]);
    if(!results[0]?.meta.changes)throw new ConflictError("This crop has changed. Reopen the editor before saving.");
    return json({record:after});
  }catch(error){return serverErrorResponse(error,correlationId,"Illustration crop could not be saved.",{route:"/api/card-illustrations",method:"POST"});}
}
