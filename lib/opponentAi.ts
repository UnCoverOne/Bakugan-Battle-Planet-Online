import {combatants,combatantsOrEmpty} from "./combatants";
import {currentEnergyCapacity} from "./rules/costs";
import { setTurnAdjustment } from "./rules/temporary";
import {
  CENTER_CELL,
  HEX_CELLS,
  cloneMatch,
  completeCoinFlip,
  legalPlacementCells,
  passPriority,
  placeCore,
  playerCanActivateIntrinsicReroll,
  recordCardPlayedForTurn,
  rotationPhaseOpenCell,
  submitCardChoice,
  totalDamage,
  totalPower,
  type CardChoices,
  type GameCard,
  type MatchState,
} from "./game";
import { bestAiRerollOpportunity, bestAiRollTarget, type AiRollForecast } from "./aiRollForecast";
import { playCardWithAutoEnergy } from "./cardPayment";
import { drawPendingCard, playerCanResolvePendingDraw } from "./drawQueue";
import { evaluateBakuganCharacteristics } from "./rules/modifiers";
import { activeUnchargedEnergyIds } from "./rules/costs";
import {
  advanceOpponentAi as advanceBaseOpponentAi,
  chooseOpponentAiCommand as chooseBaseOpponentAiCommand,
  chooseCardChoices as chooseBaseCardChoices,
  evaluatePlayableCard,
  handCardRetentionValue,
  opponentAiActiveCardEntries,
  opponentAiCardPaymentState,
} from "./opponentAiBase";
import { playerCanSelectRollTarget, selectRollTarget } from "./rolling";
import {
  activeCardActionEntries,
  cardLeafActions,
  estimateRuleActionValue,
  hasNonDeferrablePreRollTiming,
  isTemporaryCombatAction,
} from "./aiCardSemantics";
import type { RuleAction, RuleInstruction } from "./rules/effects";
import type { NumberValue } from "./rules/values";
import { forecastNumberValue } from "./ai-rule-values";
import { buildChoiceSchema } from "./rules/choices";
import { ruleDefinitionForCard } from "./rules/catalogue";
import { playsFreeWhenRevealedFromHand } from "./aiHandReveal";
import type { GameCommand } from "./engine/types";
import {
  memoOpponentAiDecision,
  opponentAiChoicesKey,
  runOpponentAiDecision,
  takeOpponentAiOptionalWork,
  type OpponentAiPlannerMetrics,
} from "./opponentAiDecisionCache";

export { chooseCardChoices } from "./opponentAiBase";
export { opponentAiCanAct } from "./opponentAiCanAct";

type HexCell = (typeof HEX_CELLS)[number];
type CombatStat = "power" | "damage";

type CombatProjection = {
  playerParticipates: boolean;
  opponentParticipates: boolean;
  currentWin: boolean;
  projectedWin: boolean;
  decidingStat: CombatStat;
  projectedGap: number;
  usefulPostVictoryEffect: boolean;
};

type NextCardCostModifier = {
  reduction: number;
  free: boolean;
};

type TacticalRerollCard = {
  card: GameCard;
  choices: CardChoices;
  cost: number;
  netValue: number;
};

type AiContinuationLine = {
  setupCard: GameCard;
  setupChoices: CardChoices;
  followUpCard: GameCard;
  followUpChoices: CardChoices;
  score: number;
};

/** Optional, failure-only trace of the *actual* combat-policy selection path. */
type RollCandidate = Pick<AiRollForecast,"value"|"openProbability"|"coreProbability"|"combatWinProbability"> & {cell:string};
type CombatPolicyTrace = {
  path?: "tactical-reroll" | "sync-reveal" | "setup-continuation" | "base" | "roll-target";
  rollTargets?:RollCandidate[];
  suppressedCardIds?: string[];
};

type OpponentAiSelectionDiagnostics = {
  rollTargets?:RollCandidate[];
  path: NonNullable<CombatPolicyTrace["path"]>;
  suppressedCardIds: string[];
  forecastHandCardIds: string[];
  beforeFilter: Array<{ cardId: string; score: number | null; paymentCost: number | null; error?:string }>;
  afterFilter: Array<{ cardId: string; score: number | null; paymentCost: number | null; error?:string }>;
  confidenceMargin: number;
};

function playerById(match: MatchState, playerId: string) {
  return match.players.find((player) => player.id === playerId);
}

function cachedAiRerollOpportunity(match: MatchState, playerId: string) {
  return memoOpponentAiDecision(
    match,
    "reroll-opportunity",
    playerId,
    () => bestAiRerollOpportunity(match, playerId),
  );
}

function opponentOf(match: MatchState, playerId: string) {
  return match.players.find((player) => player.id !== playerId);
}

function activeBakugan(match: MatchState, playerId: string) {
  const player = playerById(match, playerId);
  return combatantsOrEmpty(player).find((bakugan) => bakugan.id === match.selected[playerId]);
}

function participatesInBrawl(match: MatchState, playerId: string) {
  const active = activeBakugan(match, playerId);
  const roll = match.rolls[playerId];
  if (!active || roll?.result === "miss-closed") return false;
  return active.open || Boolean(roll);
}

