import { canPassPriority, canMakeEnergizeDecision } from "./priority-eligibility";
import { maximumHandSizeForPlayer } from "./rules/hand-limit";
import {
  beginCorePlacement,
  completeCoinFlip,
  discardToHandLimit,
  energizeCard,
  effectPlayCardIsLegal,
  prepareCardPlay,
  skipPendingEffectPlay,
  legalPlacementCells,
  orderTriggers,
  passPriority,
  placeCore,
  selectBakugan,
  submitCardChoice,
  type Bakugan,
  type CardChoices,
  type GameCard,
  type MatchState,
} from "./game";
import { drawPendingCard, playerCanResolvePendingDraw } from "./drawQueue";
import { flipDamageCard, resolveManualDamage } from "./manualDamage";
import {
  availableRollTargets,
  confirmRoll,
  playerCanConfirmRoll,
  playerCanSelectRollTarget,
  selectRollTarget,
} from "./rolling";
import { drawTurnCard, playerCanDrawTurnCard } from "./turnStart";
import type { GameCommand } from "./engine/types";



function recoverEffectPlayCommand(match: MatchState, playerId: string): GameCommand | null {
  const opportunity = match.pendingEffectPlay;
  if (!opportunity || opportunity.controllerId !== playerId) return null;
  if (opportunity.optional) return { type: "PASS_PRIORITY" };
  const card = match.players.find(player => player.id === playerId)?.hand.find(candidate => effectPlayCardIsLegal(match, playerId, candidate));
  return card ? { type: "PREPARE_CARD_PLAY", cardId: card.id, choices: {} } : null;
}

/**
 * Lightweight readiness check used by the UI. Tactical planning stays
 * inside the opponent worker and is not bundled into the render thread.
 */
export function opponentAiCanAct(match: MatchState, playerId: string) {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player) return false;
  if (match.pendingCoinFlip?.controllerId === playerId) return true;
  if (playerCanResolvePendingDraw(match, playerId)) return true;
  if (match.pendingChoice?.schema.fields.some(
    (field) => field.chooserId === playerId && !match.pendingChoice?.answers[playerId],
  )) return true;
  if (match.triggerOrders.some(
    (request) => request.controllerId === playerId && !request.orderedIds,
  )) return true;
  if (match.pendingChoice || match.pendingCoinFlip || match.triggerOrders.some(request => !request.orderedIds)) return false;
  if (match.pendingEffectPlay) return match.pendingEffectPlay.controllerId === playerId;
  if (
    match.phase === "startingPlayer"
    && Date.now() >= match.startingPlayerRevealedAt
  ) return true;
  if (match.phase === "placement" && match.priority === playerId) return true;
  if (playerCanDrawTurnCard(match, playerId)) return true;
  if (canMakeEnergizeDecision(match, playerId)) return true;
  if (match.phase === "selection" && !match.selected[playerId]) return true;
  if (
    (match.phase === "target" || match.phase === "reroll")
    && (
      playerCanSelectRollTarget(match, playerId)
      || playerCanConfirmRoll(match, playerId)
    )
  ) return true;
  if (match.phase === "damage" && match.pendingLoser === playerId) return true;
  if (canPassPriority(match, playerId) && (match.phase !== "reset" || match.batch.length)) return true;
  return match.phase === "handLimit" && match.priority === playerId;
}


