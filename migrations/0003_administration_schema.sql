-- Ensure schema exists before lobby preparation triggers reference admin_resources.
CREATE TABLE IF NOT EXISTS account_roles (user_id TEXT NOT NULL, role TEXT NOT NULL, assigned_by TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, role), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS account_roles_role_idx ON account_roles(role);
CREATE TABLE IF NOT EXISTS account_bans (user_id TEXT PRIMARY KEY NOT NULL, reason TEXT NOT NULL DEFAULT '', banned_by TEXT, banned_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS admin_resources (resource_type TEXT NOT NULL, resource_id TEXT NOT NULL, data_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (resource_type, resource_id));
CREATE INDEX IF NOT EXISTS admin_resources_type_enabled_idx ON admin_resources(resource_type, enabled);
CREATE TABLE IF NOT EXISTS public_deck_favorites (user_id TEXT NOT NULL, deck_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, deck_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS public_deck_favorites_deck_idx ON public_deck_favorites(deck_id);