function actionTargetsEnemy(
  match: MatchState,
  playerId: string,
  choices: CardChoices,
  action: RuleAction,
  sourceText: string,
) {
  if (action.kind === "modify-stat" && action.scope === "all-enemy") return true;
  const targetId = choices.targetBakuganId;
  if (targetId) {
    return Boolean(opponentOf(match, playerId)?.bakugan.some((bakugan) => bakugan.id === targetId));
  }
  return /enemy|opposing|opponent(?:'s)?|non-\[[a-z]+\]/i.test(sourceText);
}

function cardHasOptionalSelfReroll(card: GameCard) {
  try {
    return cardLeafActions(card).some((action) => (
      action.kind === "reroll"
      && action.target === "controller"
      && !action.mandatory
    ));
  } catch {
    return false;
  }
}

function shouldReserveOptionalRerollCard(match: MatchState, card: GameCard) {
  if (match.phase !== "preRoll") return false;
  if (hasNonDeferrablePreRollTiming(card.effect)) return false;
  // An optional self-Reroll has no value until the first roll has resolved.
  // Hold the complete card so mixed programs (for example, attack + Reroll)
  // cannot spend their immediate clause while throwing away the later option.
  return cardHasOptionalSelfReroll(card);
}

function sourceHasPrintedIntrinsicReroll(match: MatchState, playerId: string) {
  const bakugan = activeBakugan(match, playerId);
  const roll = match.rolls[playerId];
  if (!bakugan || roll?.result !== "miss-closed") return false;
  const source = bakugan.evoStack.at(-1) ?? bakugan.character;
  if (!(["Character", "Evo"] as const).includes(source.type as "Character" | "Evo")) return false;
  if (!source.mechanics.some((mechanic) => mechanic.toLowerCase() === "reroll")) return false;
  return /\byou may Reroll(?: this)? (?:once each turn|any time) if you miss a Roll with it\b/i.test(source.effect)
    || /\bif you miss a Roll with (?:this|it)[^.]*,? you may Reroll (?:this|it)\b/i.test(source.effect);
}

function effectContainsReroll(match: MatchState, effectId: string) {
  const effect = match.batch.find((candidate) => candidate.id === effectId);
  if (!effect) return false;
  try {
    return cardLeafActions(effect.card, effect.effect ?? effect.card.effect)
      .some((action) => action.kind === "reroll");
  } catch {
    return false;
  }
}

function playerHasRerollInFlight(match: MatchState, playerId: string) {
  if (match.pendingReroll?.playerId === playerId) return true;
  return match.batch.some((effect) => (
    effect.controllerId === playerId
    && !effect.negated
    && effectContainsReroll(match, effect.id)
  ));
}

function shouldWaitForRerollOutcome(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  if (!playerHasRerollInFlight(match, playerId)) return false;
  try {
    return cardLeafActions(card).some((action) => action.kind === "reroll");
  } catch {
    return false;
  }
}

function rerollTransitionAuthorized(
  input: MatchState,
  next: MatchState,
  playerId: string,
) {
  if (input.phase === "reroll" || next.phase !== "reroll") return true;
  const pending = next.pendingReroll;
  if (!pending) return false;
  if (pending.sourceEffectId) return effectContainsReroll(next, pending.sourceEffectId);
  return pending.playerId === playerId
    && playerCanActivateIntrinsicReroll(input, playerId)
    && sourceHasPrintedIntrinsicReroll(input, playerId);
}

function validateAiTransition(
  input: MatchState,
  next: MatchState | null,
  playerId: string,
) {
  if (!next || rerollTransitionAuthorized(input, next, playerId)) return next;
  // A bare miss is not permission to Reroll. Reject any speculative transition
  // that is not backed by a resolving Reroll action or a printed intrinsic
  // ability, and take the normal priority pass instead.
  const passed = passPriority(input, playerId);
  return rerollTransitionAuthorized(input, passed, playerId) ? passed : null;
}

function bakuganHasShadowStrike(match: MatchState, bakuganId: string) {
  const owner = match.players.find((player) => player.bakugan.some((candidate) => candidate.id === bakuganId));
  const bakugan = combatantsOrEmpty(owner).find((candidate) => candidate.id === bakuganId);
  return Boolean(owner && bakugan
    && evaluateBakuganCharacteristics(match, bakugan, owner).shadowStrike);
}

function activeTargetBakugan(match: MatchState, playerId: string, targetsEnemy: boolean) {
  const targetPlayer = targetsEnemy ? opponentOf(match, playerId) : playerById(match, playerId);
  if (!targetPlayer) return undefined;
  return combatants(targetPlayer).find((bakugan) => bakugan.id === match.selected[targetPlayer.id])
    ?? combatants(targetPlayer).find((bakugan) => bakugan.open)
    ?? targetPlayer.bakugan[0];
}

function projectShadowStrikeGain(
  match: MatchState,
  controllerId: string,
  perspectiveId: string,
  targetsEnemy: boolean,
  power: { own: number; enemy: number },
  damage: { own: number; enemy: number },
) {
  const targetPlayer = targetsEnemy
    ? opponentOf(match, controllerId)
    : playerById(match, controllerId);
  const target = activeTargetBakugan(match, controllerId, targetsEnemy);
  if (!targetPlayer || !target) return;
  const projected = cloneMatch(match);
  setTurnAdjustment(projected, target.id, "ShadowStrike", 1, "forecast");
  if (targetPlayer.id === perspectiveId) {
    power.own = totalPower(projected, targetPlayer.id);
    damage.own = totalDamage(projected, targetPlayer.id);
  } else {
    power.enemy = totalPower(projected, targetPlayer.id);
    damage.enemy = totalDamage(projected, targetPlayer.id);
  }
}

function applyProjectedAction(
  match: MatchState,
  controllerId: string,
  perspectiveId: string,
  choices: CardChoices,
  instruction: RuleInstruction,
  action: RuleAction,
  power: { own: number; enemy: number },
  damage: { own: number; enemy: number },
  deciding: { stat: CombatStat },
  numeric: (value: NumberValue) => number,
) {
  const targetsEnemy = actionTargetsEnemy(
    match,
    controllerId,
    choices,
    action,
    instruction.sourceText,
  );
  const targetPlayer = targetsEnemy
    ? opponentOf(match, controllerId)
    : playerById(match, controllerId);
  const targetsPerspective = targetPlayer?.id === perspectiveId;
  // A targeted modifier on a benched Bakugan does not change the active
  // combatant's B-Power or Damage Rating. Preserve legal off-Brawl targets
  // without crediting them with a phantom swing in the current Brawl.
  if ((action.kind === "modify-stat" || action.kind === "set-stat")
    && (action.kind !== "modify-stat" || action.scope !== "all-enemy")
    && choices.targetBakuganId
    && targetPlayer
    && match.selected[targetPlayer.id] !== choices.targetBakuganId) return;
  if (action.kind === "modify-stat") {
    const target = activeTargetBakugan(match, controllerId, targetsEnemy);
    const prevented = numeric(action.amount) < 0
      && (action.stat === "power" || action.stat === "damage")
      && Boolean(target && bakuganHasShadowStrike(match, target.id));
    if (prevented) return;
    if (action.stat === "power") {
      if (targetsPerspective) power.own += numeric(action.amount);
      else power.enemy += numeric(action.amount);
    } else if (action.stat === "damage") {
      if (targetsPerspective) damage.own += numeric(action.amount);
      else damage.enemy += numeric(action.amount);
    }
    return;
  }
  if (action.kind === "set-stat") {
    const target = activeTargetBakugan(match, controllerId, targetsEnemy);
    const current = action.stat === "power"
      ? (targetsPerspective ? power.own : power.enemy)
      : (targetsPerspective ? damage.own : damage.enemy);
    if (numeric(action.value) < current && target && bakuganHasShadowStrike(match, target.id)) return;
    if (action.stat === "power") {
      if (targetsPerspective) power.own = numeric(action.value);
      else power.enemy = numeric(action.value);
    } else {
      if (targetsPerspective) damage.own = numeric(action.value);
      else damage.enemy = numeric(action.value);
    }
    return;
  }
  if (action.kind === "set-rule" && action.rule === "victor-stat") {
    deciding.stat = action.value;
    return;
  }
  if (action.kind === "grant-keyword" && action.keyword === "ShadowStrike") {
    projectShadowStrikeGain(
      match,
      controllerId,
      perspectiveId,
      targetsEnemy,
      power,
      damage,
    );
  }
}

type ProjectedCombatState = {
  power: { own: number; enemy: number };
  damage: { own: number; enemy: number };
  deciding: { stat: CombatStat };
};

function pendingEffectChoices(
  effect: MatchState["batch"][number],
) {
  const through = effect.instructionIndex ?? 0;
  const resolved = Object.entries(effect.resolvedChoices ?? {})
    .filter(([index]) => Number(index) <= through)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, choices]) => choices);
  return Object.assign({}, effect.choices, ...resolved) as CardChoices;
}

function applyProjectedCard(
  match: MatchState,
  perspectiveId: string,
  controllerId: string,
  card: GameCard,
  choices: CardChoices,
  combat: ProjectedCombatState,
  options: {
    execution: "play" | "all";
    source?: string;
    startInstructionIndex?: number;
    candidate?: boolean;
  },
) {
  const resolving = cloneMatch(match);
  if (options.candidate) {
    const controller = playerById(resolving, controllerId);
    if (controller) recordCardPlayedForTurn(controller, card, resolving.turn);
  }
  const numeric = (value: NumberValue) => forecastNumberValue(resolving, value, controllerId, card, choices, perspectiveId);
  let usefulPostVictoryEffect = false;
  for (const { instruction, action } of activeCardActionEntries(
    resolving,
    controllerId,
    card,
    choices,
    options,
  )) {
    if (!isTemporaryCombatAction(action)) continue;
    const targetsEnemy = actionTargetsEnemy(
      match,
      controllerId,
      choices,
      action,
      instruction.sourceText,
    );
    if (
      options.candidate
      && controllerId === perspectiveId
      && !targetsEnemy
      && (
        (action.kind === "modify-stat" && action.stat === "damage" && numeric(action.amount) > 0)
        || (action.kind === "set-stat" && action.stat === "damage" && numeric(action.value) > combat.damage.own)
        || (action.kind === "grant-keyword"
          && (action.keyword === "DoubleStrike" || action.keyword === "FrostStrike"))
      )
    ) usefulPostVictoryEffect = true;
    applyProjectedAction(
      match,
      controllerId,
      perspectiveId,
      choices,
      instruction,
      action,
      combat.power,
      combat.damage,
      combat.deciding,
      numeric,
    );
  }
  return usefulPostVictoryEffect;
}

