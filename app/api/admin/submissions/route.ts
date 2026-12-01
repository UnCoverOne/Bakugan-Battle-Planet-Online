import { auditStatement, ensureAuditSchema } from "../../../../lib/admin-audit-server";
import { getDatabase, requireAdministrator } from "../../../../lib/account-server";
import { assertSameOrigin, enforceD1RateLimit, RateLimitError, requestClientKey } from "../../../../lib/request-security";
import { serverErrorResponse } from "../../../../lib/server-errors";
import { isSubmissionKind, isSubmissionStatus, sourceSubmissionStatus } from "../../../../lib/submission-moderation";

export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { "cache-control": "no-store" },
});

async function ensureSubmissionTables(db: Awaited<ReturnType<typeof getDatabase>>) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS ruling_requests (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, card_id TEXT, question TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'published', 'withdrawn')), answer TEXT, administrator_id TEXT REFERENCES users(id) ON DELETE SET NULL, submitted_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS submission_reviews (kind TEXT NOT NULL CHECK (kind IN ('question', 'suggestion', 'bug', 'issue')), submission_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'in_review', 'resolved', 'closed')), response TEXT NOT NULL DEFAULT '', administrator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, updated_at INTEGER NOT NULL, PRIMARY KEY (kind, submission_id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS submission_reviews_status_idx ON submission_reviews(status, updated_at)"),
  ]);
  return db;
}

