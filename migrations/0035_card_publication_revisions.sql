-- Separate from live metadata overrides until runtime revision pinning is ready.
CREATE TABLE card_publication_revisions (
  catalog_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  fingerprint TEXT NOT NULL,
  card_json TEXT NOT NULL CHECK (json_valid(card_json)),
  rules_json TEXT NOT NULL CHECK (json_valid(rules_json)),
  actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (catalog_id, revision)
);
