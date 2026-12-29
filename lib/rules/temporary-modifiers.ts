import type {MatchState, PendingEffect} from "../game";
import type {RuleAction} from "./effects";
import type {ContinuousModifier, RulesCardId} from "./model";
import {ensureRulesState} from "./state";

export function recordTemporaryCardStatModifier(
  state: MatchState,
  pending: PendingEffect,
  action: Extract<RuleAction, { kind: "modify-stat" }>,
  targetBakuganId: string,
  amount: number,
  instructionIndex: number,
  actionIndex: number,
) {
  if(amount<0&&(action.stat==="power"||action.stat==="damage")){
    const target=state.players.find(p=>p.bakugan.some(b=>b.id===targetBakuganId)||p.temporaryCombatant?.id===targetBakuganId);
    if(target)for(const opponent of state.players.filter(p=>p.id!==target.id))for(const hero of opponent.heroes)if(/when an effect would reduce an enemy's \[B\] or \[Damage\], it is reduced by double that amount/i.test(hero.effect.replace(/\s+/g," ")))amount*=2;
  }
  const rules = ensureRulesState(state);
  // Paid repeats share the instruction cursor but grant independent effects.
  const key = `${pending.id}:stat:${instructionIndex}:${actionIndex}:${targetBakuganId}:${action.stat}`;
  let id = key;
  for (let occurrence = 2; rules.modifiers.some(item => item.id === id); occurrence++) {
    id = `${key}:${occurrence}`;
  }
  const base = {
    id,
    source: {
      kind: "card" as const,
      instanceId: pending.sourceId ?? pending.card.id,
      catalogId: pending.card.catalogId as RulesCardId,
    },
    controllerId: pending.controllerId,
    target: "chosen-bakugan" as const,
    targetBakuganId,
    amount,
    layer: "temporary" as const,
    duration: "turn" as const,
    condition: action.condition,
    createdTurn: state.turn,
    sourceCategory: "card" as const,
  };
  const modifier: ContinuousModifier = action.stat === "frost"
    ? { ...base, keyword: "FrostStrike" }
    : { ...base, stat: action.stat };
  rules.modifiers.push(modifier);
}