/** The complete inbox is deliberately restricted to verified administrators. */
export async function GET(request: Request) {
  try {
    await requireAdministrator(request);
    const db = await ensureSubmissionTables(await getDatabase());
    const params=new URL(request.url).searchParams;
    const where:string[]=[],values:(string|number)[]=[];
    const q=params.get("q")?.trim().toLowerCase().slice(0,200);
    if(q){where.push("(instr(lower(message),?)>0 OR instr(lower(player_name),?)>0 OR instr(lower(coalesce(card_id,\'\')),?)>0 OR instr(lower(id),?)>0 OR instr(lower(coalesce(user_id,\'\')),?)>0)");values.push(q,q,q,q,q);}
    for(const [name,column,validate] of [["kind","kind",isSubmissionKind],["status","status",isSubmissionStatus]] as const){const value=params.get(name);if(validate(value)){where.push(column+"=?");values.push(String(value));}}
    for(const [key,operator] of [["from",">="],["to","<="]] as const){const raw=params.get(key);if(raw&&Number.isFinite(Number(raw))){where.push("submitted_at "+operator+" ?");values.push(Number(raw));}}
    const clause=where.length?" WHERE "+where.join(" AND "):"";
    const sort=params.get("sort")==="Oldest"?"ASC":"DESC";
    const page=Math.min(100000,Math.max(1,Math.floor(Number(params.get("page"))||1))),pageSize=40;
    const union=`
        SELECT 'question' AS kind, r.id, r.user_id, u.display_name AS player_name,
          u.email AS player_email, r.card_id, r.question AS message, r.source_url,
          COALESCE(v.status, CASE
            WHEN r.status IN ('answered', 'published') THEN 'resolved'
            WHEN r.status = 'withdrawn' THEN 'closed' ELSE 'pending' END) AS status,
          r.submitted_at, r.updated_at, v.administrator_id AS reviewed_by, v.updated_at AS reviewed_at
        FROM ruling_requests r JOIN users u ON u.id = r.user_id
        LEFT JOIN submission_reviews v ON v.kind = 'question' AND v.submission_id = r.id
        UNION ALL
        SELECT f.kind AS kind, f.id, f.user_id, COALESCE(u.display_name, 'Guest') AS player_name,
          COALESCE(u.email, '') AS player_email, f.card_id, f.message, f.source_url,
          COALESCE(v.status, CASE
            WHEN f.status = 'reviewed' THEN 'in_review' ELSE f.status END) AS status,
          f.submitted_at, f.updated_at, v.administrator_id AS reviewed_by, v.updated_at AS reviewed_at
        FROM feedback_reports f LEFT JOIN users u ON u.id = f.user_id
        LEFT JOIN submission_reviews v ON v.kind = f.kind AND v.submission_id = f.id
      `;
    const [records,totals]=await Promise.all([
      db.prepare("SELECT * FROM ("+union+")"+clause+" ORDER BY submitted_at "+sort+", id "+sort+" LIMIT ? OFFSET ?").bind(...values,pageSize,(page-1)*pageSize).all(),
      db.prepare("SELECT COUNT(*) AS total FROM ("+union+")"+clause).bind(...values).first<{total:number}>(),
    ]);
    return json({ submissions: records.results ?? [], total: Number(totals?.total ?? 0),page,pageSize });
  } catch (error) {
    return serverErrorResponse(error, crypto.randomUUID(), "Could not load submissions.", { route: "/api/admin/submissions", method: "GET" });
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdministrator(request);
    const raw = await request.text();
    if (raw.length > 8_000) return json({ error: "Request is too large." }, 413);
    const body = JSON.parse(raw) as Record<string, unknown>;
    const { kind, id, status } = body;
    if (!isSubmissionKind(kind) || !isSubmissionStatus(status)
      || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)
      || Object.prototype.hasOwnProperty.call(body, "response")) {
      return json({ error: "Invalid submission or status. Administrator replies are not supported." }, 422);
    }
    const db = await ensureSubmissionTables(await getDatabase());
    await enforceD1RateLimit(db, `admin-submissions:${admin.id}:${requestClientKey(request)}`, 60, 60_000);
    const table = kind === "question" ? "ruling_requests" : "feedback_reports";
    const existing = await (kind==="question"?db.prepare(`SELECT id,status FROM ${table} WHERE id=?`).bind(id):db.prepare(`SELECT id,status FROM ${table} WHERE id=? AND kind=?`).bind(id,kind)).first<{ id: string; status: string }>();
    if (!existing) return json({ error: "This submission no longer exists." }, 404);
    const review = await db.prepare("SELECT status FROM submission_reviews WHERE kind = ? AND submission_id = ?").bind(kind,id).first<{status:string}>();
    const priorStatus = review?.status ?? (kind==="question"?(existing.status==="published"||existing.status==="answered"?"resolved":existing.status==="withdrawn"?"closed":"pending"):existing.status==="reviewed"?"in_review":existing.status);
    if(body.expectedStatus!==undefined&&body.expectedStatus!==priorStatus)return json({error:"Review status changed. Reload and retry."},409);
    if(priorStatus===status)return json({id,kind,status});
    await ensureAuditSchema(db);
    const now = Date.now();
    const sourceStatus = sourceSubmissionStatus(kind, status);
    const [changed]=await db.batch([
      kind === "question"
        ? db.prepare("UPDATE ruling_requests SET status = ?, administrator_id = ?, updated_at = ? WHERE id = ? AND status = ? AND COALESCE((SELECT status FROM submission_reviews WHERE kind=? AND submission_id=?),\'\')=?")
          .bind(existing.status === "published" ? "published" : sourceStatus, admin.id, now, id,existing.status,kind,id,review?.status??"")
        : db.prepare("UPDATE feedback_reports SET status = ?, updated_at = ? WHERE id = ? AND kind=? AND status=? AND COALESCE((SELECT status FROM submission_reviews WHERE kind=? AND submission_id=?),\'\')=?")
          .bind(sourceStatus, now, id,kind,existing.status,kind,id,review?.status??""),
      db.prepare(`INSERT INTO submission_reviews (kind, submission_id, status, administrator_id, updated_at)
        SELECT ?, ?, ?, ?, ? WHERE changes()>0
        ON CONFLICT(kind, submission_id) DO UPDATE SET
          status = excluded.status,
          administrator_id = excluded.administrator_id, updated_at = excluded.updated_at`)
        .bind(kind, id, status, admin.id, now),
      ...(priorStatus===status?[]:[auditStatement(db,{actorId:admin.id,category:"Inbox",action:"Updated submission",resourceId:id,resourceName:`${kind} ${id}`,before:{status:priorStatus},after:{status}},true)]),
    ]);
    if(!changed.meta?.changes)return json({error:"Review status changed. Reload and retry."},409);
    return json({ id, kind, status, reviewedAt: now });
  } catch (error) {
    if (error instanceof RateLimitError) return Response.json(
      { error: error.message, retryAfter: error.retryAfterSeconds },
      { status: 429, headers: { "cache-control": "no-store", "retry-after": String(error.retryAfterSeconds) } },
    );
    return serverErrorResponse(error, crypto.randomUUID(), "Could not update submission.", { route: "/api/admin/submissions", method: "POST" });
  }
}