function normalizedRecoveryName(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/\s*\(Battle Brawlers\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function recoveryCardCost(card: GameCard) {
  return typeof card.cost === "number" ? card.cost : 99;
}

function recoveryEnergyCapacity(match: MatchState, playerId: string) {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player) return 0;
  return player.energyZone.length + Math.max(0, Math.floor(player.energy));
}

function recoveryCardRetentionValue(
  match: MatchState,
  playerId: string,
  card: GameCard,
) {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player) return Number.POSITIVE_INFINITY;
  const capacity = recoveryEnergyCapacity(match, playerId);
  const cost = recoveryCardCost(card);
  let value = card.type === "Action" ? 4
    : card.type === "Hero" ? 3.5
      : card.type === "Evo" ? 2.5
        : card.type === "Baku-Gear" ? 2
          : card.type === "Flip" || card.type === "Flip Hero" ? 1
            : 5;

  if (cost <= capacity) value += 4;
  else if (cost <= capacity + 1) value += 2;
  else value -= Math.min(3, (cost - capacity) * 0.6);

  if (/\bdraw\b/i.test(card.effect)) value += 1.5;
  if (/\bnegate\b|\bprevent\b|\[stop\]/i.test(card.effect)) value += 2.5;

  if (card.type === "Evo") {
    const hasTarget = player.bakugan.some((bakugan) => (
      bakugan.faction === card.faction
      && normalizedRecoveryName(card.evolvesFrom) === normalizedRecoveryName(bakugan.name)
    ));
    if (!hasTarget) value -= 4;
  }

  const copies = player.hand.filter((candidate) => candidate.catalogId === card.catalogId).length;
  value -= Math.max(0, copies - 1) * 1.5;
  return value;
}

/**
 * The failure-only fallback deliberately avoids importing the tactical AI
 * (which would pull worker-only code into the UI). It nevertheless respects
 * the same fundamental rule: an Energize must serve a reachable card goal
 * and must not sacrifice the only useful playable card just to add Energy.
 */
function recoveryEnergizeCardId(match: MatchState, playerId: string) {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player || player.hand.length < 2) return undefined;
  const capacity = recoveryEnergyCapacity(match, playerId);
  const couldBecomePlayable = (card: GameCard) => (
    card.type !== "Flip" && card.type !== "Flip Hero"
    && card.type !== "Character"
    && recoveryCardCost(card) > capacity
    && recoveryCardCost(card) <= capacity + 4
  );
  // Only composition is inspected, never the order of the hidden deck.
  if (![...player.hand, ...player.deckCards].some(couldBecomePlayable)) return undefined;
  const sorted = [...player.hand].sort((a, b) => (
    recoveryCardRetentionValue(match, playerId, a)
    - recoveryCardRetentionValue(match, playerId, b)
    || recoveryCardCost(b) - recoveryCardCost(a)
    || a.id.localeCompare(b.id)
  ));
  const expendable = sorted.find((card) => (
    card.type === "Flip" || card.type === "Flip Hero"
  )) ?? sorted.find((card) => (
    card.type === "Character"
    || (card.type === "Evo" && recoveryCardRetentionValue(match, playerId, card) < 1)
  )) ?? sorted.find((card) => (
    player.hand.some((other) => other.id !== card.id && other.catalogId === card.catalogId)
  ));
  if (expendable) return expendable.id;
  // If every hand card is meaningful, prefer skipping rather than blindly
  // trading away the only immediate response during an AI-worker failure.
  const candidate = sorted[0];
  const handGoals = player.hand.filter(couldBecomePlayable);
  // Never spend the very card whose cost is the sole reason to recover.
  if (candidate && handGoals.length === 1 && handGoals[0].id === candidate.id) {
    return undefined;
  }
  return candidate && recoveryCardCost(candidate) > capacity + 1
    && recoveryCardRetentionValue(match, playerId, candidate) < 2
    ? candidate.id : undefined;
}

function recoveryBakuganTopCard(bakugan: Bakugan) {
  return bakugan.evoStack.at(-1)
    ?? (bakugan.fused ? bakugan.fusionCharacter : undefined)
    ?? bakugan.character;
}