function projectCombatAfterBatch(
  match: MatchState,
  playerId: string,
  candidate?: { card: GameCard; choices: CardChoices },
  revealedFollowUp?: { card: GameCard; choices: CardChoices },
) {
  const candidateKey = [
    candidate ? `${candidate.card.id}:${opponentAiChoicesKey(candidate.choices)}` : "baseline",
    revealedFollowUp ? `${revealedFollowUp.card.id}:${opponentAiChoicesKey(revealedFollowUp.choices)}` : "",
  ].join(":");
  return memoOpponentAiDecision(
    match,
    "batch-projection",
    `${playerId}:${candidateKey}`,
    () => {
      const opponent = opponentOf(match, playerId);
  const combat: ProjectedCombatState = {
    power: {
      own: totalPower(match, playerId),
      enemy: opponent ? totalPower(match, opponent.id) : 0,
    },
    damage: {
      own: totalDamage(match, playerId),
      enemy: opponent ? totalDamage(match, opponent.id) : 0,
    },
    deciding: { stat: match.victorByDamage ? "damage" : "power" },
  };
  let usefulPostVictoryEffect = false;

  // A newly played card becomes the top batch object, so it resolves before
  // every object that was already staged. Existing objects resolve newest-first.
  if (candidate) {
    usefulPostVictoryEffect = applyProjectedCard(
      match,
      playerId,
      playerId,
      candidate.card,
      candidate.choices,
      combat,
      { execution: "play", candidate: true },
    );
  }
  // A Sync reveal can trigger a second, effect-originated free card play.
  if (revealedFollowUp) {
    usefulPostVictoryEffect = applyProjectedCard(
      match,
      playerId,
      playerId,
      revealedFollowUp.card,
      revealedFollowUp.choices,
      combat,
      { execution: "play", candidate: true },
    ) || usefulPostVictoryEffect;
  }
  for (const effect of [...match.batch].reverse()) {
    if (effect.negated) continue;
    applyProjectedCard(
      match,
      playerId,
      effect.controllerId,
      effect.card,
      pendingEffectChoices(effect),
      combat,
      {
        execution: effect.kind === "trigger" ? "all" : "play",
        source: effect.effect ?? effect.card.effect,
        startInstructionIndex: effect.instructionIndex ?? 0,
      },
    );
  }
      const gap = combat.deciding.stat === "power"
        ? combat.power.own - combat.power.enemy
        : combat.damage.own - combat.damage.enemy;
      return { combat, gap, usefulPostVictoryEffect };
    },
  );
}

function projectedCombatOutcome(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
): CombatProjection {
  const opponent = opponentOf(match, playerId);
  const playerParticipates = participatesInBrawl(match, playerId);
  const opponentParticipates = Boolean(opponent && participatesInBrawl(match, opponent.id));
  const current = projectCombatAfterBatch(match, playerId);
  const projected = projectCombatAfterBatch(match, playerId, { card, choices });
  const currentWin = playerParticipates
    && (!opponentParticipates || current.gap > 0);
  const projectedWin = playerParticipates
    && (!opponentParticipates || projected.gap > 0);
  return {
    playerParticipates,
    opponentParticipates,
    currentWin,
    projectedWin,
    decidingStat: projected.combat.deciding.stat,
    projectedGap: projected.gap,
    usefulPostVictoryEffect: projected.usefulPostVictoryEffect,
  };
}

function activeCandidateEntries(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
) {
  return opponentAiActiveCardEntries(match, playerId, card, choices);
}

function independentActionValue(
  match: MatchState,
  playerId: string,
  action: RuleAction,
  card: GameCard,
  choices: CardChoices,
) {
  const numeric = (value: NumberValue) => forecastNumberValue(match, value, playerId, card, choices);
  const player = playerById(match, playerId);
  if (!player) return 0;
  if (action.kind === "draw") {
    return Math.min(numeric(action.amount), player.deckCards.length) * 2.4;
  }
  if (action.kind === "search") return player.deckCards.length ? 3 : 0;
  if (action.kind === "reveal") return player.deckCards.length ? 0.8 : 0;
  if (action.kind === "recharge-energy") {
    const uncharged = activeUnchargedEnergyIds(player).length;
    const amount = action.amount === "all" ? uncharged : Math.min(uncharged, numeric(action.amount));
    return amount * 1.6;
  }
  if (action.kind === "reroll") {
    if (match.phase !== "power") return 0;
    const targetId = action.target === "opponent" ? opponentOf(match, playerId)?.id : playerId;
    const roll = targetId ? match.rolls[targetId] : undefined;
    if (!roll) return 0;
    if (action.target === "controller") {
      return roll.result === "miss-closed" ? 6 : roll.result === "open-no-core" ? 2.5 : 0;
    }
    return roll.result === "miss-closed" ? 0 : 2.5;
  }
  if (action.kind === "play") {
    if (action.source === "hand") return player.hand.length ? 3 : 0;
    if (action.source === "discard") return player.discard.some((candidate) => !action.cardMechanic || candidate.mechanics.some((mechanic) => mechanic.toLowerCase() === action.cardMechanic!.toLowerCase())) ? 3 : 0;
    if (action.source === "revealed-deck") return player.revealedDeckCardId ? 3 : 0;
    return 3;
  }
  return Math.max(0, estimateRuleActionValue(action, match, playerId, card, choices));
}

function candidateIndependentValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices = chooseBaseCardChoices(match, playerId, card),
) {
  return activeCandidateEntries(match, playerId, card, choices)
    .filter(({ action }) => !isTemporaryCombatAction(action))
    .reduce((sum, { action }) => sum + independentActionValue(match, playerId, action, card, choices), 0);
}

function nextCardCostModifier(match: MatchState, playerId: string, card: GameCard, choices: CardChoices = {}): NextCardCostModifier | undefined {
  try {
    let reduction = 0;
    let free = false;
    for (const action of cardLeafActions(card)) {
      if (action.kind !== "cost" || action.duration !== "next-card") continue;
      if (action.operation === "free") free = true;
      else if (action.operation === "reduce") reduction += Math.max(0, forecastNumberValue(match, action.amount, playerId, card, choices));
    }
    return free || reduction > 0 ? { reduction, free } : undefined;
  } catch {
    return undefined;
  }
}

function candidateNonSetupIndependentValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
) {
  return activeCandidateEntries(match, playerId, card, choices)
    .filter(({ action }) => !isTemporaryCombatAction(action))
    .filter(({ action }) => action.kind !== "reroll")
    .filter(({ action }) => !(
      action.kind === "cost" && action.duration === "next-card"
    ))
    .reduce((sum, { action }) => sum + independentActionValue(match, playerId, action, card, choices), 0);
}

function nextCardSetupHeuristicValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
) {
  return activeCandidateEntries(match, playerId, card, choices)
    .filter(({ action }) => action.kind === "cost" && action.duration === "next-card")
    .reduce((sum, { action }) => sum + independentActionValue(match, playerId, action, card, choices), 0);
}

