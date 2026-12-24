import type { CardChoices, GameCard, MatchState } from "./game";
import {
  compileCardEffect,
  type RuleAction,
  type RuleInstruction,
  type RuleProgram,
} from "./rules/effects";
import { ruleConditionActive, incomingBakuganAttackDamageCap, prospectiveAttackDamage, evaluateBakuganCharacteristics } from "./rules/modifiers";
import { forecastNumberValue } from "./ai-rule-values";
import type { NumberValue } from "./rules/values";

export type AiCardActionEntry = {
  instruction: RuleInstruction;
  action: RuleAction;
  sourceText: string;
};

const NON_SUBSTANTIVE_ACTIONS = new Set<RuleAction["kind"]>([
  "choice",
  "trigger",
]);

const compiledProgramCache = new Map<string, RuleProgram>();

export function compiledAiCardProgram(card: GameCard, source = card.effect) {
  const key = `${card.catalogId}\u0000${card.name}\u0000${card.type}\u0000${card.effect}\u0000${source}`;
  const cached = compiledProgramCache.get(key);
  if (cached) return cached;
  const program = compileCardEffect(card, source);
  compiledProgramCache.set(key, program);
  return program;
}

function playerById(match: MatchState, playerId: string) {
  return match.players.find((player) => player.id === playerId);
}

function activeBakugan(match: MatchState, playerId: string) {
  const player = playerById(match, playerId);
  return player?.bakugan.find((bakugan) => bakugan.id === match.selected[playerId]);
}

export function aiConditionActive(
  match: MatchState,
  playerId: string,
  condition: Parameters<typeof ruleConditionActive>[2],
  choices: CardChoices = {},
) {
  const player = playerById(match, playerId);
  if (!player) return false;
  // Resolution-only optional selections such as Sync are not automatically
  // active during planning. Only project their gated effects after the AI has
  // actually selected the required card/option.
  if (condition?.kind === "selection-made") {
    const selected = choices[condition.choiceId];
    return Array.isArray(selected)
      ? selected.length > 0
      : selected !== undefined && selected !== null && selected !== false && selected !== "";
  }
  return ruleConditionActive(
    match,
    player,
    condition,
    activeBakugan(match, playerId),
    choices,
  );
}

export function isTemporaryCombatAction(action: RuleAction) {
  if (action.kind === "set-stat" || action.kind === "set-rule") return true;
  return (action.kind === "modify-stat" || action.kind === "modify-attack-damage" || action.kind === "grant-keyword" || action.kind === "ignore-armor-rating")
    && action.duration !== "while-source-active"
    && action.duration !== "next-card";
}

export function allLeafActions(action: RuleAction): RuleAction[] {
  if (action.kind === "conditional") {
    return [...action.whenTrue, ...(action.whenFalse ?? [])].flatMap(allLeafActions);
  }
  if (action.kind === "replacement") return action.replaceWith.flatMap(allLeafActions);
  if (action.kind === "sequence") return action.effects.flatMap(allLeafActions);
  return [action];
}

export function allInstructionLeafActions(instruction: RuleInstruction) {
  return instruction.actions.flatMap(allLeafActions);
}

function substantiveLeafActions(action: RuleAction): RuleAction[] {
  const nested = allLeafActions(action);
  return nested.filter((candidate) => !NON_SUBSTANTIVE_ACTIONS.has(candidate.kind));
}

export function cardLeafActions(card: GameCard, source = card.effect) {
  return compiledAiCardProgram(card, source).instructions
    .flatMap((instruction) => instruction.actions)
    .flatMap(substantiveLeafActions);
}

export function pureTemporaryCombatProgram(card: GameCard) {
  const substantive = cardLeafActions(card);
  return substantive.length > 0
    && substantive.some(isTemporaryCombatAction)
    && substantive.every(isTemporaryCombatAction);
}

function activeLeafActions(
  match: MatchState,
  playerId: string,
  action: RuleAction,
  choices: CardChoices,
): RuleAction[] {
  if (action.kind === "conditional") {
    const branch = aiConditionActive(match, playerId, action.condition, choices)
      ? action.whenTrue
      : action.whenFalse ?? [];
    return branch.flatMap((nested) => activeLeafActions(match, playerId, nested, choices));
  }
  if (action.kind === "replacement") {
    if (action.condition && !aiConditionActive(match, playerId, action.condition, choices)) return [];
    return action.replaceWith.flatMap((nested) => activeLeafActions(match, playerId, nested, choices));
  }
  if (action.kind === "sequence") {
    return action.effects.flatMap((nested) => activeLeafActions(match, playerId, nested, choices));
  }
  return [action];
}

