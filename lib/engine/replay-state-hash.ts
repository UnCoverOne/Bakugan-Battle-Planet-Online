import { cloneMatch, type MatchState } from "../game";
import { ENGINE_METADATA_KEY, type EngineBackedMatchState } from "./types";

function canonicalStateForHash(state: MatchState) {
  const copy = cloneMatch(state) as EngineBackedMatchState;
  delete copy[ENGINE_METADATA_KEY];
  // Terminal summaries are derived presentation metadata, not battlefield state.
  delete copy.seriesEnd;
  delete copy.completedGames;
  // Online persistence deliberately prunes the legacy text log while replay
  // reconstruction replays the complete command journal. The log is an audit
  // surface, not battlefield state, so retention must not invalidate an
  // otherwise deterministic replay.
  copy.log = [];
  const ranked = (copy as MatchState & {
    ranked?: { stage?: string; settlement?: unknown };
  }).ranked;
  if (ranked) {
    // Rating settlement is account metadata written after the final gameplay
    // command. It is intentionally not part of deterministic match playback.
    delete ranked.settlement;
    if (copy.phase === "result" && Math.max(...Object.values(copy.series)) >= 2) {
      ranked.stage = "complete";
    }
  }
  for (const player of copy.players) {
    player.connected = true;
    player.lastSeen = 0;
  }
  return copy;
}

function stableJson(value: unknown): string {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

/** Portable integrity digest; compatibility, not cryptographic authentication. */
export function replayStateHash(state: MatchState): string {
  const input = stableJson(canonicalStateForHash(state));
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193) >>> 0;
    right = Math.imul(right ^ code, 0x85ebca6b) >>> 0;
  }
  return `${left.toString(16).padStart(8, "0")}${right.toString(16).padStart(8, "0")}`;
}