function recoveryCoreAbilityValue(match: MatchState, bakugan: Bakugan) {
  const top = recoveryBakuganTopCard(bakugan);
  const availableTypes = new Set(
    match.placements
      .filter((placement) => !placement.attachedTo)
      .map((placement) => placement.core.type),
  );
  if (!bakugan.character.coreTypes.some((type) => availableTypes.has(type))) return 0;
  const power = Math.max(
    0,
    ...[...top.effect.matchAll(/\+(\d+)\s*\[B\]/gi)].map((match) => Number(match[1])),
  );
  const damage = Math.max(
    0,
    ...[...top.effect.matchAll(/\+(\d+)\s*\[(?:Damage|Damage Rating)\]/gi)]
      .map((match) => Number(match[1])),
  );
  return power * 0.012 + damage * 0.7;
}

function recoveryBakuganScore(match: MatchState, bakugan: Bakugan) {
  const top = recoveryBakuganTopCard(bakugan);
  return (top.bPower ?? bakugan.bPower) * 0.012
    + (top.damage ?? bakugan.damage) * 0.6
    + bakugan.rollAccuracy * 0.01
    + bakugan.doubleCoreChance * 0.03
    + recoveryCoreAbilityValue(match, bakugan);
}

function recoveryBakuganId(match: MatchState, playerId: string) {
  const player = match.players.find((candidate) => candidate.id === playerId);
  return player?.bakugan
    .filter((bakugan) => !bakugan.open)
    .sort((a, b) => (
      recoveryBakuganScore(match, b) - recoveryBakuganScore(match, a)
      || a.id.localeCompare(b.id)
    ))[0]?.id
    ?? player?.bakugan[0]?.id;
}

export type OpponentAiRecoveryDiagnostic = {
  reason: string;
  requestId?: number;
  elapsedMs?: number;
  detail?: string;
  stack?: string;
  context?: string;
  fallback?: string;
};

export function withOpponentAiRecoveryDiagnostic(
  match: MatchState,
  diagnostic: OpponentAiRecoveryDiagnostic,
): MatchState {
  const at = Date.now();
  const detail = diagnostic.detail
    ? diagnostic.detail.replace(/\s+/g, " ").trim().slice(0, 480)
    : "";
  const stack = diagnostic.stack
    ? diagnostic.stack.replace(/\s+/g, " ").trim().slice(0, 1200)
    : "";
  const context = diagnostic.context
    ? diagnostic.context.replace(/\s+/g, " ").trim().slice(0, 400)
    : "";
  const fields = [
    `reason=${diagnostic.reason}`,
    `phase=${match.phase}`,
    `version=${match.version}`,
    diagnostic.requestId == null ? "" : `request=${diagnostic.requestId}`,
    diagnostic.elapsedMs == null ? "" : `elapsed=${Math.max(0, Math.round(diagnostic.elapsedMs))}ms`,
    diagnostic.fallback ? `fallback=${diagnostic.fallback}` : "",
    context ? `context=${context}` : "",
    detail ? `detail=${detail}` : "",
    stack ? `stack=${stack}` : "",
  ].filter(Boolean);
  return {
    ...match,
    log: [
      ...match.log,
      {
        id: `ai-recovery-${match.version}-${at}-${diagnostic.reason.replace(/[^a-z0-9-]+/gi, "-")}`,
        at,
        kind: "system",
        message: `Training AI recovery • ${fields.join(" • ")}`,
      },
    ],
  };
}

function conservativeChoiceAnswers(match: MatchState, playerId: string) {
  const choices: CardChoices = {};
  const pending = match.pendingChoice;
  if (!pending) return choices;
  for (const field of pending.schema.fields.filter((candidate) => (
    candidate.chooserId === playerId
  ))) {
    const scalar = ["number", "mode", "confirm"].includes(field.kind);
    const count = Math.min(field.maximum, Math.max(field.minimum, scalar ? 1 : 0));
    const enabled = field.options.filter(option => !option.disabled);
    const values = field.id === "confirmed" && enabled.some(option => option.id === "no")
      ? ["no"] : enabled.slice(0, count).map((option) => option.id);
    if (
      field.id === "discardCardIds"
      || field.id === "handCardIds"
      || field.id === "targetEnergyIds"
      || field.id === "orderedCardIds"
    ) {
      Object.assign(choices, { [field.id]: values });
    } else if (field.id === "xValue") {
      choices.xValue = Number(values[0] ?? 0);
    } else if (field.id === "confirmed") {
      choices.confirmed = values[0] !== "no";
    } else {
      Object.assign(choices, { [field.id]: values[0] });
    }
  }
  return choices;
}

