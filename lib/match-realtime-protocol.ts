import type { MatchState } from "./game";
import type { PublicGameEvent } from "./engine/projection";
import type { StatePatchOperation } from "./engine/state-patch";

export type MatchCommandFrame = {
  type: "command";
  requestId: string;
  action: string;
  expectedVersion: number;
  payload: Record<string, unknown>;
};

export type MatchSyncFrame = { type: "sync" };
export type CompactMatchPatchOperation = StatePatchOperation | { op:"splice";path:`/${string}`;index:number;deleteCount:number;items:unknown[] };
export type MatchCommandPhases = {queueMs:number;authMs:number;handlerMs:number;publishMs:number;receiptMs:number};
export type MatchServerFrame =
  | { type:"capabilities"; commands:boolean; patches:boolean; heartbeat?:boolean }
  | { type:"pong" }
  | { type: "state"; commandId?:string; state: MatchState; events?:readonly PublicGameEvent[] }
  | { type: "patch"; commandId?:string; baseVersion: number; version: number; patch: CompactMatchPatchOperation[]; events?:readonly PublicGameEvent[] }
  | { type: "command.result"; requestId: string; status: number; state?: MatchState; error?: string; events?: unknown[]; correlationId?: string; durationMs?:number; phases?:MatchCommandPhases };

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
    || typeof value.expectedVersion !== "number" || !Number.isSafeInteger(value.expectedVersion) || value.expectedVersion < 0
    || !value.payload || typeof value.payload !== "object" || Array.isArray(value.payload)) return null;
  return { type: "command", requestId: value.requestId, action: value.action, expectedVersion: value.expectedVersion!, payload: value.payload };
}

/**
 * Seat-projected, bounded JSON-pointer patching. Contiguous array edits use
 * splice operations, avoiding the transmission of entire decks and hands.
 * No patch can introduce data absent from the separately redacted after-state.
 */
const MAX_PATCH_OPS = 192;
const MAX_DEPTH = 12;
const keyPath = (base: string, key: string) => base + "/" + key.replace(/~/g, "~0").replace(/\//g, "~1");
function plain(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function createCompactMatchPatch(before: MatchState, after: MatchState): CompactMatchPatchOperation[] | null {
  if (before.id !== after.id || after.version !== before.version + 1) return null;
  const operations: CompactMatchPatchOperation[] = [];
  let exceeded = false;
  const visit = (oldValue: unknown, newValue: unknown, path: string, depth: number) => {
    if (exceeded || Object.is(oldValue, newValue)) return;
    if (depth >= MAX_DEPTH) {
      operations.push({ op: "replace", path: path as `/${string}`, value: newValue });
    } else if (Array.isArray(oldValue) && Array.isArray(newValue)) {
      if(oldValue.length===newValue.length) {
        for(let i=0;i<oldValue.length;i++)visit(oldValue[i],newValue[i],keyPath(path,String(i)),depth+1);
      } else {
        const same=(left:unknown,right:unknown)=>JSON.stringify(left)===JSON.stringify(right);
        let prefix=0;
        while(prefix<oldValue.length&&prefix<newValue.length&&same(oldValue[prefix],newValue[prefix]))prefix++;
        let suffix=0;
        while(suffix<oldValue.length-prefix&&suffix<newValue.length-prefix
          &&same(oldValue[oldValue.length-1-suffix],newValue[newValue.length-1-suffix]))suffix++;
        const edit:CompactMatchPatchOperation={op:"splice",path:path as `/${string}`,index:prefix,
          deleteCount:oldValue.length-prefix-suffix,items:newValue.slice(prefix,newValue.length-suffix)};
        const replacement:CompactMatchPatchOperation={op:"replace",path:path as `/${string}`,value:newValue};
        operations.push(edit.op==="splice"&&edit.items.length<=512&&JSON.stringify(edit).length<JSON.stringify(replacement).length?edit:replacement);
      }
    } else if (plain(oldValue) && plain(newValue)) {
      for (const key of Object.keys(oldValue)) if (!(key in newValue))
        operations.push({ op: "remove", path: keyPath(path, key) as `/${string}` });
      for (const [key, value] of Object.entries(newValue)) {
        const nextPath = keyPath(path, key);
        if (!(key in oldValue)) operations.push({ op: "replace", path: nextPath as `/${string}`, value });
        else visit(oldValue[key], value, nextPath, depth + 1);
        if (operations.length > MAX_PATCH_OPS) { exceeded = true; break; }
      }
    } else if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      operations.push({ op: "replace", path: path as `/${string}`, value: newValue });
    }
    if (operations.length > MAX_PATCH_OPS) exceeded = true;
  };
  visit(before, after, "", 0);
  return exceeded ? null : operations;
}

export function applyCompactMatchPatch(before: MatchState, baseVersion: number, version: number, patch: readonly CompactMatchPatchOperation[]): MatchState | null {
  if (before.version !== baseVersion || version !== baseVersion + 1 || !Array.isArray(patch) || patch.length > MAX_PATCH_OPS) return null;
  const result = structuredClone(before) as unknown as Record<string, unknown>;
  for (const operation of patch) {
    if (!operation || !["replace","remove","splice"].includes(operation.op) || typeof operation.path !== "string" || !operation.path.startsWith("/")) return null;
    const tokens = operation.path.slice(1).split("/").map((token:string) => token.replace(/~1/g,"/").replace(/~0/g,"~"));
    if (!tokens.length || tokens.some((token:string) => ["__proto__","prototype","constructor"].includes(token))) return null;
    let parent: unknown = result;
    for (const token of tokens.slice(0,-1)) {
      if (!parent || typeof parent !== "object" || !(token in parent)) return null;
      parent = (parent as Record<string, unknown>)[token];
    }
    const last = tokens[tokens.length-1];
    if (!parent || typeof parent !== "object") return null;
    if (Array.isArray(parent) && (!/^(0|[1-9][0-9]*)$/.test(last) || Number(last) >= parent.length)) return null;
    if (operation.op === "splice") {
      const target=(parent as Record<string,unknown>)[last];
      if(!Array.isArray(target)||!Number.isSafeInteger(operation.index)||operation.index<0
        ||!Number.isSafeInteger(operation.deleteCount)||operation.deleteCount<0
        ||operation.index>target.length||operation.deleteCount>target.length-operation.index
        ||!Array.isArray(operation.items)||operation.items.length>512)return null;
      target.splice(operation.index,operation.deleteCount,...structuredClone(operation.items));
    } else if (operation.op === "remove") {
      if (Array.isArray(parent) || !(last in parent)) return null;
      delete (parent as Record<string, unknown>)[last];
    } else {
      (parent as Record<string, unknown>)[last] = structuredClone(operation.value);
    }
  }
  return result.version === version && result.id === before.id ? result as unknown as MatchState : null;
}
