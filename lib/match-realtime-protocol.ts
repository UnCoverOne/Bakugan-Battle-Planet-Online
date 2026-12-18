import type { MatchState } from "./game";
import type { StatePatchOperation } from "./engine/state-patch";

export type MatchCommandFrame = {
  type: "command";
  requestId: string;
  action: string;
  expectedVersion: number;
  payload: Record<string, unknown>;
};

export type MatchSyncFrame = { type: "sync" };
export type MatchServerFrame =
  | { type: "state"; state: MatchState }
  | { type: "patch"; baseVersion: number; version: number; patch: StatePatchOperation[] }
  | { type: "command.result"; requestId: string; status: number; state?: MatchState; error?: string; events?: unknown[]; correlationId?: string };

const VALID_ID = /^[A-Za-z0-9._:-]{8,160}$/;
export function parseMatchCommandFrame(raw: string): MatchCommandFrame | MatchSyncFrame | null {
  if (raw === "sync") return { type: "sync" };
  if (raw.length > 16_384) return null;
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return null; }
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const value = input as Partial<MatchCommandFrame>;
  if (value.type !== "command" || typeof value.requestId !== "string" || !VALID_ID.test(value.requestId)
    || typeof value.action !== "string" || !/^[a-z][a-z-]{0,40}$/.test(value.action)
    || !Number.isSafeInteger(value.expectedVersion) || (value.expectedVersion ?? -1) < 0
    || !value.payload || typeof value.payload !== "object" || Array.isArray(value.payload)) return null;
  return { type: "command", requestId: value.requestId, action: value.action, expectedVersion: value.expectedVersion!, payload: value.payload };
}