/** Command-only fallback used by Training so recovery is journalled like every other action. */
export function recoverOpponentAiCommand(match: MatchState, playerId: string): GameCommand | null {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player || !opponentAiCanAct(match, playerId)) return null;
  if (match.pendingCoinFlip?.controllerId === playerId) return { type: "COMPLETE_COIN_FLIP" };
  if (playerCanResolvePendingDraw(match, playerId)) return { type: "DRAW_PENDING_CARD" };
  const pending = match.pendingChoice;
  if (pending?.schema.fields.some((field) => field.chooserId === playerId && !pending.answers[playerId])) {
    return { type: "SUBMIT_CARD_CHOICE", choices: conservativeChoiceAnswers(match, playerId) };
  }
  const triggerOrder = match.triggerOrders.find((request) => request.controllerId === playerId && !request.orderedIds);
  if (triggerOrder) {
    return { type: "ORDER_TRIGGERS", requestId: triggerOrder.id, orderedIds: triggerOrder.triggers.map((trigger) => trigger.id) };
  }
  if (match.pendingChoice || match.pendingCoinFlip || match.triggerOrders.some(request => !request.orderedIds)) return null;
  if (match.pendingEffectPlay) return recoverEffectPlayCommand(match, playerId);
  if (match.phase === "startingPlayer" && Date.now() >= match.startingPlayerRevealedAt) return { type: "BEGIN_CORE_PLACEMENT" };
  if (match.phase === "placement" && match.priority === playerId) {
    const used = new Set(match.placements.filter((placement) => placement.playerId === playerId).map((placement) => placement.core.id));
    const core = player.cores.find((candidate) => !used.has(candidate.id));
    const cell = legalPlacementCells(match)[0];
    return core && cell ? { type: "PLACE_CORE", coreId: core.id, cell } : null;
  }
  if (playerCanDrawTurnCard(match, playerId)) return { type: "DRAW_TURN_CARD" };
  if (canMakeEnergizeDecision(match, playerId)) {
    const cardId = recoveryEnergizeCardId(match, playerId);
    return { type: "ENERGIZE", cardId };
  }
  if (match.phase === "selection" && !match.selected[playerId]) {
    const bakuganId = recoveryBakuganId(match, playerId);
    return bakuganId ? { type: "SELECT_BAKUGAN", bakuganId } : null;
  }
  if (match.phase === "target" || match.phase === "reroll") {
    if (playerCanSelectRollTarget(match, playerId)) {
      const target = availableRollTargets(match)[0];
      return target ? { type: "SELECT_ROLL_TARGET", cell: target.cell } : null;
    }
    if (playerCanConfirmRoll(match, playerId)) return { type: "CONFIRM_ROLL" };
  }
  if (match.phase === "damage" && match.pendingLoser === playerId) {
    if (match.revealedFlip) return { type: "PLAY_DAMAGE_FLIP", choices: {} };
    if (match.pendingDamage > 0) return { type: "REVEAL_DAMAGE_FLIP" };
  }
  if (canPassPriority(match, playerId) && (match.phase !== "reset" || match.batch.length)) {
    return { type: "PASS_PRIORITY" };
  }
  if (match.phase === "handLimit" && match.priority === playerId) {
    const amount = Math.max(0, player.hand.length - maximumHandSizeForPlayer(match, playerId));
    return { type: "DISCARD_TO_HAND_LIMIT", cardIds: player.hand.slice(0, amount).map((card) => card.id) };
  }
  return null;
}