function bestNextCardContinuation(
  match: MatchState,
  playerId: string,
  sourceCard: GameCard,
): AiContinuationLine | undefined {
  return memoOpponentAiDecision(
    match,
    "continuation-line",
    `${playerId}:${sourceCard.id}`,
    () => {
      const modifier = nextCardCostModifier(match, playerId, sourceCard);
  const player = playerById(match, playerId);
  if (!modifier || !player) return undefined;

  const setupEvaluation = evaluatePlayableCard(match, playerId, sourceCard);
  if (!setupEvaluation) return undefined;
  const remainingCapacity = Math.max(
    0,
    currentEnergyCapacity(match, playerId) - setupEvaluation.payment.cost,
  );

  // Project only the durable state needed by the next independent play. The
  // reroll portion is already expected-valued by the normal card evaluator;
  // the continuation state carries the authoritative next-card cost modifier.
  const afterSetup = cloneMatch(match);
  const afterPlayer = playerById(afterSetup, playerId);
  if (!afterPlayer) return undefined;
  afterPlayer.hand = afterPlayer.hand.filter((candidate) => candidate.id !== sourceCard.id);
  afterSetup.nextCardCostReduction[playerId] = modifier.free
    ? 999
    : Math.max(0, modifier.reduction);
  if (afterSetup.rules) {
    afterSetup.rules.costModifiers = afterSetup.rules.costModifiers.filter(
      (entry) => !(entry.controllerId === playerId && entry.duration === "next-card"),
    );
  }

  // Remove the generic "future discount" points from the setup card. The
  // concrete follow-up below now supplies that value using the same evaluator
  // that will be used when the AI really receives priority again.
  const setupIntrinsicScore = setupEvaluation.score
    - nextCardSetupHeuristicValue(
      match,
      playerId,
      sourceCard,
      setupEvaluation.choices,
    );

  let best: AiContinuationLine | undefined;
  for (const followUpCard of afterPlayer.hand) {
    if (!takeOpponentAiOptionalWork("continuation-follow-up")) break;
    // Depth is deliberately bounded at two meaningful plays. Chaining another
    // setup card belongs to a future decision rather than recursively growing
    // the search tree.
    if (nextCardCostModifier(afterSetup, playerId, followUpCard)) continue;
    const followUp = evaluatePlayableCard(afterSetup, playerId, followUpCard);
    if (!followUp || followUp.payment.cost > remainingCapacity) continue;
    if (shouldSuppressTemporaryCombatCard(afterSetup, playerId, followUpCard)) continue;
    if (shouldSuppressUnnecessaryVictorStatSwitch(afterSetup, playerId, followUpCard)) continue;
    if (shouldReserveOptionalRerollCard(afterSetup, followUpCard)) continue;
    if (shouldReservePostBrawlOptionalRerollCard(afterSetup, playerId, followUpCard)) continue;

    const score = setupIntrinsicScore + followUp.score;
    if (!best || score > best.score) {
      best = {
        setupCard: sourceCard,
        setupChoices: setupEvaluation.choices,
        followUpCard,
        followUpChoices: followUp.choices,
        score,
      };
    }
      }
      return best;
    },
  );
}

function shouldReserveNextCardSetupCard(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  if (match.phase !== "power") return false;
  const modifier = nextCardCostModifier(match, playerId, card);
  if (!modifier) return false;

  let choices: CardChoices;
  try {
    choices = chooseBaseCardChoices(match, playerId, card);
  } catch {
    return false;
  }
  const payment = opponentAiCardPaymentState(match, playerId, card, choices);
  if (!payment || payment.kind === "insufficient") return false;
  const entries = activeCandidateEntries(match, playerId, card, choices);
  const hasSelfReroll = entries.some(({ action }) => (
    action.kind === "reroll" && action.target === "controller"
  ));
  const opportunity = hasSelfReroll ? cachedAiRerollOpportunity(match, playerId) : undefined;
  const rerollHasImmediateCombatPurpose = Boolean(opportunity
    && opportunity.utilityGain - payment.cost * 0.9 >= 2.5);
  if (rerollHasImmediateCombatPurpose) return false;

  // Independent value can still justify a setup card on its own. Otherwise
  // require a concrete depth-2 continuation that clears the normal play bar.
  if (candidateNonSetupIndependentValue(match, playerId, card, choices) >= 1.5) {
    return false;
  }
  return (bestNextCardContinuation(match, playerId, card)?.score ?? Number.NEGATIVE_INFINITY) < 0.75;
}

function bestSetupContinuationLine(
  match: MatchState,
  playerId: string,
) {
  if (match.phase !== "power") return undefined;
  const player = playerById(match, playerId);
  if (!player) return undefined;
  const setupCards = player.hand.filter((card) => Boolean(nextCardCostModifier(match, playerId, card)));
  if (!setupCards.length) return undefined;

  const bestSingleScore = Math.max(
    0.75,
    ...player.hand
      .filter((card) => !nextCardCostModifier(match, playerId, card))
      .map((card) => evaluatePlayableCard(match, playerId, card)?.score ?? Number.NEGATIVE_INFINITY),
  );
  return setupCards
    .map((card) => bestNextCardContinuation(match, playerId, card))
    .filter((line): line is AiContinuationLine => Boolean(line))
    .filter((line) => line.score > bestSingleScore + 0.15)
    .sort((left, right) => (
      right.score - left.score
      || left.setupCard.id.localeCompare(right.setupCard.id)
    ))[0];
}

function candidateNonSwitchIndependentValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
) {
  return activeCandidateEntries(match, playerId, card, choices)
    .filter(({ action }) => !isTemporaryCombatAction(action))
    .filter(({ action }) => !(
      action.kind === "set-rule" && action.rule === "victor-stat"
    ))
    .reduce((sum, { action }) => sum + independentActionValue(match, playerId, action, card, choices), 0);
}

function candidateAttackPayoffValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices: CardChoices,
) {
  const beforeDamage = projectCombatAfterBatch(match, playerId).combat.damage.own;
  const numeric = (value: NumberValue) => forecastNumberValue(match, value, playerId, card, choices);
  let value = 0;
  for (const { instruction, action } of activeCandidateEntries(match, playerId, card, choices)) {
    const targetsEnemy = actionTargetsEnemy(
      match,
      playerId,
      choices,
      action,
      instruction.sourceText,
    );
    if (targetsEnemy) continue;
    if (action.kind === "modify-stat" && action.stat === "damage" && numeric(action.amount) > 0) {
      value += numeric(action.amount) * 0.9;
    } else if (action.kind === "set-stat" && action.stat === "damage" && numeric(action.value) > beforeDamage) {
      value += (numeric(action.value) - beforeDamage) * 0.9;
    } else if (action.kind === "grant-keyword" && action.keyword === "DoubleStrike") {
      value += 4;
    } else if (action.kind === "grant-keyword" && action.keyword === "FrostStrike") {
      value += 2.5;
    }
  }
  return value;
}

function shouldSuppressUnnecessaryVictorStatSwitch(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  let choices: CardChoices;
  try {
    choices = chooseBaseCardChoices(match, playerId, card);
  } catch {
    return false;
  }
  const entries = activeCandidateEntries(match, playerId, card, choices);
  if (!entries.some(({ action }) => (
    action.kind === "set-rule" && action.rule === "victor-stat"
  ))) return false;

  // A victor-stat switch cannot be judged responsibly before the first roll.
  // Reserve it in pre-roll rather than spending Energy on a blind comparison;
  // once Power begins, the existing projection can compare the live B-Power
  // and Damage Rating outcomes and play it only when the switch is useful.
  if (match.phase === "preRoll") return true;
  if (match.phase !== "power") return false;

  const current = projectCombatAfterBatch(match, playerId);
  const projected = projectCombatAfterBatch(match, playerId, { card, choices });
  if (current.combat.deciding.stat === projected.combat.deciding.stat) return false;
  const opponent = opponentOf(match, playerId);
  const playerParticipates = participatesInBrawl(match, playerId);
  const opponentParticipates = Boolean(opponent && participatesInBrawl(match, opponent.id));
  if (!playerParticipates) return false;
  const currentWin = !opponentParticipates || current.gap > 0;
  const projectedWin = !opponentParticipates || projected.gap > 0;

  // Never trade away a secured Victor merely because the replacement stat and
  // a small attached buff have generic positive card value.
  if (currentWin && !projectedWin) return true;
  // A switch that actually converts a loss/tie into a win is exactly when the
  // rule-changing text should receive strategic priority.
  if (!currentWin && projectedWin) return false;
  if (!projectedWin) {
    return candidateNonSwitchIndependentValue(match, playerId, card, choices) < 1.5;
  }

  const independentValue = candidateNonSwitchIndependentValue(match, playerId, card, choices);
  if (independentValue >= 1.5) return false;
  const payment = opponentAiCardPaymentState(match, playerId, card, choices);
  const cost = payment?.kind === "insufficient"
    ? Number.POSITIVE_INFINITY
    : payment?.cost ?? (card.cost === "X" ? 0 : card.cost);
  const retention = Math.max(0, handCardRetentionValue(match, playerId, card));
  const attackPayoff = candidateAttackPayoffValue(match, playerId, card, choices);
  const requiredPayoff = cost * 0.9 + Math.min(1.25, retention * 0.2) + 0.4;
  return attackPayoff < requiredPayoff;
}

