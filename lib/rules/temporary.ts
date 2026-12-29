import { combatants } from "../combatants";
import type { MatchState } from "../game";
import type { ContinuousModifier } from "./model";
import { ensureRulesState } from "./state";

type Attribute = "power" | "damage" | "FrostStrike" | "ShadowStrike" | "DoubleStrike";

/** Fixed adjustments only. Value expressions can use this without recursively
 * evaluating continuous abilities that depend on the same characteristic. */
export function temporaryAmount(state: MatchState, targetId: string, attribute: Attribute) {
  let total = 0;
  for (const modifier of state.rules?.modifiers ?? []) {
    if (modifier.layer === "temporary" && modifier.targetBakuganId === targetId
        && (modifier.stat ?? modifier.keyword) === attribute && typeof modifier.amount === "number") {
      total += modifier.amount;
    }
  }
  return total;
}

/** Replace one system adjustment without disturbing independent card effects. */
export function setTurnAdjustment(
  state: MatchState, targetId: string, attribute: Attribute, amount: number,
  reason = "temporary",
) {
  const owner = state.players.find(player => combatants(player).some(b => b.id === targetId));
  if (!owner) throw new Error("Missing Bakugan for turn adjustment.");
  const id = [targetId, reason, attribute].join(":");
  const rules = ensureRulesState(state);
  rules.modifiers = rules.modifiers.filter(modifier => modifier.id !== id);
  const modifier: ContinuousModifier = {
    id, source: { kind: "system", id: reason + "-" + attribute },
    controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: targetId,
    ...(attribute === "power" || attribute === "damage" ? {stat: attribute} : {keyword: attribute}),
    amount, layer: "temporary", duration: "turn", createdTurn: state.turn, sourceCategory: "temporary",
  };
  if (amount) rules.modifiers.push(modifier);
  return id;
}
