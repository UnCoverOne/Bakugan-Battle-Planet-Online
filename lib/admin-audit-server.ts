import type { AccountDatabase } from "./account-server";

export type AuditSnapshot = Record<string, unknown> | null;
export type AuditEventInput = {
  actorId: string; category: string; action: string; resourceId: string;
  resourceName: string; before?: AuditSnapshot; after?: AuditSnapshot; reason?: string;
};

// No foreign keys: removing an account must not remove historical actions.
export async function ensureAuditSchema(db: AccountDatabase) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS admin_audit_events (id TEXT PRIMARY KEY NOT NULL, created_at INTEGER NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, category TEXT NOT NULL, action TEXT NOT NULL, resource_id TEXT NOT NULL, resource_name TEXT NOT NULL, before_json TEXT, after_json TEXT, reason TEXT NOT NULL DEFAULT '')"),
    db.prepare("CREATE INDEX IF NOT EXISTS admin_audit_time_idx ON admin_audit_events(created_at DESC, id DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS admin_audit_resource_idx ON admin_audit_events(category, resource_id, created_at DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS admin_audit_actor_idx ON admin_audit_events(actor_id, created_at DESC)"),
  ]);
}

/** Call with explicitly selected, non-secret properties, never a request body or account snapshot. */
export function auditStatement(db: AccountDatabase, event: AuditEventInput, onlyAfterChange=false) {
  return db.prepare("INSERT INTO admin_audit_events (id, created_at, actor_id, actor_name, category, action, resource_id, resource_name, before_json, after_json, reason) SELECT ?, ?, ?, COALESCE((SELECT display_name FROM users WHERE id = ?), ?), ?, ?, ?, ?, ?, ?, ?"+(onlyAfterChange?" WHERE changes()>0":""))
    .bind(crypto.randomUUID(), Date.now(), event.actorId, event.actorId, event.actorId,
      event.category, event.action, event.resourceId, event.resourceName,
      event.before == null ? null : JSON.stringify(event.before),
      event.after == null ? null : JSON.stringify(event.after), event.reason ?? "");
}

export async function listAuditEvents(db: AccountDatabase, options: URLSearchParams) {
  await ensureAuditSchema(db);
  const conditions: string[] = [], values: (string | number)[] = [];
  for (const [param, column] of [["category","category"],["action","action"],["actor","actor_id"],["resource","resource_id"]] as const) {
    const value = options.get(param)?.trim().slice(0,200);
    if(value){conditions.push(column+" = ?");values.push(value);}
  }
  const q = options.get("q")?.trim().toLowerCase().slice(0,200);
  if(q){conditions.push("(instr(lower(actor_name), ?) > 0 OR instr(lower(resource_name), ?) > 0 OR instr(lower(resource_id), ?) > 0 OR instr(lower(action), ?) > 0)");values.push(q,q,q,q);}
  for(const [param, operator] of [["from",">="],["to","<"]] as const) {
    const raw=options.get(param);
    if(raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)){
      const time=Date.parse(raw+"T00:00:00Z");
      if(Number.isFinite(time)){conditions.push("created_at "+operator+" ?");values.push(time+(param==="to"?86400000:0));}
    }
  }
  const where=conditions.length?" WHERE "+conditions.join(" AND "):"";
  const direction=options.get("sort")==="oldest"?"ASC":"DESC";
  const page=Math.min(100000, Math.max(1,Math.floor(Number(options.get("page"))||1)));
  const size=30;
  const [rows,count,actors]=await Promise.all([
    db.prepare("SELECT * FROM admin_audit_events"+where+" ORDER BY created_at "+direction+", id "+direction+" LIMIT ? OFFSET ?").bind(...values,size,(page-1)*size).all(),
    db.prepare("SELECT COUNT(*) AS count FROM admin_audit_events"+where).bind(...values).first<{count:number}>(),
    db.prepare("SELECT actor_id, MAX(actor_name) AS actor_name FROM admin_audit_events GROUP BY actor_id ORDER BY actor_name").all(),
  ]);
  const decode=(v:unknown)=>typeof v==="string"?JSON.parse(v):null;
  return {events:(rows.results??[]).map(row=>({id:row.id,createdAt:row.created_at,actorId:row.actor_id,actorName:row.actor_name,category:row.category,action:row.action,resourceId:row.resource_id,resourceName:row.resource_name,before:decode(row.before_json),after:decode(row.after_json),reason:row.reason})),total:Number(count?.count??0),page,pageSize:size,actors:actors.results??[]};
}
