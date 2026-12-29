import {combatants} from "../combatants";
import type {MatchState} from "../game";
import {requireCurrentSession} from "../session-version";
import {normalizeEnergyCardState} from "../rules/costs";
import {effectiveCardFactions} from "../rules/derived-characteristics";
import {ensureRulesState,normalizeRuleObjects} from "../rules/state";

export const cloneMatch = (state: MatchState): MatchState => JSON.parse(JSON.stringify(state));

export const normalizeMatchState = (input: MatchState): MatchState => {
  requireCurrentSession(input);
  const state = cloneMatch(input);
  ensureRulesState(state);
  normalizeRuleObjects(state);
  state.triggerOrders = Array.isArray(state.triggerOrders) ? state.triggerOrders : [];
  state.collectedEventKeys = Array.isArray(state.collectedEventKeys) ? state.collectedEventKeys : [];
  state.gameStartEventedGame = Number.isFinite(state.gameStartEventedGame) ? Number(state.gameStartEventedGame) : 0;
  state.informationEpoch = Number.isFinite(state.informationEpoch) ? Number(state.informationEpoch) : 0;
  state.priorityEpoch = Number.isFinite(state.priorityEpoch) ? Number(state.priorityEpoch) : 0;
  state.initialStartingPlayer = state.initialStartingPlayer || state.startingPlayer || state.players[0]?.id || "";
  state.startingPlayerRevealedAt = Number.isFinite(state.startingPlayerRevealedAt)
    ? Number(state.startingPlayerRevealedAt)
    : 0;
  state.batch = Array.isArray(state.batch) ? state.batch : [];
  state.passes = Array.isArray(state.passes) ? state.passes : [];
  state.placements = Array.isArray(state.placements) ? state.placements : [];
  state.pendingBrawlRetracts = Array.isArray(state.pendingBrawlRetracts) ? state.pendingBrawlRetracts : [];
  for (const player of state.players) {
    normalizeEnergyCardState(player, state.turn);
    const cores = new Map(player.cores.map(core => [core.id, core]));
    for (const placement of state.placements) {
      if (placement.playerId !== player.id) continue;
      const instance = cores.get(placement.core.id);
      if (instance) placement.core = instance;
    }
    const playedCards = [
      ...player.deckCards,
      ...player.hand,
      ...player.discard,
      ...player.energyZone,
      ...player.heroes,
      ...combatants(player).flatMap((bakugan) => [
        bakugan.character,
        ...bakugan.evoStack,
        ...(bakugan.bakuGear ?? []),
      ]),
      ...state.batch.filter((object) => object.controllerId === player.id).map((object) => object.card),
    ].filter((card) => card.playedTurn === state.turn);
    player.factionsPlayedThisTurn = [...new Set([
      ...(Array.isArray(player.factionsPlayedThisTurn) ? player.factionsPlayedThisTurn : []),
      ...playedCards.flatMap(effectiveCardFactions),
    ])];
    player.playedCardCostsThisTurn = playedCards.map((card) => card.cost === "X" ? 0 : card.cost);
    player.playedCardTypesThisTurn = playedCards.map((card) => card.type);
    player.playedCardMechanicsThisTurn = playedCards.flatMap((card) => card.mechanics ?? []);
  }
  state.selected = state.selected && typeof state.selected === "object" ? state.selected : {};
  state.targets = state.targets && typeof state.targets === "object" ? state.targets : {};
  state.rolls = state.rolls && typeof state.rolls === "object" ? state.rolls : {};
  state.coinFlipResults = state.coinFlipResults && typeof state.coinFlipResults === "object" ? state.coinFlipResults : {};
  if (state.pendingCoinFlip && typeof state.pendingCoinFlip !== "object") state.pendingCoinFlip = undefined;
  state.rerollOpenedByEffect = state.rerollOpenedByEffect && typeof state.rerollOpenedByEffect === "object" ? state.rerollOpenedByEffect : {};
  state.rerollTargetByEffect = state.rerollTargetByEffect && typeof state.rerollTargetByEffect === "object" ? state.rerollTargetByEffect : {};
  state.rerollUsage = state.rerollUsage && typeof state.rerollUsage === "object" ? state.rerollUsage : {};
  state.rerollSequence = Number.isFinite(state.rerollSequence) ? Number(state.rerollSequence) : 0;
  state.repeatRollAfterReroll = Boolean(state.repeatRollAfterReroll);
  if (state.pendingEffectDamageResume && typeof state.pendingEffectDamageResume !== "object") state.pendingEffectDamageResume = undefined;
  if (state.pendingRerollOpenEvent && typeof state.pendingRerollOpenEvent !== "object") state.pendingRerollOpenEvent = undefined;
  state.nextCardCostReduction = state.nextCardCostReduction && typeof state.nextCardCostReduction === "object" ? state.nextCardCostReduction : {};
  state.nextCardEmpowerReduction = state.nextCardEmpowerReduction && typeof state.nextCardEmpowerReduction === "object" ? state.nextCardEmpowerReduction : {};
  state.nextCardEmpowerFree = state.nextCardEmpowerFree && typeof state.nextCardEmpowerFree === "object" ? state.nextCardEmpowerFree : {};
  state.temporaryVictorDiscards = state.temporaryVictorDiscards && typeof state.temporaryVictorDiscards === "object" ? state.temporaryVictorDiscards : {};
  for (const roll of Object.values(state.rolls)) {
    roll.deviationRoll = Number.isFinite(roll.deviationRoll) ? roll.deviationRoll : roll.accuracyRoll * 100;
    roll.secondCoreRoll = Number.isFinite(roll.secondCoreRoll) ? roll.secondCoreRoll : roll.doubleRoll * 100;
    roll.doubleCore = typeof roll.doubleCore === "boolean" ? roll.doubleCore : roll.cores.length > 1;
    roll.path = Array.isArray(roll.path) ? roll.path : [];
    if(!Array.isArray(roll.capturedCoreTypes)||roll.capturedCoreTypes.length!==roll.cores.length||roll.capturedCoreTypes.some(t=>!["Fist","Flaming Fist","Shield","Magic Shield","Helix"].includes(t)))delete roll.capturedCoreTypes;
  }
  state.log = Array.isArray(state.log) ? state.log : [];
  return state;
};
