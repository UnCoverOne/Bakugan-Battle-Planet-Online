/** The one-time registration code is handed off only after confirmed signup.
 * Memory covers browsers with disabled storage; session storage covers a reload.
 * Never expose a code to a different authenticated account. */
const KEY = "bbp-pending-recovery-code-display-v2";
const LEGACY_KEY = "bbp-pending-recovery-code-display-v1";
type Pending = { userId: string; code: string };
let pending: Pending | null = null;
export function rememberPendingRecoveryCode(userId: string, code: string) {
  if (!userId || !code) return;
  pending = { userId, code };
  try { sessionStorage.setItem(KEY, JSON.stringify(pending)); sessionStorage.removeItem(LEGACY_KEY); } catch {}
}
export function readPendingRecoveryCode(userId: string) {
  if (pending?.userId === userId) return pending.code;
  try {
    // The old record was not identity-bound; do not reveal it under another login.
    sessionStorage.removeItem(LEGACY_KEY);
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return "";
    const value = JSON.parse(raw) as Partial<Pending>;
    if (value.userId === userId && typeof value.code === "string" && /^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){4}$/.test(value.code)) {
      pending = { userId, code: value.code };
      return value.code;
    }
  } catch {}
  return "";
}
export function clearPendingRecoveryCode(userId: string) {
  if (pending?.userId === userId) pending = null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw && JSON.parse(raw)?.userId === userId) sessionStorage.removeItem(KEY);
  } catch {}
}