function shouldReservePostBrawlOptionalRerollCard(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  if (!["victor", "postDamage", "endPlay"].includes(match.phase)) return false;
  if (!cardHasOptionalSelfReroll(card) || hasNonDeferrablePreRollTiming(card.effect)) return false;
  const player = playerById(match, playerId);
  if (!player || !player.bakugan.some((bakugan) => !bakugan.open)) return false;
  const choices = chooseBaseCardChoices(match, playerId, card);
  const immediate = candidateIndependentValue(match, playerId, card, choices);
  const payment = opponentAiCardPaymentState(match, playerId, card, choices);
  const cost = payment?.kind === "insufficient" ? 0 : payment?.cost ?? 0;
  const retained = Math.max(0, handCardRetentionValue(match, playerId, card));
  const futureRerollReserve = Math.max(3.2, retained * 0.55 + 1.25);
  return immediate - cost * 0.5 < futureRerollReserve;
}

function candidateHasTemporaryPower(
  match: MatchState,
  playerId: string,
  card: GameCard,
  choices = chooseBaseCardChoices(match, playerId, card),
) {
  return activeCandidateEntries(match, playerId, card, choices).some(({ action }) => (
    isTemporaryCombatAction(action)
    && (action.kind === "modify-stat" || action.kind === "set-stat")
    && action.stat === "power"
  ));
}

function shouldSuppressTemporaryCombatCard(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  const choices = chooseBaseCardChoices(match, playerId, card);
  const entries = activeCandidateEntries(match, playerId, card, choices);
  if (!entries.some(({ action }) => isTemporaryCombatAction(action))) return false;
  if (match.phase === "preRoll" && hasNonDeferrablePreRollTiming(card.effect)) return false;
  const projection = projectedCombatOutcome(match, playerId, card, choices);
  const independentValue = candidateIndependentValue(match, playerId, card, choices);
  const hasIndependentBenefit = independentValue >= 0.75;

  // Once damage has been dealt, no turn-duration combat modifier can affect the
  // completed Brawl. During the Victor Step, only damage/strike improvements
  // controlled by the declared Victor can still improve the pending attack.
  if (match.phase === "postDamage" || match.phase === "endPlay") {
    return !hasIndependentBenefit;
  }
  if (match.phase === "victor") {
    if (match.brawlWinner !== playerId) return !hasIndependentBenefit;
    return !projection.usefulPostVictoryEffect && !hasIndependentBenefit;
  }

  // Before the first roll, or after a closed miss, there is no Brawl state to
  // improve. Pure turn-duration modifiers have no tactical payoff, while
  // rerolls and cards with independent effects remain available.
  if (!projection.playerParticipates) return !hasIndependentBenefit;

  // When the opponent missed, or the AI is already winning, do not spend more
  // B-Power merely to increase a margin. Damage/FrostStrike/DoubleStrike may
  // still be useful because they improve the attack that follows.
  if (projection.currentWin) {
    return !projection.usefulPostVictoryEffect && !hasIndependentBenefit;
  }

  // From a losing or tied position, commit a combat card only when its active
  // program changes the projected Victor or an independent clause has real
  // value. This keeps mixed cards available without treating an inactive side
  // clause as permission to waste B-Power.
  return !projection.projectedWin && !hasIndependentBenefit;
}

type TemporaryPowerCandidate = {
  card: GameCard;
  cost: number;
  swing: number;
  strategicCost: number;
};


function shouldReserveOffBrawlEvo(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  if (!["preRoll", "power"].includes(match.phase) || card.type !== "Evo") return false;
  const player = playerById(match, playerId);
  const selectedId = match.selected[playerId];
  if (!player || !selectedId) return false;

  let choices: CardChoices;
  try {
    choices = chooseBaseCardChoices(match, playerId, card);
  } catch {
    return false;
  }
  const targetId = choices.sourceBakuganId ?? choices.targetBakuganId;
  const target = targetId ? combatants(player).find((bakugan) => bakugan.id === targetId) : undefined;
  if (!target || !target.open || target.id === selectedId) return false;

  const payment = opponentAiCardPaymentState(match, playerId, card, choices);
  if (!payment || payment.kind === "insufficient") return false;
  const capacity = currentEnergyCapacity(match, playerId);
  if (capacity <= 0 || payment.cost < capacity) return false;

  // A durable Evo on a Bakugan outside this Brawl can wait. Do not exhaust the
  // current tactical budget while an affordable Action can still affect this
  // Brawl or provide a meaningful independent payoff.
  return player.hand.some((candidate) => {
    if (candidate.id === card.id || candidate.type !== "Action") return false;
    let candidateChoices: CardChoices;
    try {
      candidateChoices = chooseBaseCardChoices(match, playerId, candidate);
    } catch {
      return false;
    }
    const candidatePayment = opponentAiCardPaymentState(match, playerId, candidate, candidateChoices);
    if (!candidatePayment || candidatePayment.kind === "insufficient" || candidatePayment.cost > capacity) {
      return false;
    }
    if (cardHasOptionalSelfReroll(candidate)) return true;
    if (candidateHasTemporaryPower(match, playerId, candidate, candidateChoices)) return true;
    return candidateIndependentValue(match, playerId, candidate, candidateChoices) >= 0.75;
  });
}

function temporaryPowerSwing(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  const choices = chooseBaseCardChoices(match, playerId, card);
  const current = projectCombatAfterBatch(match, playerId);
  const projected = projectCombatAfterBatch(match, playerId, { card, choices });
  if (current.combat.deciding.stat !== "power" || projected.combat.deciding.stat !== "power") {
    return 0;
  }
  return Math.max(0, projected.gap - current.gap);
}

function minimumWinningTemporaryPowerCards(
  match: MatchState,
  playerId: string,
) {
  const result = new Set<string>();
  if (match.phase !== "power" || match.victorByDamage) return result;
  const player = playerById(match, playerId);
  const opponent = opponentOf(match, playerId);
  if (!player || !opponent) return result;
  if (!participatesInBrawl(match, playerId) || !participatesInBrawl(match, opponent.id)) {
    return result;
  }
  const projectedBatch = projectCombatAfterBatch(match, playerId);
  if (projectedBatch.combat.deciding.stat !== "power") return result;
  const deficit = -projectedBatch.gap;
  if (deficit < 0) return result;
  const budget = currentEnergyCapacity(match, playerId);
  if (budget <= 0) return result;

  const candidates: TemporaryPowerCandidate[] = player.hand
    .filter((card) => candidateHasTemporaryPower(match, playerId, card))
    .map((card) => {
      const choices = chooseBaseCardChoices(match, playerId, card);
      const payment = opponentAiCardPaymentState(match, playerId, card, choices);
      const cost = payment?.kind === "insufficient" ? budget + 1 : payment?.cost ?? budget + 1;
      const retention = Math.max(0, handCardRetentionValue(match, playerId, card));
      const independentValue = candidateIndependentValue(match, playerId, card, choices);
      return {
        card,
        cost,
        swing: temporaryPowerSwing(match, playerId, card),
        strategicCost: cost * 3
          + 1.25
          + retention * 0.3
          - Math.min(1.5, independentValue * 0.25),
      };
    })
    .filter((candidate) => candidate.swing > 0 && candidate.cost <= budget)
    .sort((a, b) => (
      a.cost - b.cost
      || a.swing - b.swing
      || a.card.id.localeCompare(b.card.id)
    ))
    .slice(0, 12);
  if (!candidates.length) return result;

  type Combination = {
    ids: string[];
    cost: number;
    swing: number;
    strategicCost: number;
  };
  const combinations: Combination[] = [{ ids: [], cost: 0, swing: 0, strategicCost: 0 }];
  for (const candidate of candidates) {
    const existing = [...combinations];
    for (const combination of existing) {
      if (combination.ids.length >= 3) continue;
      const next = {
        ids: [...combination.ids, candidate.card.id],
        cost: combination.cost + candidate.cost,
        swing: combination.swing + candidate.swing,
        strategicCost: combination.strategicCost + candidate.strategicCost,
      };
      if (next.cost <= budget) combinations.push(next);
    }
  }

  let best: Combination | undefined;
  for (const combination of combinations) {
    if (!combination.ids.length || combination.swing <= deficit) continue;
    const overshoot = combination.swing - deficit;
    const bestOvershoot = best ? best.swing - deficit : Number.POSITIVE_INFINITY;
    if (
      !best
      || combination.strategicCost < best.strategicCost
      || (combination.strategicCost === best.strategicCost && combination.cost < best.cost)
      || (combination.strategicCost === best.strategicCost
        && combination.cost === best.cost
        && combination.ids.length < best.ids.length)
      || (combination.strategicCost === best.strategicCost
        && combination.cost === best.cost
        && combination.ids.length === best.ids.length
        && overshoot < bestOvershoot)
    ) best = combination;
  }
  for (const id of best?.ids ?? []) result.add(id);
  return result;
}

