import {auditStatement,ensureAuditSchema} from "../../../../lib/admin-audit-server";
import {
  ensureAdministrationSchema,
  getDatabase,
  requireAdministrator,
} from "../../../../lib/account-server";
import {
  loadAchievementDefinitions,
  prepareAchievementDefinitions,
} from "../../../../lib/achievement-configuration-server";
import {
  loadAchievementRewardAssignments,
  prepareAchievementRewardAssignments,
} from "../../../../lib/achievement-rewards-server";
import {
  assertSameOrigin,
  enforceD1RateLimit,
  requestClientKey,
} from "../../../../lib/request-security";
import { serverErrorResponse, ValidationError } from "../../../../lib/server-errors";

export const dynamic = "force-dynamic";
const MAX_REWARD_BYTES = 100_000;
const json = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { "cache-control": "no-store" },
});

async function configurationRevision(achievements:unknown,assignments:unknown){
  const bytes=new TextEncoder().encode(JSON.stringify({achievements,assignments}));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}

export async function GET(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") ?? crypto.randomUUID();
  try {
    await requireAdministrator(request);
    const db = await getDatabase();
    await ensureAdministrationSchema(db);
    const achievements = await loadAchievementDefinitions(db);
    const activeAchievementIds = new Set(achievements.map((item) => item.id));
    const assignments=await loadAchievementRewardAssignments(db, activeAchievementIds);
    return json({
      achievements,
      assignments,
      revision:await configurationRevision(achievements,assignments),
      correlationId,
    });
  } catch (error) {
    return serverErrorResponse(
      error,
      correlationId,
      "Achievements are unavailable.",
      { route: "/api/admin/achievement-rewards", method: "GET" },
    );
  }
}

export async function POST(request: Request) {
  const correlationId = request.headers.get("x-correlation-id") ?? crypto.randomUUID();
  try {
    assertSameOrigin(request);
    const administrator = await requireAdministrator(request);
    const db = await getDatabase();
    await ensureAdministrationSchema(db);
    await enforceD1RateLimit(
      db,
      `admin-achievement-rewards:${administrator.id}:${requestClientKey(request)}`,
      60,
      60_000,
    );
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_REWARD_BYTES) {
      return json({ error: "Achievement administration request is too large.", correlationId }, 413);
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new ValidationError("Achievement administration request is not valid JSON.");
    }
    const beforeDefinitions=await loadAchievementDefinitions(db);
    const beforeAssignments=await loadAchievementRewardAssignments(db,new Set(beforeDefinitions.map(item=>item.id)));
    if(body.revision!==undefined&&body.revision!==await configurationRevision(beforeDefinitions,beforeAssignments))return json({error:"Achievement configuration changed. Reload before saving.",correlationId},409);
    await ensureAuditSchema(db);
    const definitions=body.achievements===undefined?null:prepareAchievementDefinitions(db,body.achievements,administrator.id);
    const achievements=definitions?.definitions??beforeDefinitions;
    const activeAchievementIds=new Set(achievements.map(item=>item.id));
    const rewards=body.assignments===undefined?null:prepareAchievementRewardAssignments(db,body.assignments,administrator.id,activeAchievementIds);
    const assignments=rewards?.assignments??await loadAchievementRewardAssignments(db,activeAchievementIds);
    if(definitions||rewards)await db.batch([
      ...(definitions?[definitions.statement]:[]),
      ...(rewards?[rewards.statement]:[]),
      auditStatement(db,{actorId:administrator.id,category:"Achievements",action:"Updated achievements",resourceId:"configuration",resourceName:"Achievement definitions and rewards",before:{achievements:beforeDefinitions,assignments:beforeAssignments},after:{achievements,assignments}}),
    ]);
    return json({ achievements, assignments, revision:await configurationRevision(achievements,assignments), correlationId });
  } catch (error) {
    return serverErrorResponse(
      error,
      correlationId,
      "Achievements could not be updated.",
      { route: "/api/admin/achievement-rewards", method: "POST" },
    );
  }
}
