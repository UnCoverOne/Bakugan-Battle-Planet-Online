import type { CardChoices, GameCard, MatchState } from "./game";
import { evaluateNumberValue, type NumberValue } from "./rules/values";

/** Reuse the authoritative scalar evaluator for known state and legal candidate choices.
 * Missing future event/results use the evaluator's existing conservative fallback.
 * No additional search branches or match clones are created here.
 */
export function forecastNumberValue(match: MatchState | undefined, value: NumberValue, controllerId?: string, card?: GameCard, choices: CardChoices = {}, observerId = controllerId): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value.kind === "constant") return Number.isFinite(value.value) ? value.value : 0;
  if (!match || !controllerId) return 0;
  return evaluateNumberValue(match, value, {
    controllerId, forecastObserverId: observerId, sourceCardId: card?.id,
    sourceBakuganId: choices.sourceBakuganId, chooserId: controllerId, choices, moment: "resolve",
  });
}
