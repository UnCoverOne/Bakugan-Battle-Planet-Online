import { isCompletedSeriesResult } from "../match-result-navigation";
import { nextSimulationDecision } from "./ai";
import { testDraftRuntime } from "./draft-input";
import { normalizeTestCommand } from "./history";
import { createTestOpening } from "./opening";
import type { ReplayTestCheckpoint } from "./replay-checkpoint";
import type { TestRecipe } from "./session";
import { executeTestTransition, testFault } from "./transition";

import type { SimulationRun, SimulationOutcome } from "./simulation-model";

function message(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}

/** A run uses the production planner and the same reducer boundary as the
 * interactive journal. Failed decisions are measured and never auto-repaired. */
export function runSimulation(
  recipe: TestRecipe, seed: string, limit: number, checkpoint?: ReplayTestCheckpoint,
  onProgress?: (commands: number) => void,
): SimulationRun {
  const started = performance.now();
  const input = { ...recipe, seed };
  const runtime = testDraftRuntime(input.sessionId, input.drafts?.cards);
  const opening = createTestOpening(input, checkpoint, runtime);
  let position = { match: opening.match, clock: opening.clock };
  let commands = 0;
  const finish = (outcome: SimulationOutcome, detail?: string): SimulationRun => ({
    seed, outcome, commands, turns: position.match.turn, phase: position.match.phase,
    logicalMs: position.clock - opening.clock, durationMs: Math.round(performance.now() - started),
    ...(detail ? { detail } : {}),
  });
  for (;;) {
    const { match } = position, fault = testFault(match);
    if (fault) return finish("engine-fault", fault);
    if (isCompletedSeriesResult(match)) {
      const winner = match.seriesEnd ? match.seriesEnd.winnerId : match.winner;
      const outcome = winner === match.players[0].id ? "A" : winner === match.players[1].id ? "B" : "other-result";
      return finish(outcome, match.resultReason);
    }
    if (commands === limit) return finish("command-limit");
    let decision: ReturnType<typeof nextSimulationDecision>;
    try {
      decision = nextSimulationDecision(position, input, runtime.definitions);
    } catch (error) {
      return finish("decision-failed", message(error));
    }
    if (!decision) return finish("stalled", "No player or automatic step could act.");
    if (!decision.command) return finish("decision-failed", decision.actor + " did not return a command.");
    try {
      const command = normalizeTestCommand(decision.command, decision.actor);
      const next = executeTestTransition(position, decision.actor, command, commands + 1, input, runtime.definitions);
      position = { match: next.state, clock: next.clock };
      commands++;
    } catch (error) {
      return finish("illegal-command", decision.command.type + " · " + message(error));
    }
    if (commands % 10 === 0) onProgress?.(commands);
  }
}
