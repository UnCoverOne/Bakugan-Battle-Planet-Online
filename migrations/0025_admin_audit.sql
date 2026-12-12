CREATE TABLE IF NOT EXISTS admin_audit_events (id TEXT PRIMARY KEY NOT NULL, created_at INTEGER NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, category TEXT NOT NULL, action TEXT NOT NULL, resource_id TEXT NOT NULL, resource_name TEXT NOT NULL, before_json TEXT, after_json TEXT, reason TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS admin_audit_time_idx ON admin_audit_events(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS admin_audit_resource_idx ON admin_audit_events(category, resource_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_actor_idx ON admin_audit_events(actor_id, created_at DESC);