type ActiveCardActionOptions = {
  /**
   * `play` excludes payloads belonging to future triggers, while still allowing
   * effects that trigger from the card's own play. `all` is useful for
   * long-horizon retention analysis.
   */
  execution?: "play" | "all";
  /** Compile a staged rule object's exact source text instead of the full card. */
  source?: string;
  /** Skip clauses that have already resolved on a suspended batch object. */
  startInstructionIndex?: number;
};

export function activeCardActionEntries(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices = {},
  options: ActiveCardActionOptions = {},
): AiCardActionEntry[] {
  const execution = options.execution ?? "play";
  const entries: AiCardActionEntry[] = [];
  const instructions = compiledAiCardProgram(card, options.source ?? card.effect).instructions;
  for (const instruction of instructions.slice(options.startInstructionIndex ?? 0)) {
    const condition = instruction.condition;
    if (condition.kind === "bakugan-stat-threshold") {
      const target = choices.targetBakuganId
        ? match.players.flatMap(player => player.bakugan).find(candidate => candidate.id === choices.targetBakuganId)
        : activeBakugan(match, playerId);
      const owner = target && match.players.find(player => player.bakugan.some(candidate => candidate.id === target.id));
      if (!target || !owner) continue;
      let projected = evaluateBakuganCharacteristics(match, target, owner)[condition.stat];
      for (const { action } of entries) {
        if (action.kind === "modify-stat" && action.stat === condition.stat) {
          const applies = action.scope === "all-bakugan"
            || (action.scope === "all-friendly" && owner.id === playerId)
            || (action.scope === "all-enemy" && owner.id !== playerId)
            || (!action.scope || action.scope === "target");
          if (applies) {
            const amount = forecastNumberValue(match, action.amount, playerId, card, choices, playerId);
            if (amount >= 0 || !evaluateBakuganCharacteristics(match, target, owner).shadowStrike) projected += amount;
          }
        } else if (action.kind === "set-stat" && action.stat === condition.stat) {
          projected = forecastNumberValue(match, action.value, playerId, card, choices, playerId);
        }
      }
      if (projected < condition.minimum) continue;
    } else if (!aiConditionActive(match, playerId, condition, choices)) continue;
    const leaves = instruction.actions.flatMap((action) => (
      activeLeafActions(match, playerId, action, choices)
    ));
    const triggers = leaves.filter((action): action is Extract<RuleAction, { kind: "trigger" }> => (
      action.kind === "trigger"
    ));
    if (execution === "play" && triggers.length) {
      const firesFromThisPlay = triggers.some((trigger) => (
        trigger.definition.event === "CARD_PLAYED"
        && trigger.definition.relationship === "controller"
      ));
      if (!firesFromThisPlay) continue;
    }
    for (const action of leaves) {
      if (NON_SUBSTANTIVE_ACTIONS.has(action.kind)) continue;
      entries.push({ instruction, action, sourceText: instruction.sourceText });
    }
  }
  return entries;
}

/** Marginal immediate damage utility, preserving raw stat value in damage-based Brawls. */
export function cappedDamageActionValue(action: RuleAction, match: MatchState, controllerId: string | undefined, choices: CardChoices, amount: number): number {
  if (!controllerId || match.victorByDamage) return amount;
  const targetOwner = choices.targetBakuganId
    ? match.players.find(player => player.bakugan.some(b => b.id === choices.targetBakuganId))
    : undefined;
  const attacker = targetOwner ?? (action.kind === "modify-stat" && action.scope === "all-enemy"
    ? match.players.find(player => player.id !== controllerId)
    : playerById(match, controllerId));
  if (!attacker) return amount;
  const defender = match.players.find(player => player.id !== attacker.id);
  if (!defender) return amount;
  const cap = incomingBakuganAttackDamageCap(match, defender.id);
  if (!Number.isFinite(cap)) return amount;
  const active = activeBakugan(match, attacker.id) ?? attacker.bakugan.find(b => b.open);
  if (!active) return amount;
  const raw = prospectiveAttackDamage(match, attacker, active, { ignoreIncomingCap: true });
  const multiplier = action.kind === "modify-stat" && evaluateBakuganCharacteristics(match, active, attacker).doubleStrike ? 2 : 1;
  const delta = amount * multiplier;
  return (Math.min(cap, Math.max(0, raw + delta)) - Math.min(cap, raw)) / multiplier;
}

