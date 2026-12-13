import type { AccountDatabase } from "./account-server";
import { emailCodeHash, emailCodeSecret, generateEmailCode, sendAccountCode, type EmailPurpose } from "./account-email";
import { AuthenticationError } from "./server-errors";

const EXPIRY_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

let emailSchemaReady = false;
export async function ensureEmailSchema(db: AccountDatabase) {
  if (emailSchemaReady) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS account_email_verifications (user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE, verified_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS account_email_challenges (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL CHECK (purpose IN ('password-reset','verify-email','change-email')), code_hash TEXT NOT NULL, target_email TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_sent_at INTEGER NOT NULL, PRIMARY KEY (user_id,purpose))"),
    db.prepare("CREATE INDEX IF NOT EXISTS account_email_challenges_expiration_idx ON account_email_challenges(expires_at)"),
  ]);
  emailSchemaReady = true;
}

export async function verifiedEmailAt(db: AccountDatabase, userId: string): Promise<number | null> {
  await ensureEmailSchema(db);
  const row = await db.prepare("SELECT verified_at FROM account_email_verifications WHERE user_id = ?")
    .bind(userId).first<{ verified_at: number }>();
  return row?.verified_at ?? null;
}

export async function issueEmailChallenge(db: AccountDatabase, userId: string, destination: string, purpose: EmailPurpose): Promise<boolean> {
  await ensureEmailSchema(db);
  const now = Date.now();
  const code = generateEmailCode();
  const hash = await emailCodeHash(code, userId, purpose, destination, await emailCodeSecret());
  const statement = await db.prepare(
    "INSERT INTO account_email_challenges (user_id, purpose, code_hash, target_email, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, ?, ?, 0, ?) ON CONFLICT(user_id,purpose) DO UPDATE SET code_hash = excluded.code_hash, target_email = excluded.target_email, expires_at = excluded.expires_at, attempts = 0, last_sent_at = excluded.last_sent_at WHERE account_email_challenges.last_sent_at <= ?"
  ).bind(userId, purpose, hash, destination, now + EXPIRY_MS, now, now - SEND_COOLDOWN_MS).run();
  if (!statement.meta.changes) return false;
  try {
    await sendAccountCode(destination, code, purpose);
  } catch (error) {
    // Don't erase a newer code issued concurrently.
    await db.prepare("DELETE FROM account_email_challenges WHERE user_id = ? AND purpose = ? AND code_hash = ?")
      .bind(userId, purpose, hash).run();
    throw error;
  }
  return true;
}

export async function consumeEmailChallenge(db: AccountDatabase, userId: string, purpose: EmailPurpose, code: string): Promise<string> {
  await ensureEmailSchema(db);
  const row = await db.prepare(
    "SELECT target_email FROM account_email_challenges WHERE user_id = ? AND purpose = ? AND expires_at > ? AND attempts < ?"
  ).bind(userId, purpose, Date.now(), MAX_ATTEMPTS).first<{ target_email: string }>();
  if (!row) throw new AuthenticationError("Verification code is invalid or expired.");
  const hash = await emailCodeHash(code, userId, purpose, row.target_email, await emailCodeSecret());
  const claimed = await db.prepare(
    "DELETE FROM account_email_challenges WHERE user_id = ? AND purpose = ? AND code_hash = ? AND target_email = ? AND expires_at > ? AND attempts < ? RETURNING target_email"
  ).bind(userId, purpose, hash, row.target_email, Date.now(), MAX_ATTEMPTS).first<{ target_email: string }>();
  if (!claimed) {
    await db.prepare("UPDATE account_email_challenges SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ? AND attempts < ?")
      .bind(userId, purpose, MAX_ATTEMPTS).run();
    throw new AuthenticationError("Verification code is invalid or expired.");
  }
  return claimed.target_email;
}
