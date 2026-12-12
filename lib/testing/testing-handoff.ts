import { DRAFT_BYTES, validateTestDrafts, type TestDraft } from "./draft-input";
import { validateReplayTestReference, type ReplayTestReference } from "./replay-checkpoint";

type TestingSource = { draft: TestDraft } | { replay: ReplayTestReference };
type HandoffStorage = Pick<Storage, "getItem" | "setItem">;
const DAY = 86_400_000;
const tokenPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function key(account: string) {
  if (!account || account.length > 200) throw Error("Administrator account required.");
  return "bbp-testing-handoff-v2:" + encodeURIComponent(account);
}

export function prepareTestingHandoff(storage: HandoffStorage, account: string, source: TestingSource, token: string, now: number) {
  if (!tokenPattern.test(token)) throw Error("Invalid testing handoff.");
  storage.setItem(key(account), JSON.stringify({ token, createdAt: now, source: normalizeSource(source) }));
  return "/admin/testing?handoff=" + encodeURIComponent(token);
}

function normalizeSource(value: unknown): TestingSource {
  const source = value as Partial<{ draft: TestDraft; replay: ReplayTestReference }> | null;
  if (source?.draft && !source.replay) return { draft: validateTestDrafts([source.draft])[0] };
  if (source?.replay && !source.draft) return { replay: validateReplayTestReference(source.replay) };
  throw Error("Invalid testing handoff source.");
}

export function readTestingHandoff(storage: HandoffStorage, account: string, token: string, now: number) {
  const raw = storage.getItem(key(account));
  if (!tokenPattern.test(token) || !raw || raw.length > DRAFT_BYTES + 1024) throw Error("The testing handoff is unavailable in this tab.");
  const item = JSON.parse(raw);
  if (item?.token !== token || !Number.isSafeInteger(item.createdAt) || item.createdAt > now || now-item.createdAt > DAY) {
    throw Error("The testing handoff expired or was replaced. Open it again from the original screen.");
  }
  return normalizeSource(item.source);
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