export function estimateRuleActionValue(action: RuleAction, match: MatchState, controllerId?: string, card?: GameCard, choices: CardChoices = {}, observerId = controllerId): number {
  const numeric = (value: NumberValue) => forecastNumberValue(match, value, controllerId, card, choices, observerId);
  switch (action.kind) {
    case "modify-attack-damage": return (action.duration === "while-source-active" ? numeric(action.amount) : cappedDamageActionValue(action, match, controllerId, choices, numeric(action.amount))) * 0.9;
    case "modify-stat":
      return (action.stat === "damage" && action.duration !== "while-source-active" ? cappedDamageActionValue(action, match, controllerId, choices, numeric(action.amount)) : numeric(action.amount)) * (
        action.stat === "power" ? 0.012 : action.stat === "damage" ? 0.9 : 0.65
      );
    case "incoming-attack-damage-cap": {
      const enemy = match.players.find(player => player.id !== controllerId);
      if (!enemy) return 0;
      const existing = controllerId ? incomingBakuganAttackDamageCap(match, controllerId) : Infinity;
      const threat = Math.max(0, ...enemy.bakugan.map(b => prospectiveAttackDamage(match, enemy, b, { ignoreIncomingCap: true })));
      return Math.max(0, Math.min(existing, threat) - Math.min(action.maximum, threat)) * 0.9;
    }
    case "compare-revealed-deck-costs": {
      const own = match.players.find(player => player.id === controllerId);
      const enemy = match.players.find(player => player.id !== controllerId);
      if (!own?.deckCards.length || !enemy?.deckCards.length) return 0;
      // Use unordered remaining-deck cost distributions, never hidden top-card order.
      const histogram = (cards: GameCard[]) => {
        const counts = new Map<number, number>();
        for (const candidate of cards) {
          const cost = candidate.cost === "X" ? 0 : candidate.cost;
          counts.set(cost, (counts.get(cost) ?? 0) + 1);
        }
        return counts;
      };
      const ownCosts = histogram(own.deckCards);
      const enemyCosts = histogram(enemy.deckCards);
      let wins = 0;
      for (const [ownCost, ownCount] of ownCosts) {
        for (const [enemyCost, enemyCount] of enemyCosts) {
          if (ownCost > enemyCost) wins += ownCount * enemyCount;
        }
      }
      const probability = wins / (own.deckCards.length * enemy.deckCards.length);
      return probability * (action.reward === "draw" ? 2.4 : action.bonus * 0.012);
    }
    case "watch-turn-event": {
      if (!controllerId || !card || action.definition.event !== "CARD_PLAYED") return 0;
      const owner = match.players.find(player => action.definition.relationship === "opponent" ? player.id !== controllerId : player.id === controllerId);
      if (!owner) return 0;
      const payoff = compiledAiCardProgram(card).instructions.find(instruction => instruction.sourceText === action.effectText);
      if (!payoff || aiConditionActive(match, controllerId, payoff.condition, choices)) return 0;
      // Conservative public-state heuristic, not a peek at the opposing deck.
      let probability = 0.35;
      if (action.definition.cardType === "Flip") {
        const attacker = activeBakugan(match, controllerId);
        if (!attacker) return 0;
        const player = playerById(match, controllerId);
        if (!player) return 0;
        const frost = evaluateBakuganCharacteristics(match, attacker, player).frostStrike;
        const addedFrost = compiledAiCardProgram(card).instructions.flatMap(instruction => instruction.actions).filter((effect): effect is Extract<RuleAction, { kind: "modify-stat" }> => effect.kind === "modify-stat" && effect.stat === "frost").reduce((sum, effect) => sum + numeric(effect.amount), 0);
        probability = owner.energy <= 0 ? 0.05 : 0.45 / (1 + Math.max(0, frost + addedFrost) * 0.25);
      }
      return probability * payoff.actions.filter(effect => effect.kind !== "watch-turn-event").reduce((sum, effect) => sum + estimateRuleActionValue(effect, match, controllerId, card, choices, observerId), 0);
    }
    case "draw": return numeric(action.amount) * 2.4;
    case "discard": return -numeric(action.amount) * 1.4;
    case "energize": return numeric(action.amount) * 2;
    case "generate-energy": return numeric(action.amount) * 1.6;
    case "recharge-energy": return action.amount === "all" ? 4 : numeric(action.amount) * 1.6;
    case "grant-keyword": return action.keyword === "DoubleStrike" ? 4 : 2.5;
    case "move": return ["destroy", "control", "remove"].includes(action.verb)
      ? numeric(action.amount) * 3
      : 1.5;
    case "negate": return match.batch.length ? 5 : -3;
    case "search": return 3;
    case "copy": return 3.5;
    case "cost": return action.operation === "increase" ? -numeric(action.amount) : Math.max(1, numeric(action.amount));
    case "set-stat": return action.stat === "power" ? numeric(action.value) * 0.006 : numeric(action.value) * 0.45;
    case "set-rule": return 2;
    case "win-game": return 1_000;
    case "damage-to-hand": return 3;
    case "end-turn": return 4;
    case "shuffle-deck": return 0.5;
    case "reveal": return 0.8;
    case "reorder-deck": return 1.5;
    case "play": return 3;
    case "attack": return numeric(action.amount) * 0.9;
    case "reroll": return 0;
    case "continuous": return Math.abs(numeric(action.modifier.amount)) * 0.01;
    case "prevention": return action.amount == null ? 2 : numeric(action.amount);
    case "unsupported": return Number.NEGATIVE_INFINITY;
    default: return 0;
  }
}