type SyncRevealWinningLine = {
  card: GameCard;
  choices: CardChoices;
  cost: number;
  projectedGap: number;
};

/**
 * Bounded tactical lookahead for an affordable Sync reveal which itself
 * triggers a printed, effect-originated free play from the revealed hand.
 * Use the canonical choice schema to enforce the Sync card's cost and type
 * restrictions without inventing extra play or payment permissions.
 */
function bestSyncRevealWinningLine(
  match: MatchState,
  playerId: string,
): SyncRevealWinningLine | undefined {
  if (match.phase !== "power") return undefined;
  const player = playerById(match, playerId);
  const opponent = opponentOf(match, playerId);
  if (!player || !opponent || !participatesInBrawl(match, playerId)
    || !participatesInBrawl(match, opponent.id)) return undefined;

  if (projectCombatAfterBatch(match, playerId).gap > 0) return undefined;

  let best: SyncRevealWinningLine | undefined;
  for (const source of player.hand) {
    if (!takeOpponentAiOptionalWork("sync-reveal-source")) break;
    const instructions = ruleDefinitionForCard(source).abilities
      .filter((ability) => ability.kind === "spell")
      .flatMap((ability) => ability.instructions)
      .filter((instruction) => instruction.choices.some((choice) => choice.id === "syncCardId"));
    if (!instructions.length) continue;

    const playable = evaluatePlayableCard(match, playerId, source);
    if (!playable) continue;
    for (const instruction of instructions) {
      const schema = buildChoiceSchema(
        match, playerId, source, instruction.sourceText, {}, "resolve",
      );
      const revealOptions = schema.fields.find((field) => field.id === "syncCardId")?.options ?? [];
      for (const option of revealOptions) {
        if (!takeOpponentAiOptionalWork("sync-reveal-follow-up")) break;
        if (option.disabled || option.id === source.id) continue;
        const revealed = player.hand.find((card) => card.id === option.id);
        if (!revealed || !playsFreeWhenRevealedFromHand(revealed)) continue;
        const projection = projectCombatAfterBatch(
          match,
          playerId,
          { card: source, choices: { ...playable.choices, syncCardId: revealed.id } },
          { card: revealed, choices: {} },
        );
        if (projection.gap <= 0) continue;
        const line: SyncRevealWinningLine = {
          card: source,
          choices: playable.choices,
          cost: playable.payment.cost,
          projectedGap: projection.gap,
        };
        // Prefer the lowest paid Energy needed to secure the Victor,
        // not the largest unnecessary winning margin.
        if (!best || line.cost < best.cost
          || (line.cost === best.cost && line.projectedGap < best.projectedGap)) best = line;
      }
    }
  }
  return best;
}

function hasAffordableDirectWinningAlternative(match: MatchState, playerId: string) {
  const player = playerById(match, playerId);
  if (!player) return false;
  return player.hand.some((card) => {
    if (card.type === "Character" || card.type === "Flip" || card.type === "Flip Hero") return false;
    let choices: CardChoices;
    try {
      choices = chooseBaseCardChoices(match, playerId, card);
    } catch {
      return false;
    }
    const entries = activeCandidateEntries(match, playerId, card, choices);
    if (entries.some(({ action }) => (
      action.kind === "reroll" && action.target === "controller"
    ))) return false;
    const payment = opponentAiCardPaymentState(match, playerId, card, choices);
    if (!payment || payment.kind === "insufficient") return false;
    const projection = projectedCombatOutcome(match, playerId, card, choices);
    return !projection.currentWin && projection.projectedWin;
  });
}

function bestTacticalRerollCard(
  match: MatchState,
  playerId: string,
): TacticalRerollCard | undefined {
  // Keep this override tightly scoped to the reported blind spot. Normal
  // B-Power reroll decisions retain the established scorer, while Damage-Victor
  // rounds may explicitly choose a reroll when it is the only credible route to
  // winning the current Brawl.
  if (match.phase !== "power" || !match.victorByDamage) return undefined;
  const player = playerById(match, playerId);
  const opponent = opponentOf(match, playerId);
  if (!player || !opponent || !participatesInBrawl(match, opponent.id)) return undefined;
  const current = projectCombatAfterBatch(match, playerId);
  if (participatesInBrawl(match, playerId) && current.gap > 0) return undefined;
  if (hasAffordableDirectWinningAlternative(match, playerId)) return undefined;

  const opportunity = cachedAiRerollOpportunity(match, playerId);
  if (!opportunity || opportunity.winProbability < 0.45 || opportunity.utilityGain < 3.5) {
    return undefined;
  }

  const candidates: TacticalRerollCard[] = [];
  for (const card of player.hand) {
    if (card.type !== "Action" || hasNonDeferrablePreRollTiming(card.effect)) continue;
    let choices: CardChoices;
    try {
      choices = chooseBaseCardChoices(match, playerId, card);
    } catch {
      continue;
    }
    const entries = activeCandidateEntries(match, playerId, card, choices);
    if (!entries.some(({ action }) => (
      action.kind === "reroll" && action.target === "controller"
    ))) continue;
    const payment = opponentAiCardPaymentState(match, playerId, card, choices);
    if (!payment || payment.kind === "insufficient") continue;
    const retention = Math.max(0, handCardRetentionValue(match, playerId, card));
    const netValue = opportunity.utilityGain
      - payment.cost * 0.9
      - Math.min(1.5, retention * 0.15);
    if (netValue < 2.5) continue;
    candidates.push({ card, choices, cost: payment.cost, netValue });
  }
  return candidates.sort((a, b) => (
    b.netValue - a.netValue
    || a.cost - b.cost
    || a.card.id.localeCompare(b.card.id)
  ))[0];
}

function advanceWithCombatPolicy(input: MatchState, playerId: string) {
  const player = playerById(input, playerId);
  if (!player) return null;
  const tacticalReroll = bestTacticalRerollCard(input, playerId);
  if (tacticalReroll) {
    try {
      return validateAiTransition(
        input,
        playCardWithAutoEnergy(
          input,
          playerId,
          tacticalReroll.card.id,
          tacticalReroll.choices,
        ),
        playerId,
      );
    } catch {
      // Fall through to the normal policy if an authoritative legality check
      // rejects the projected reroll play.
    }
  }
  const syncWin = bestSyncRevealWinningLine(input, playerId);
  if (syncWin) {
    try {
      return validateAiTransition(
        input,
        playCardWithAutoEnergy(input, playerId, syncWin.card.id, syncWin.choices),
        playerId,
      );
    } catch {
      // Replan if payment or timing changed before executing the play.
    }
  }
  const continuation = bestSetupContinuationLine(input, playerId);
  if (continuation) {
    try {
      return validateAiTransition(
        input,
        playCardWithAutoEnergy(
          input,
          playerId,
          continuation.setupCard.id,
          continuation.setupChoices,
        ),
        playerId,
      );
    } catch {
      // Replan through the normal policy if authoritative legality changed.
    }
  }
  const winningPowerPlan = minimumWinningTemporaryPowerCards(input, playerId);
  const suppressed = new Set(
    player.hand
      .filter((card) => {
        const unneededPowerAlternative = input.phase === "power"
          && winningPowerPlan.size > 0
          && candidateHasTemporaryPower(input, playerId, card)
          && !winningPowerPlan.has(card.id)
          && candidateIndependentValue(input, playerId, card) < 0.75;
        const tacticallySuppressed = !winningPowerPlan.has(card.id)
          && shouldSuppressTemporaryCombatCard(input, playerId, card);
        return unneededPowerAlternative
          || tacticallySuppressed
          || shouldReserveNextCardSetupCard(input, playerId, card)
          || shouldSuppressUnnecessaryVictorStatSwitch(input, playerId, card)
          || shouldReserveOptionalRerollCard(input, card)
          || shouldWaitForRerollOutcome(input, playerId, card)
          || shouldReservePostBrawlOptionalRerollCard(input, playerId, card)
          || shouldReserveOffBrawlEvo(input, playerId, card);
      })
      .map((card) => card.id),
  );
  // Suppress only play candidates, not hand contents: future-response
  // forecasting must still see cards reserved for the Power Step.
  const next = advanceBaseOpponentAi(input, playerId, suppressed);
  return validateAiTransition(input, next, playerId);
}

