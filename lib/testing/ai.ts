import { canPassPriority, priorityWindow } from "../priority-eligibility";
import {legalCoreReturnCells,pendingCoreReturnsForPlayer} from "../coreReturns";
import {maximumHandSizeForPlayer} from "../rules/hand-limit";
import { chooseOpponentAiCommandWithMetrics } from "../opponentAi";
import { opponentAiCanAct } from "../opponentAiCanAct";
import { withDeterministicRuntime } from "../engine/runtime";
import type { GameCommand } from "../engine/types";
import { isCompletedSeriesResult, isSeriesIntermissionResult } from "../match-result-navigation";
import type { MatchState } from "../game";
import { withIsolatedTestRules, type IsolatedDefinitions } from "../rules/isolated-definitions";
import type { TestActor } from "./history";
import type { TestRecipe } from "./session";
import type { TestPosition } from "./transition";

export type TestSeat = Exclude<TestActor, "system">;
type Plan = ReturnType<typeof chooseOpponentAiCommandWithMetrics>;
export type TestAiInspection = {
  node: number;
  actor: TestSeat;
  player: string;
  ready: boolean;
  command: GameCommand | null;
  durationMs?: number;
  metrics?: Plan["metrics"];
  diagnostics?: Plan["diagnostics"];
  cards?: Record<string, string>;
};

export function testAiDecision(
  position: TestPosition, recipe: TestRecipe, definitions: IsolatedDefinitions, seat: TestSeat,
  diagnostics = false,
): Omit<TestAiInspection, "node"> {
  const { clock } = position;
  const match=structuredClone(position.match);
  const player = match.players[seat === "test-a" ? 0 : 1];
  const started = performance.now();
  const readyAt = match.phase === "draw" ? match.drawReadyAt : undefined;
  const decision = withIsolatedTestRules(recipe.sessionId, definitions, () =>
    withDeterministicRuntime({ now: Math.max(clock, readyAt ?? clock), randomSeed: recipe.seed + ":ai:" + match.version + ":" + seat }, () => {
      if (!ownsActiveDecision(match,player.id)||!opponentAiCanAct(match, player.id)) return { ready: false, command: null };
      const { command, metrics, diagnostics: selection } = chooseOpponentAiCommandWithMetrics(match, player.id, diagnostics);
      return {
        ready: true, command, ...(diagnostics ? { metrics, diagnostics: selection,
          cards: Object.fromEntries(player.hand.map(card => [card.id, card.displayName || card.name])),
        } : {}),
      };
    }),
  );
  return { actor: seat, player: player.name, ...decision, ...(diagnostics ? { durationMs: performance.now() - started } : {}) };
}

export type TestAiDecision = { actor: TestActor; command: GameCommand | null };

/** Shared deterministic policy. Never submit decisions for a manual seat. */
export function nextControlledTestDecision(position: TestPosition, recipe: TestRecipe, definitions: IsolatedDefinitions, enabled: readonly TestSeat[]): TestAiDecision | null {
  if (!Array.isArray(enabled) || enabled.length > 2 || enabled.some(seat => seat !== "test-a" && seat !== "test-b") || new Set(enabled).size !== enabled.length) throw Error("Invalid AI controllers.");
  if (!enabled.length || isCompletedSeriesResult(position.match)) return null;
  const automatic = automaticTestCommand(position.match);
  if (automatic) return automatic.actor === "system" || enabled.includes(automatic.actor) ? automatic : null;
  const { match } = position;
  const first: TestSeat = match.priority === match.players[1].id ? "test-b" : "test-a";
  const seats: TestSeat[] = [first, first === "test-a" ? "test-b" : "test-a"];
  for (const actor of seats) {
    if (!enabled.includes(actor)) continue;
    const plan = testAiDecision(position, recipe, definitions, actor);
    if (plan.command) return { actor, command: plan.command };
    if (plan.ready) return { actor, command: null };
  }
  return null;
}

export function nextSimulationDecision(position: TestPosition, recipe: TestRecipe, definitions: IsolatedDefinitions) {
  return nextControlledTestDecision(position, recipe, definitions, ["test-a", "test-b"]);
}

function ownsActiveDecision(match:MatchState,id:string){
  const choice=match.pendingChoice;
  if(choice)return !choice.answers[id]&&choice.schema.fields.some(field=>field.chooserId===id);
  const owner=match.pendingCoinFlip?.controllerId??match.triggerOrders.find(request=>!request.orderedIds)?.controllerId
    ??match.pendingEffectPlay?.controllerId;
  return !owner||owner===id;
}

/** Shared engine commands for non-AI match transitions. The planner owns
 * every tactical action, and unsupported lobby requirements remain visible. */
function automaticTestCommand(match: MatchState): { actor: TestActor; command: GameCommand } | null {
  const priority = match.players[1].id === match.priority ? "test-b" : "test-a";
  if (match.pendingChoice || match.pendingCoinFlip || match.triggerOrders.some(request => !request.orderedIds) || match.pendingEffectPlay) return null;
  if (match.phase === "startingPlayer") return { actor: "system", command: { type: "BEGIN_CORE_PLACEMENT" } };
  if (match.phase === "retract") {
    const next = pendingCoreReturnsForPlayer(match,match.priority)[0], cell = legalCoreReturnCells(match)[0];
    if (next) return cell ? {actor:priority,command:{type:"PLACE_CORE",coreId:next.core.id,cell}} : null;
    return {actor:priority,command:{type:"NEXT_TURN"}};
  }
  if (priorityWindow(match) === "batch-only" && canPassPriority(match, match.priority)) {
    return {actor:priority,command:{type:"PASS_PRIORITY"}};
  }
  if (match.phase === "charge" || (match.phase === "reset" && !match.batch.length)
    || (match.phase === "handLimit" && match.players.every(player=>player.hand.length<=maximumHandSizeForPlayer(match,player.id)))) {
    return { actor: priority, command: { type: "NEXT_TURN" } };
  }
  if (isSeriesIntermissionResult(match)) {
    const pending = match.players.findIndex(player => !match.resultAcknowledgedBy?.includes(player.id));
    if (pending >= 0) return { actor: pending === 0 ? "test-a" : "test-b", command: { type: "ACK_GAME_RESULT" } };
  }
  if (match.phase === "lobby" && match.gameNumber > 1 && !("ranked" in match && match.ranked)) {
    const pending = match.players.findIndex(player => !player.ready);
    return pending < 0
      ? { actor: "test-a", command: { type: "START_MATCH" } }
      : { actor: pending === 0 ? "test-a" : "test-b", command: { type: "SET_LOBBY_READY", ready: true } };
  }
  return null;
}

