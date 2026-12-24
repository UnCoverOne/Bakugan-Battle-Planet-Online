-- An absent head means the source-controlled printing remains authoritative.
-- Staging a revision must never change this pointer.
CREATE TABLE card_publication_heads (
  catalog_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  published_by TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  FOREIGN KEY (catalog_id, revision)
    REFERENCES card_publication_revisions (catalog_id, revision)
);
