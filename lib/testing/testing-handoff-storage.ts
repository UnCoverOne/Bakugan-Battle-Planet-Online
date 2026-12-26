import {DRAFT_BYTES} from "./draft-limits";
export const tokenPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function key(account: string) {
  if (!account || account.length > 200) throw Error("Administrator account required.");
  return "bbp-testing-handoff-v2:" + encodeURIComponent(account);
}

/** Retire a launch only once its recipe can be recovered independently. */
export function retireTestingHandoff(storage: Pick<Storage, "getItem" | "removeItem">, account: string, token: string) {
  const storageKey = key(account);
  const raw = storage.getItem(storageKey);
  if (!tokenPattern.test(token) || !raw || raw.length > DRAFT_BYTES + 1024) return;
  let storedToken: unknown;
  try { storedToken = JSON.parse(raw)?.token; }
  catch { return; }
  if (storedToken !== token) return;
  storage.removeItem(storageKey);
}