function temporaryActionPotential(action: RuleAction, numeric: (value: NumberValue) => number): number {
  if (action.kind === "conditional") {
    const whenTrue = action.whenTrue.reduce(
      (sum, nested) => sum + temporaryActionPotential(nested, numeric),
      0,
    );
    const whenFalse = (action.whenFalse ?? []).reduce(
      (sum, nested) => sum + temporaryActionPotential(nested, numeric),
      0,
    );
    return Math.max(whenTrue, whenFalse);
  }
  if (action.kind === "replacement") {
    return action.replaceWith.reduce(
      (sum, nested) => sum + temporaryActionPotential(nested, numeric),
      0,
    );
  }
  if (action.kind === "sequence") {
    return action.effects.reduce(
      (sum, nested) => sum + temporaryActionPotential(nested, numeric),
      0,
    );
  }
  if (!isTemporaryCombatAction(action)) return 0;
  if (action.kind === "modify-attack-damage") return Math.abs(numeric(action.amount)) * 0.9;
  if (action.kind === "modify-stat") {
    return Math.abs(numeric(action.amount)) * (
      action.stat === "power" ? 0.012 : action.stat === "damage" ? 0.9 : 0.65
    );
  }
  if (action.kind === "grant-keyword") return action.keyword === "DoubleStrike" ? 4 : 2.5;
  if (action.kind === "ignore-armor-rating") return 2.5;
  if (action.kind === "set-stat") return action.stat === "power" ? 3 : 2.5;
  if (action.kind === "set-rule") return 2;
  return 0;
}

export function temporaryCombatPotential(card: GameCard, match?: MatchState, playerId?: string, choices: CardChoices = {}) {
  const numeric = (value: NumberValue) => forecastNumberValue(match, value, playerId, card, choices);
  try {
    const total = compiledAiCardProgram(card).instructions.reduce((sum, instruction) => (
      sum + instruction.actions.reduce(
        (instructionSum, action) => instructionSum + temporaryActionPotential(action, numeric),
        0,
      )
    ), 0);
    return Math.min(4.5, total);
  } catch {
    return 0;
  }
}

export function hasNonDeferrablePreRollTiming(sourceText: string) {
  return /(?:before|when) (?:you )?(?:select|roll)|select a Bakugan to roll|turn a BakuCore .*face up|during the Roll Step|before the Roll Step/i.test(sourceText);
}