function chooseWithCombatPolicy(
  input: MatchState,
  playerId: string,
  trace?: CombatPolicyTrace,
): GameCommand | null {
  const player = playerById(input, playerId);
  if (!player) return null;
  const tacticalReroll = bestTacticalRerollCard(input, playerId);
  if (tacticalReroll) {
    if (trace) trace.path = "tactical-reroll";
    return {
      type: "PLAY_CARD",
      cardId: tacticalReroll.card.id,
      choices: tacticalReroll.choices,
    };
  }
  const syncWin = bestSyncRevealWinningLine(input, playerId);
  if (syncWin) {
    if (trace) trace.path = "sync-reveal";
    return { type: "PLAY_CARD", cardId: syncWin.card.id, choices: syncWin.choices };
  }
  const continuation = bestSetupContinuationLine(input, playerId);
  if (continuation) {
    if (trace) trace.path = "setup-continuation";
    return {
      type: "PLAY_CARD",
      cardId: continuation.setupCard.id,
      choices: continuation.setupChoices,
    };
  }
  const winningPowerPlan = minimumWinningTemporaryPowerCards(input, playerId);
  const suppressed = new Set(
    player.hand
      .filter((card) => {
        const unneededPowerAlternative = input.phase === "power"
          && winningPowerPlan.size > 0
          && candidateHasTemporaryPower(input, playerId, card)
          && !winningPowerPlan.has(card.id)
          && candidateIndependentValue(input, playerId, card) < 0.75;
        const tacticallySuppressed = !winningPowerPlan.has(card.id)
          && shouldSuppressTemporaryCombatCard(input, playerId, card);
        return unneededPowerAlternative
          || tacticallySuppressed
          || shouldReserveNextCardSetupCard(input, playerId, card)
          || shouldSuppressUnnecessaryVictorStatSwitch(input, playerId, card)
          || shouldReserveOptionalRerollCard(input, card)
          || shouldWaitForRerollOutcome(input, playerId, card)
          || shouldReservePostBrawlOptionalRerollCard(input, playerId, card)
          || shouldReserveOffBrawlEvo(input, playerId, card);
      })
      .map((card) => card.id),
  );
  if (trace) {
    trace.path = "base";
    trace.suppressedCardIds = [...suppressed];
  }
  return chooseBaseOpponentAiCommand(input, playerId, suppressed);
}

function cellById(cellId: string) {
  return HEX_CELLS.find((cell) => cell.id === cellId);
}

function hexDistance(a: HexCell, b: HexCell) {
  return (
    Math.abs(a.q - b.q)
    + Math.abs(a.r - b.r)
    + Math.abs((a.q + a.r) - (b.q + b.r))
  ) / 2;
}

function screenSide(match: MatchState, playerId: string, cell: HexCell) {
  const playerIndex = match.players.findIndex((player) => player.id === playerId);
  if (playerIndex < 0) return 0;
  const screenY = cell.r + cell.q / 2;
  return (playerIndex === 0 ? screenY : -screenY) / 4;
}

function sameRayFromCentre(a: HexCell, b: HexCell) {
  const centre = cellById(CENTER_CELL)!;
  const aDistance = hexDistance(a, centre);
  const bDistance = hexDistance(b, centre);
  if (!aDistance || !bDistance) return false;
  return (a.q - centre.q) * bDistance === (b.q - centre.q) * aDistance
    && (a.r - centre.r) * bDistance === (b.r - centre.r) * aDistance;
}

function topologyScore(match: MatchState, playerId: string, candidate: HexCell) {
  const occupied = match.placements
    .map((placement) => cellById(placement.cell))
    .filter((cell): cell is HexCell => Boolean(cell));
  const own = match.placements
    .filter((placement) => placement.playerId === playerId)
    .map((placement) => cellById(placement.cell))
    .filter((cell): cell is HexCell => Boolean(cell));
  const adjacent = occupied.filter((cell) => hexDistance(cell, candidate) === 1).length;
  const candidateS = -candidate.q - candidate.r;
  const lineCounts = [
    occupied.filter((cell) => cell.q === candidate.q).length,
    occupied.filter((cell) => cell.r === candidate.r).length,
    occupied.filter((cell) => -cell.q - cell.r === candidateS).length,
  ];
  const linePenalty = lineCounts.reduce(
    (sum, count) => sum + Math.max(0, count - 1) * 1.05,
    0,
  );
  const centre = cellById(CENTER_CELL)!;
  const radiusPenalty = Math.max(0, hexDistance(candidate, centre) - 2) * 0.28;
  const rayPenalty = own.filter((cell) => (
    sameRayFromCentre(cell, candidate)
    && hexDistance(candidate, centre) > hexDistance(cell, centre)
  )).length * 0.75;
  const lateralNovelty = own.length >= 2
    && own.every((cell) => cell.q === candidate.q)
    ? -0.45
    : own.some((cell) => cell.q !== candidate.q) ? 0.18 : 0;
  return Math.max(0, adjacent - 1) * 1.4
    + lateralNovelty
    - linePenalty
    - rayPenalty
    - radiusPenalty;
}

function placementCandidateScore(
  match: MatchState,
  playerId: string,
  coreId: string,
  proposedCellId: string,
  candidateId: string,
) {
  const candidate = cellById(candidateId);
  const proposed = cellById(proposedCellId);
  const player = playerById(match, playerId);
  const core = player?.cores.find((item) => item.id === coreId);
  if (!candidate || !proposed || !core) return Number.NEGATIVE_INFINITY;
  const provisional = cloneMatch(match);
  provisional.placements.push({
    playerId,
    core,
    cell: candidateId,
    order: provisional.placements.length + 1,
  });
  const directAccess = rotationPhaseOpenCell(provisional, playerId, candidateId) === candidateId;
  const proposedSide = screenSide(match, playerId, proposed);
  const candidateSide = screenSide(match, playerId, candidate);
  const sidePreservation = 1 - Math.min(2, Math.abs(candidateSide - proposedSide));
  const strategicDistance = hexDistance(candidate, proposed);
  return topologyScore(match, playerId, candidate) * 1.7
    + sidePreservation * 0.75
    + (directAccess ? 0.35 : 0)
    - strategicDistance * 0.12;
}

function diversifyProposedPlacement(
  input: MatchState,
  playerId: string,
  proposed: MatchState,
) {
  const added = proposed.placements.at(-1);
  if (!added || proposed.placements.length !== input.placements.length + 1) return proposed;
  const legal = legalPlacementCells(input);
  if (legal.length < 2) return proposed;
  const ranked = legal.map((cell) => ({
    cell,
    score: placementCandidateScore(input, playerId, added.core.id, added.cell, cell),
  })).sort((a, b) => b.score - a.score || a.cell.localeCompare(b.cell));
  const best = ranked[0];
  const proposedScore = placementCandidateScore(
    input,
    playerId,
    added.core.id,
    added.cell,
    added.cell,
  );
  if (!best || best.cell === added.cell || best.score < proposedScore + 0.2) return proposed;
  return placeCore(input, playerId, added.core.id, best.cell);
}

