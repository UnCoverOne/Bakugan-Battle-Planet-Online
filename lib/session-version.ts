import { ConflictError } from "./server-errors";

export const MATCH_STATE_SCHEMA = 3 as const;
export const INCOMPATIBLE_SESSION = "This match was saved with a different game version and cannot be resumed. Start a new match. Your decks and results are unchanged.";

export function currentSession(value: unknown): value is Record<string,unknown> & { matchSchema: typeof MATCH_STATE_SCHEMA } {
  return !!value && typeof value === "object" && "matchSchema" in value && value.matchSchema === MATCH_STATE_SCHEMA;
}

export function requireCurrentSession(value: unknown) {
  if (!currentSession(value)) throw new ConflictError(INCOMPATIBLE_SESSION);
}
