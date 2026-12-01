import { getDatabase, requireAdministrator } from "../../../../lib/account-server";
import { listAuditEvents } from "../../../../lib/admin-audit-server";
import { serverErrorResponse } from "../../../../lib/server-errors";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await requireAdministrator(request);
    return Response.json(await listAuditEvents(await getDatabase(),new URL(request.url).searchParams),{headers:{"cache-control":"no-store"}});
  } catch(error) {
    return serverErrorResponse(error,crypto.randomUUID(),"Audit history is unavailable.",{route:"/api/admin/audit",method:"GET"});
  }
}