/**
 * A hand-reveal trigger offers a play, not a free resource: the card leaves
 * hand even when no Energy is paid. Reuse the combat policy's batch forecast
 * before accepting a purely temporary B-Power boost. Leave mixed effects,
 * persistent cards and other optional decisions to the established scorer.
 */
function conserveOptionalRevealedPower(
  match: MatchState,
  playerId: string,
): CardChoices | undefined {
  const pending = match.pendingChoice;
  if (!pending || pending.controllerId !== playerId || pending.answers[playerId]
    || match.phase !== "power" || match.victorByDamage) return undefined;
  const fields = pending.schema.fields.filter((field) => field.chooserId === playerId);
  if (fields.length !== 1 || fields[0].id !== "confirmed"
    || fields[0].kind !== "confirm"
    || !fields[0].options.some((option) => option.id === "no" && !option.disabled)) return undefined;
  const card = playerById(match, playerId)?.hand.find((entry) => entry.id === pending.cardId);
  if (!card || card.type !== "Action" || !playsFreeWhenRevealedFromHand(card)) return undefined;
  const choices = chooseBaseCardChoices(match, playerId, card);
  const entries = activeCandidateEntries(match, playerId, card, choices);
  if (!entries.length || !entries.every(({ action }) => (
    isTemporaryCombatAction(action)
    && (action.kind === "modify-stat" || action.kind === "set-stat")
    && action.stat === "power"
  ))) return undefined;
  const projection = projectedCombatOutcome(match, playerId, card, choices);
  if (projection.decidingStat !== "power" || !projection.currentWin) return undefined;
  return { confirmed: false };
}

function advanceOpponentAiStep(input: MatchState, playerId: string): MatchState | null {
  const conserved = conserveOptionalRevealedPower(input, playerId);
  if (conserved) return submitCardChoice(input, playerId, conserved);
  if (input.pendingCoinFlip?.controllerId === playerId) return completeCoinFlip(input, playerId);
  if (playerCanResolvePendingDraw(input, playerId)) {
    return drawPendingCard(input, playerId);
  }
  if (input.phase === "draw" && input.turn === 1 && input.batch.length > 0 && input.priority === playerId) {
    return passPriority(input, playerId);
  }
  if (
    (input.phase === "target" || input.phase === "reroll")
    && playerCanSelectRollTarget(input, playerId)
  ) {
    const target = bestAiRollTarget(input, playerId);
    return target ? selectRollTarget(input, playerId, target.cell) : null;
  }
  if (input.phase === "placement" && input.priority === playerId) {
    const proposed = advanceBaseOpponentAi(input, playerId);
    return proposed ? diversifyProposedPlacement(input, playerId, proposed) : null;
  }
  const hasPendingDecision = Boolean(input.pendingChoice)
    || input.triggerOrders.some((request) => request.controllerId === playerId && !request.orderedIds);
  if (
    ["preRoll", "power", "victor", "postDamage", "endPlay"].includes(input.phase)
    && input.priority === playerId
    && !hasPendingDecision
  ) return advanceWithCombatPolicy(input, playerId);
  return advanceBaseOpponentAi(input, playerId);
}

/** Pure one-step decision for the Training worker; the main reducer applies it. */
function chooseOpponentAiCommandInternal(
  input: MatchState,
  playerId: string,
  trace?: CombatPolicyTrace,
): GameCommand | null {
  const conserved = conserveOptionalRevealedPower(input, playerId);
  if (conserved) return { type: "SUBMIT_CARD_CHOICE", choices: conserved };
  if (input.pendingCoinFlip?.controllerId === playerId) return { type: "COMPLETE_COIN_FLIP" };
  if (playerCanResolvePendingDraw(input, playerId)) {
    return { type: "DRAW_PENDING_CARD" };
  }
  if (input.phase === "draw" && input.turn === 1 && input.batch.length > 0 && input.priority === playerId) {
    return { type: "PASS_PRIORITY" };
  }
  if (
    (input.phase === "target" || input.phase === "reroll")
    && playerCanSelectRollTarget(input, playerId)
  ) {
    const target = bestAiRollTarget(input,playerId,trace?ranked=>{
      trace.path="roll-target";
      trace.rollTargets=ranked.map(({target,value,openProbability,coreProbability,combatWinProbability})=>({
        cell:target.cell,value,openProbability,coreProbability,combatWinProbability,
      }));
    }:undefined);
    return target ? { type: "SELECT_ROLL_TARGET", cell: target.cell } : null;
  }
  if (input.phase === "placement" && input.priority === playerId) {
    const proposed = advanceBaseOpponentAi(input, playerId);
    const diversified = proposed ? diversifyProposedPlacement(input, playerId, proposed) : null;
    const placement = diversified?.placements.at(-1);
    return placement && diversified!.placements.length === input.placements.length + 1
      ? { type: "PLACE_CORE", coreId: placement.core.id, cell: placement.cell }
      : null;
  }
  const hasPendingDecision = Boolean(input.pendingChoice)
    || input.triggerOrders.some((request) => request.controllerId === playerId && !request.orderedIds);
  if (
    ["preRoll", "power", "victor", "postDamage", "endPlay"].includes(input.phase)
    && input.priority === playerId
    && !hasPendingDecision
  ) return chooseWithCombatPolicy(input, playerId, trace);
  return chooseBaseOpponentAiCommand(input, playerId);
}

export function chooseOpponentAiCommand(input: MatchState, playerId: string): GameCommand | null {
  return runOpponentAiDecision(
    input,
    playerId,
    () => chooseOpponentAiCommandInternal(input, playerId),
  ).result;
}

export function chooseOpponentAiCommandWithMetrics(
  input: MatchState,
  playerId: string,
  includeSelectionDiagnostics = false,
): {
  command: GameCommand | null;
  metrics: OpponentAiPlannerMetrics;
  diagnostics?: OpponentAiSelectionDiagnostics;
} {
  const trace: CombatPolicyTrace | undefined = includeSelectionDiagnostics ? {} : undefined;
  const decision = runOpponentAiDecision(
    input,
    playerId,
    () => chooseOpponentAiCommandInternal(input, playerId, trace),
  );
  // Deliberately run diagnostic evaluations *after* selection, so gathering
  // evidence cannot alter the selected command or consume its planning budget.
  const hand = trace?.path && trace.path!=="roll-target" ? playerById(input, playerId)?.hand ?? [] : [];
  const beforeFilter = hand.map(card => {
    try {
      const evaluation = evaluatePlayableCard(input, playerId, card);
      return {
        cardId: card.id,
        score: evaluation?.score ?? null,
        paymentCost: evaluation?.payment.cost ?? null,
      };
    } catch (cause) {
      return { cardId:card.id, score:null, paymentCost:null, error:cause instanceof Error?cause.message.slice(0,240):"Candidate evaluation failed." };
    }
  });
  const suppressed = new Set(trace?.suppressedCardIds ?? []);
  const diagnostics = trace?.path ? {
    path: trace.path,
    ...(trace.rollTargets?{rollTargets:trace.rollTargets}:{}),
    suppressedCardIds: [...suppressed],
    forecastHandCardIds: hand.map(card => card.id),
    beforeFilter,
    afterFilter: beforeFilter.filter(card => !suppressed.has(card.cardId)),
    confidenceMargin: input.phase === "preRoll" ? 0.4 : 0.75,
  } : undefined;
  return { command: decision.result, metrics: decision.metrics, diagnostics };
}


export function advanceOpponentAi(input: MatchState, playerId: string): MatchState | null {
  let current = input;
  let advanced = false;
  for (let step = 0; step < 4; step += 1) {
    const next = runOpponentAiDecision(
      current,
      playerId,
      () => advanceOpponentAiStep(current, playerId),
    ).result;
    if (!next) return advanced ? current : null;
    advanced = true;
    current = next;
    const pending = current.pendingChoice;
    const anotherAiChoice = Boolean(
      pending
      && !pending.answers[playerId]
      && pending.schema.fields.some((field) => field.chooserId === playerId),
    );
    if (!anotherAiChoice) return current;
  }
  return current;
}
