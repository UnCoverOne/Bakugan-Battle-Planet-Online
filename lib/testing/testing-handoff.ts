import { DRAFT_BYTES, validateTestDrafts, type TestDraft } from "./draft-input";
import { validateReplayTestReference, type ReplayTestReference } from "./replay-checkpoint";

type TestingSource = { draft: TestDraft; companions?:TestDraft[] } | { replay: ReplayTestReference };
type HandoffStorage = Pick<Storage, "getItem" | "setItem">;
const DAY = 86_400_000;
import {key,tokenPattern} from "./testing-handoff-storage";
export {retireTestingHandoff} from "./testing-handoff-storage";

export function prepareTestingHandoff(storage: HandoffStorage, account: string, source: TestingSource, token: string, now: number) {
  if (!tokenPattern.test(token)) throw Error("Invalid testing handoff.");
  storage.setItem(key(account), JSON.stringify({ token, createdAt: now, source: normalizeSource(source) }));
  return "/admin/testing?handoff=" + encodeURIComponent(token);
}

function normalizeSource(value: unknown): TestingSource {
  const source = value as Partial<{ draft: TestDraft; companions:TestDraft[]; replay: ReplayTestReference }> | null;
  if (source?.draft && !source.replay) {const [draft,...companions]=validateTestDrafts([source.draft,...(Array.isArray(source.companions)?source.companions:[])]);return {draft,...(companions.length?{companions}:{})};}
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

