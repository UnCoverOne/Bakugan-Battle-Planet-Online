CREATE TABLE IF NOT EXISTS card_import_candidates (
  catalog_id TEXT PRIMARY KEY NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  card_json TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending-review','incomplete')),
  actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
