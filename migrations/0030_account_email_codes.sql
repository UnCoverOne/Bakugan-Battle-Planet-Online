-- Additive, replay-safe migration. Existing accounts and recovery credentials remain intact.
CREATE TABLE IF NOT EXISTS account_email_verifications (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verified_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS account_email_challenges (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('password-reset','verify-email','change-email')),
  code_hash TEXT NOT NULL,
  target_email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL,
  PRIMARY KEY (user_id,purpose)
);
CREATE INDEX IF NOT EXISTS account_email_challenges_expiration_idx ON account_email_challenges(expires_at);
