import { canonicalJson } from "../engine/commands";
import { reduceMatch } from "../engine/reducer";
import { ENGINE_METADATA_KEY, EngineCommandError, type EngineBackedMatchState, type GameCommand } from "../engine/types";
import type { MatchState } from "../game";
import { withIsolatedTestRules, type IsolatedDefinitions } from "../rules/isolated-definitions";
import type { TestActor } from "./history";
import type { TestRecipe } from "./session";

export type TestPosition = { match: MatchState; clock: number };

export function testFault(match: MatchState) {
  return (match as EngineBackedMatchState)[ENGINE_METADATA_KEY]?.fault?.code;
}

/** Logical time follows engine gates. Skipping a renderer never skips its rule. */
export function testCommandTime({ match, clock }: TestPosition, command: GameCommand) {
  let at = clock + 1_000;
  if (command.type === "DRAW_TURN_CARD") at = Math.max(at, match.drawReadyAt ?? 0);
  if (command.type === "BEGIN_CORE_PLACEMENT") at = Math.max(at, match.startingPlayerRevealedAt ?? 0);
  if (command.type === "COMPLETE_COIN_FLIP") at = Math.max(at, match.pendingCoinFlip?.resolveAt ?? 0);
  if (command.type === "NEXT_TURN" && match.phase === "charge") at = Math.max(at, match.deadline);
  if (command.type === "RESOLVE_DEADLINE") at = Math.max(at, match.deadline + 1, match.startingPlayerRevealedAt ?? 0);
  if (!Number.isSafeInteger(at) || at > 1_900_000_000_000) throw Error("Test logical clock exceeds its limit.");
  return at;
}

export function executeTestTransition(
  parent: TestPosition, actor: TestActor, command: GameCommand, depth: number, recipe: TestRecipe,
  definitions: IsolatedDefinitions, clock = testCommandTime(parent, command),
) {
  const match = parent.match;
  const commandId = recipe.replay ? recipe.sessionId + ":" + depth : "test-step-" + depth;
  const actorId = actor === "system" ? actor : match.players[actor === "test-a" ? 0 : 1].id;
  const result = withIsolatedTestRules(recipe.sessionId, definitions, () => reduceMatch(match, {
    gameId: match.id, actorId, command, commandId, expectedVersion: match.version, issuedAt: clock,
    randomSeed: recipe.seed + ":" + commandId, requestHash: canonicalJson({ actor, command, clock }),
  }));
  if (!result.changed || result.duplicate) throw new EngineCommandError("NO_STATE_CHANGE", "Command did not advance the test.");
  return { ...result, clock };
}
