CREATE TABLE IF NOT EXISTS card_illustration_crops (
  printing_id TEXT PRIMARY KEY NOT NULL,
  crop_json TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