/**
 * A failed, empty, or timed-out tactical worker must not strand a Training
 * match. Use only deterministic legal actions here: optional priority windows
 * pass, while mandatory game windows take their simplest valid action.
 */
export function recoverOpponentAiFailure(
  match: MatchState,
  playerId: string,
): MatchState | null {
  const player = match.players.find((candidate) => candidate.id === playerId);
  if (!player || !opponentAiCanAct(match, playerId)) return null;

  try {
    if (match.pendingCoinFlip?.controllerId === playerId) {
      return completeCoinFlip(match, playerId);
    }
    if (playerCanResolvePendingDraw(match, playerId)) {
      return drawPendingCard(match, playerId);
    }
    const pending = match.pendingChoice;
    if (
      pending
      && pending.schema.fields.some((field) => (
        field.chooserId === playerId && !pending.answers[playerId]
      ))
    ) {
      return submitCardChoice(
        match,
        playerId,
        conservativeChoiceAnswers(match, playerId),
      );
    }

    const triggerOrder = match.triggerOrders.find((request) => (
      request.controllerId === playerId && !request.orderedIds
    ));
    if (triggerOrder) {
      return orderTriggers(
        match,
        playerId,
        triggerOrder.id,
        triggerOrder.triggers.map((trigger) => trigger.id),
      );
    }

    if (match.pendingEffectPlay) {
      const command = recoverEffectPlayCommand(match, playerId);
      if (command?.type === "PASS_PRIORITY") return skipPendingEffectPlay(match, playerId);
      if (command?.type === "PREPARE_CARD_PLAY") return prepareCardPlay(match, playerId, command.cardId, command.choices);
      return null;
    }
    if (
      match.phase === "startingPlayer"
      && Date.now() >= match.startingPlayerRevealedAt
    ) return beginCorePlacement(match);

    if (match.phase === "placement" && match.priority === playerId) {
      const used = new Set(
        match.placements
          .filter((placement) => placement.playerId === playerId)
          .map((placement) => placement.core.id),
      );
      const core = player.cores.find((candidate) => !used.has(candidate.id));
      const cell = legalPlacementCells(match)[0];
      return core && cell ? placeCore(match, playerId, core.id, cell) : null;
    }

    if (playerCanDrawTurnCard(match, playerId)) {
      return drawTurnCard(match, playerId);
    }
    if (canMakeEnergizeDecision(match, playerId)) {
      return energizeCard(match, playerId, recoveryEnergizeCardId(match, playerId));
    }
    if (match.phase === "selection" && !match.selected[playerId]) {
      const bakuganId = recoveryBakuganId(match, playerId);
      return bakuganId ? selectBakugan(match, playerId, bakuganId) : null;
    }
    if (match.phase === "target" || match.phase === "reroll") {
      if (playerCanSelectRollTarget(match, playerId)) {
        const target = availableRollTargets(match)[0];
        return target ? selectRollTarget(match, playerId, target.cell) : null;
      }
      if (playerCanConfirmRoll(match, playerId)) {
        return confirmRoll(match, playerId);
      }
    }
    if (match.phase === "damage" && match.pendingLoser === playerId) {
      if (match.revealedFlip) return resolveManualDamage(match, playerId);
      if (match.pendingDamage > 0) return flipDamageCard(match, playerId);
    }
    if (canPassPriority(match, playerId) && (match.phase !== "reset" || match.batch.length)) {
      return passPriority(match, playerId);
    }
    if (match.phase === "handLimit" && match.priority === playerId) {
      const amount = Math.max(0, player.hand.length - maximumHandSizeForPlayer(match, playerId));
      return discardToHandLimit(
        match,
        playerId,
        player.hand.slice(0, amount).map((card) => card.id),
      );
    }
  } catch {
    return null;
  }
  return null;
}
