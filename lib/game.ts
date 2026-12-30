import { activeCombatant, combatants, findCombatant, createTemporaryCombatant } from "./combatants";
import { cardTypeMatches } from "./card-types";
import {COIN_PRESENTATION_MS} from "./coinTiming";
import {recordTemporaryCardStatModifier} from "./rules/temporary-modifiers";
import {cloneMatch} from "./engine/match-snapshot";
export {cloneMatch,normalizeMatchState} from "./engine/match-snapshot";
import { MATCH_STATE_SCHEMA } from "./session-version";
import { temporaryAmount } from "./rules/temporary";
import { traceEngine } from "./engine/execution-trace";
import {cardInteractionTarget,coreInteractionTarget,effectInteraction,mergeInteractionTargets,publicBakuganCard,publicPermanentCards,selectedInteractionTargets,type GameplayInteraction,type InteractionTarget} from "./gameplay-interactions";
import {
  buildChoiceSchema,
  buildChoiceSchemaFromSpecs,
  mergeChoiceAnswers,
  schemaHasLegalCompletion,
  schemaIsComplete,
  validateChoices,
} from "./rules/choices";
import { executeRuleProgram } from "./rules/executor";
import { compileCardEffect, type RuleAction, type RuleInstruction } from "./rules/effects";
import { ruleDefinitionForCard } from "./rules/catalogue";
import { activeUnchargedEnergyIds, beginCardPayment, cardPaymentModes, commitCardPayment, instabrawlCostFor, maximumPayableEnergy, normalizeEnergyCardState, payEnergyCost, prepareDeclaredEnergyPayment, rechargeEnergyCards, setEnergyCardChargeState, unchargeEnergyCards } from "./rules/costs";
import { canonicalEvoTargetAllowed } from "./rules/identity";
import { evaluateBakuganCharacteristics, prospectiveAttackDamage, ruleConditionActive } from "./rules/modifiers";
import { turnDrawCounts } from "./rules/turn-draw";
import { additionalTurnEnergizesForPlayer, actionCardsEnergizeUnchargedForPlayer } from "./rules/energize-permissions";
import { maximumHandSizeForPlayer } from "./rules/hand-limit";
import { playerIdsForScope, zoneOwnerIdsFor } from "./rules/primitives";
import { evaluateNumberValue, type EvaluationMoment, type NumberValue } from "./rules/values";
import { captureCardPlayValues, captureInstructionValues, captureRuleConditionValues } from "./rules/value-capture";
import { beginRuleObjectResolution, completeRuleObject, copyRuleObject, createRuleObject, negateRuleObject } from "./rules/objects";
import { applyReplacements, registerReplacement } from "./rules/replacements";
import { ensureRulesState, isRuleObject, normalizeRuleObjects, resetRulesStateForNextGame } from "./rules/state";
import type { AbilityDefinition, ContinuousModifier, PendingCardPlay, RuleActionResult, RuleCondition, RulesCardId, RulesState } from "./rules/model";
import { collectRuleTriggers, emitRuleEvent } from "./rules/triggers";
import { effectiveBakuganFactions, effectiveBakucoreCells, effectiveCardFactions } from "./rules/derived-characteristics";
import { cardHasMechanic, isDualWieldGear } from "./rules/baku-gear";
import { applyEnergyEntryVisibility } from "./energyVisibility";
import {
  BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE,
  PhysicalSimulationError,
  physicalRotationPhaseOpenCell,
  resolvePhysicalRollOutcome,
  simulatePhysicalRollStep,
} from "./rules/physical-simulation";
import {
  EngineRuntimeLimitError,
  MAX_PHYSICAL_ROLL_ATTEMPTS,
  consumePhysicalRollAttempt,
} from "./engine/limits";

// Backward-compatible server/test entry point. The interactive client imports
// the clearer manual-damage name directly.

export type Faction = "Pyrus" | "Aquos" | "Darkus" | "Haos" | "Ventus" | "Aurelus";
export type CoreType = "Fist" | "Flaming Fist" | "Shield" | "Magic Shield" | "Helix";
export type CardType = "Action" | "Flip" | "Flip Hero" | "Hero" | "Baku-Gear" | "Evo" | "Character" | "Geogan";

export type GameCard = {
  id: string;
  catalogId: string;
  /** Namespace of an unpublished printing in the isolated testing workspace. */
  testingDraft?: string;
  /** Immutable administrator-reviewed rule snapshot, pinned to this card instance. */
  publication?: { revision: number; definition: import("./rules/model").RuleDefinition };
  number: number;
  name: string;
  displayName: string;
  faction: Faction;
  factions: Faction[];
  type: CardType;
  cost: number | "X";
  rarity: string;
  effect: string;
  mechanics: string[];
  bPower: number | null;
  damage: number | null;
  coreTypes: CoreType[];
  evolvesFrom: string | null;
  art: string;
  source?: string;
  hasProvidedScan?: boolean;
  slug?: string;
  /** Stable rules identity shared by alternate physical printings. */
  constructionIdentity?: string;
  collectorNumber?: string;
  armorRating?: number;
  dropAccuracy?: number;
  doubleCoreChance?: number;
  fusionPairId?: string;
  fusionFace?: "a" | "b";
  /** Turn in which this physical card instance entered play. */
  playedTurn?: number;
  /** Turn in which this physical card instance was played with a free base Energy cost. */
  playedForFreeTurn?: number;
  /** This Hero was played through its temporary InstaBrawl payment route. */
  instabrawl?: boolean;
  /** Owner-only deadline for a card Energized from the top of the deck. */
  energyFaceRevealUntil?: number;
  /** Deadline for a temporary Sync reveal to remain public to opponents. */
  revealedToOpponentsUntil?: number;
};

export type Bakugan = {
  id: string;
  name: string;
  faction: Faction;
  bPower: number;
  damage: number;
  rollAccuracy: number;
  doubleCoreChance: number;
  art: string;
  character: GameCard;
  open: boolean;
  heldCoreCells: string[];
  evoStack: GameCard[];
  /** Baku-Gear cards attached to this Bakugan. */
  bakuGear?: GameCard[];
  /** Reverse Character face used by a two-card Fusion printing. */
  fusionCharacter?: GameCard;
  fused?: boolean;
  /** Turn in which this Bakugan most recently opened. */
  openedTurn?: number;
};

export type TemporaryCombatant = Bakugan & { cardOwnerId: string; replacedBakuganId: string };

export type CorePrinting = {
  id: string;
  set: "Battle Brawlers" | "Armored Alliance";
  number: number;
  art: string;
};

export type Core = {
  id: string;
  /** Immutable catalogue identity shared by physically separate copies. */
  catalogId?: string;
  set?: "Battle Brawlers" | "Armored Alliance";
  number: number;
  name: string;
  type: CoreType;
  bonus: number;
  damageBonus: number;
  frostStrike?: number;
  shadowStrike?: boolean;
  bakuGearCostReduction?: number;
  fusionBonus?: number;
  fusionDamageBonus?: number;
  fusionFrostStrike?: number;
  conditionalFactions?: Faction[];
  conditionalBonus?: number;
  conditionalDamage?: number;
  /** Alternate physical printings that share this catalogue core's rules. */
  printings?: CorePrinting[];
  art: string;
};

export type PlayerState = {
  id: string;
  name: string;
  bakugan: Bakugan[];
  /** Optional, separately owned combatant; never part of the three-member team. */
  temporaryCombatant?: TemporaryCombatant;
  cores: Core[];
  deck: number;
  deckCards: GameCard[];
  /** Public operation count only. Never infer a shuffle from hidden card identities. */
  deckShuffles?: number;
  hand: GameCard[];
  discard: GameCard[];
  energyZone: GameCard[];
  heroes: GameCard[];
  /** Produced but unspent Energy; shown by the Energy indicator. */
  energy: number;
  /** Energy cards currently horizontal / uncharged. */
  unchargedEnergyIds?: string[];
  /** Automatic Charge Step recharge prevention keyed by card id and turn. */
  energyRechargeLocks?: Record<string, number>;
  /** Player-wide automatic recharge restriction for the specified turn. */
  energyChargeStepBlockedTurn?: number;
  ready: boolean;
  connected: boolean;
  lastSeen: number;
  energizedThisTurn: boolean;
  /** Number of ordinary Energize Step card moves completed this turn. */
  energizeStepActionsThisTurn?: number;
  /** All actual Energize events this turn, including card effects. */
  energizedCardCountThisTurn?: number;
  cardsPlayedThisTurn: number;
  extraCardsDrawnThisTurn?: number;
  turnCardsDrawn?: number;
  stokedCardsThisTurn?: number;
  /** Printed Energy costs of cards this player has played during the current turn. */
  playedCardCostsThisTurn?: number[];
  /** Printed card types played this turn, in event order. */
  playedCardTypesThisTurn?: CardType[];
  /** Printed mechanics on cards played this turn, in event order. */
  playedCardMechanicsThisTurn?: string[];
  /** Distinct factions represented by cards this player has played this turn. */
  factionsPlayedThisTurn?: Faction[];
  /** Physical cards actually discarded from hand this turn (not merely put into discard). */
  discardedCardIdsThisTurn?: string[];
  /** Publicly revealed top-deck card awaiting a linked free-play decision. */
  revealedDeckCardId?: string;
  revealedDeckCardIds?:string[];
};

export type Placement = { playerId: string; core: Core; cell: string; order: number; attachedTo?: string; revealed?: boolean };
export type RollPathPoint = { x: number; y: number };
export type PhysicalCollisionDecision = {
  kind: "primary-contested" | "secondary-yielded";
  coreCell: string;
  winnerPlayerId: string;
  affectedPlayerId: string;
  policy: string;
};
export type RollResult =
  | "miss-closed"
  | "open-no-core"
  | "intended-core"
  | "overshoot"
  | "undershoot"
  | "skew-left"
  | "skew-right"
  | "path-intercept";
export type RollOutcome = {
  playerId: string;
  bakuganId: string;
  target: string;
  resolvedTarget: string;
  result: RollResult;
  cores: string[];
  /** Public type of each successfully collected Core at the time of this roll. */
  capturedCoreTypes?: CoreType[];
  accuracyRoll: number;
  deviationRoll: number;
  doubleRoll: number;
  secondCoreRoll: number;
  doubleCore: boolean;
  path: RollPathPoint[];
  note: string;
  /** Versioned digital-adaptation profile that interpreted the physical roll. */
  simulationProfileId?: string;
  /** One-based attempt number when every Bakugan remained closed and the step repeated. */
  attempt?: number;
  /** Structured contested-pickup decisions retained for replay and diagnostics. */
  collisionDecisions?: PhysicalCollisionDecision[];
  /** Present when this outcome replaced an earlier roll for the same selected Bakugan. */
  rerollSequence?: number;
  rerollSource?: string;
  deployment?: "drop";
  /** Public identity retained for a failed or departing temporary combatant. */
  combatantCard?: GameCard;
};

export type CardChoices = {
  /** Bakugan that created a trigger or receives an Evo; never an effect target. */
  sourceBakuganId?: string;
  targetBakuganId?: string;
  secondaryTargetBakuganId?: string;
  targetEffectId?: string;
  targetCardId?: string;
  /** Multiple selected in-play cards for mixed Hero/Baku-Gear operations. */
  targetCardIds?: string[];
  targetPlayerId?: string;
  targetHeroId?: string;
  targetEvoId?: string;
  targetEnergyId?: string;
  targetEnergyIds?: string[];
  coreCell?: string;
  secondaryCoreCell?: string;
  discardCardIds?: string[];
  handCardIds?: string[];
  orderedCardIds?: string[];
  deckCardId?: string;
  deckCardIds?: string[];
  /** Physical event card used by generic play-triggered copy effects. */
  eventCardId?: string;
  /** Card revealed from hand to satisfy a Sync clause. */
  syncCardId?: string;
  xValue?: number;
  mode?: string;
  /** Selected normal/alternative payment route for the current card play. */
  paymentMode?: string;
  /** Whether the controller chose the card's optional Empower payment. */
  empower?: boolean | string;
  stoke?: boolean | string;
  confirmed?: boolean;
  keepBakuGearId?: string;
  simultaneousAnswers?: Record<string, CardChoices>;
};

export type PendingReroll = {
  id: string;
  playerId: string;
  bakuganId: string;
  sourceEffectId?: string;
  sourceName: string;
  mandatory: boolean;
  deployment?: "drop";
  targetCell?: string;
  resumePriority: string;
  resumeDeadline: number;
  resumeStepLabel: string;
};

export type CoinFlipResult = "heads" | "tails";

export type CoinFlip = {
  id: string;
  result: CoinFlipResult;
  createdAt: number;
  resolveAt: number;
};

export type StartingPlayerCoinFlip = CoinFlip & {
  sides: Record<CoinFlipResult, string>;
};

export type PendingCoinFlip = CoinFlip & {
  controllerId: string;
  sourceEffectId: string;
  sourceName: string;
  resumePriority: string;
  resumeDeadline: number;
  resumeStepLabel: string;
};

export type PendingEffectDamageResume = {
  sourceEffectId: string;
  phase: Phase;
  priority: string;
  deadline: number;
  stepLabel: string;
};

export type PendingEffectPlay = {
  requiredBakuganId?: string;
  controllerId: string;
  sourceOwnerId: string;
  cardOwnerId: string;
  parentEffectId: string;
  instructionIndex: number;
  sourceName: string;
  free: boolean;
  optional: boolean;
  cardType?: CardType;
  excludedCardTypes?: CardType[];
  factions?: Faction[];
  cardMechanic?: string;
  cardName?: string;
  maximumCost?: number;
  resumePriority: string;
  resumeDeadline: number;
  resumeStepLabel: string;
};

export type PendingEffect = {
  id: string;
  controllerId: string;
  /** Physical owner of this card, which can differ from its resolving controller. */
  cardOwnerId?: string;
  card: GameCard;
  choices: CardChoices;
  kind: "card" | "trigger" | "copy";
  effect?: string;
  sourceId?: string;
  /** Event that created this trigger, used for timing and information redaction. */
  createdByEventId?: string;
  negated?: boolean;
  /** Public historical target observations, independent of mutable board locations. */
  previewTargets?: InteractionTarget[];
  /** Next compiled instruction to execute. Persisted so a choice can suspend resolution. */
  instructionIndex?: number;
  /** Clause-scoped answers keyed by compiled instruction index. */
  resolvedChoices?: Record<string, CardChoices>;
  /** Marks Dragonoid Maximus's unique alternate-win effect on the batch. */
  alternateWin?: boolean;
};

export type TriggerOrderRequest = {
  id: string;
  event: string;
  controllerId: string;
  triggerIds: string[];
  triggers: PendingEffect[];
  orderedIds?: string[];
};

export type UndoWindow = {
  actorId: string;
  action: "play-card";
  beforeVersion: number;
  afterVersion: number;
  batchObjectId: string;
  informationEpoch: number;
  priorityEpoch: number;
  /** True once preparation or resolution exposed information that cannot be put back. */
  irreversibleInformation: boolean;
  snapshot?: string;
};

export type Phase =
  | "lobby" | "startingPlayer" | "placement" | "draw" | "energize" | "selection" | "preRoll" | "target" | "reroll"
  | "power" | "victor" | "damage" | "postDamage" | "retract" | "endPlay" | "charge" | "reset"
  | "handLimit" | "result";

export type CardLogEvent = "played" | "effect";
export type MatchLogEntry = {
  id: string;
  at: number;
  kind: "game" | "random" | "system" | "connection";
  message: string;
  /** Structured card identity for visual history views. Optional for legacy snapshots. */
  cardCatalogId?: string;
  cardInstanceId?: string;
  cardEvent?: CardLogEvent;
  turn?: number;
  phase?: Phase;
  interaction?: GameplayInteraction;
  /** Player who played the card or controlled the resolving effect. */
  playerId?: string;
};

export type MatchState = {
  matchSchema: typeof MATCH_STATE_SCHEMA;
  id: string;
  code: string;
  format: "bo1" | "bo3";
  version: number;
  gameNumber: number;
  turn: number;
  series: Record<string, number>;
  seriesEnd?: import("./match-result-navigation").SeriesEnd;
  completedGames?: import("./match-result-navigation").CompletedGame[];
  phase: Phase;
  stepLabel: string;
  players: PlayerState[];
  startingPlayer: string;
  priority: string;
  placementTurn: number;
  placements: Placement[];
  selected: Record<string, string>;
  targets: Record<string, string>;
  rolls: Record<string, RollOutcome>;
  pendingReroll?: PendingReroll;
  pendingCoinFlip?: PendingCoinFlip;
  coinFlipResults: Record<string, CoinFlipResult>;
  pendingEffectDamageResume?: PendingEffectDamageResume;
  /** Effect-originated hand play currently delegated to the normal Hand/Action HUD. */
  pendingEffectPlay?: PendingEffectPlay;
  pendingRerollOpenEvent?: { playerId: string; bakuganId: string; sourceEffectId?: string };
  rerollOpenedByEffect: Record<string, boolean>;
  rerollTargetByEffect: Record<string, string>;
  rerollUsage: Record<string, number>;
  rerollSequence: number;
  repeatRollAfterReroll: boolean;
  nextCardCostReduction: Record<string, number>;
  /** One-shot reductions that apply only to the next card's Empower cost. */
  nextCardEmpowerReduction: Record<string, number>;
  /** One-shot permission that makes the next card's Empower cost free. */
  nextCardEmpowerFree: Record<string, boolean>;
  temporaryVictorDiscards: Record<string, { controllerId: string; sourceName: string; amount: number }>;
  passes: string[];
  batch: PendingEffect[];
  rules?: RulesState;
  pendingChoice?: import("./rules/choices").PendingCardChoice;
  triggerOrders: TriggerOrderRequest[];
  collectedEventKeys: string[];
  /** Game number whose start-of-game event has already been staged. */
  gameStartEventedGame?: number;
  informationEpoch: number;
  priorityEpoch: number;
  undoWindow?: UndoWindow;
  initialStartingPlayer: string;
  startingPlayerRevealedAt: number;
  startingPlayerCoinFlip?: StartingPlayerCoinFlip;
  /** Opt-in for managed games; old snapshots and engine simulations retain their original semantics. */
  openingReadinessRequired?: boolean;
  /** Server-clock leases scoped to the current game. Present only while awaiting the battlefield. */
  openingGameplayReady?: Record<string, number>;
  drawPreparedTurn?: number;
  drawReadyAt?: number;
  drawDeadline?: number;
  drawnPlayerIds?: string[];
  drawRemainingByPlayer?: Record<string, number>;
  victorByDamage: boolean;
  pendingDamage: number;
  cardsFlippedThisAttack?: number;
  pendingLoser: string;
  damageOrigin: string;
  damageFaction?: Faction;
  /** All factions on an effect-created attack; legacy single-faction state remains supported. */
  damageFactions?: Faction[];
  revealedFlip?: GameCard;
  /** A revealed Flip's pre-payment abilities run before either Play or Skip.
   * The reduction is bound to this physical instance and never to the next card. */
  flipPrePayment?: { cardId: string; controllerId: string; objectIds: string[]; reduction: number; ready: boolean };
  teamAttack: boolean;
  pendingBrawlRetracts: string[];
  delayedRetracts: string[];
  copyNextAction: Record<string, number>;
  brawlWinner: string;
  winner: string;
  resultReason: string;
  /** Players who have acknowledged the current completed game before the series lobby opens. */
  resultAcknowledgedBy?: string[];
  /** Source deck and available alternatives used by local Training lobby selection. */
  trainingAiDeckRecord?: import("./data").DeckRecord;
  trainingAiDeckPool?: import("./data").DeckRecord[];
  /** Administrator-selected Training AI resource used when this match began. */
  trainingAiDeck?: {
    resourceId: string;
    configurationRevision: number;
  };
  deadline: number;
  log: MatchLogEntry[];
};

// Stable axial IDs preserve every previously valid position.
export const HIDE_MATRIX_RADIUS = 5;
export const HEX_CELLS = Array.from({ length: HIDE_MATRIX_RADIUS * 2 + 1 }, (_, qIndex) => qIndex - HIDE_MATRIX_RADIUS).flatMap((q) =>
  Array.from({ length: HIDE_MATRIX_RADIUS * 2 + 1 }, (_, rIndex) => rIndex - HIDE_MATRIX_RADIUS)
    .filter((r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) <= HIDE_MATRIX_RADIUS)
    .map((r) => ({ id: `h${q + 3}-${r + 3}`, q, r })),
);
export const CENTER_CELL = "h3-3";
const secureRandomInt = (maximum: number) => {
  if (maximum <= 1) return 0;
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const limit = Math.floor(0x1_0000_0000 / maximum) * maximum;
    const value = new Uint32Array(1);
    do cryptoApi.getRandomValues(value); while (value[0] >= limit);
    return value[0] % maximum;
  }
  return Math.floor(Math.random() * maximum);
};
export const uid = () => globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${secureRandomInt(0x1_0000_0000).toString(36)}`;

export const SYNC_REVEAL_DURATION_MS = 10_000;

const PHASE_TIMERS: Record<Phase, number> = {
  lobby: 60, startingPlayer: 8, placement: 45, draw: 35, energize: 35, selection: 35, preRoll: 30, target: 30, reroll: 30,
  power: 40, victor: 30, damage: 35, postDamage: 25, retract: 10, endPlay: 35, charge: 2, reset: 2,
  handLimit: 40, result: 120,
};
const deadlineFor = (phase: Phase) => Date.now() + PHASE_TIMERS[phase] * 1000;
const distance = (a: { q: number; r: number }, b: { q: number; r: number }) =>
  (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs((a.q + a.r) - (b.q + b.r))) / 2;
const cellAt = (id: string) => HEX_CELLS.find((cell) => cell.id === id);
const entry = (
  state: MatchState,
  kind: MatchLogEntry["kind"],
  message: string,
  card?: Pick<GameCard, "catalogId" | "id">,
  cardEvent?: CardLogEvent,
  playerId?: string,
  interaction?: GameplayInteraction,
) => {
  state.log.push({
    id: `${Date.now()}-${state.log.length}-${Math.random().toString(36).slice(2, 5)}`,
    at: Date.now(),
    kind,
    message,
    turn: state.turn,
    phase: state.phase,
    ...(interaction ? {interaction} : {}),
    ...(card && cardEvent ? {
      cardCatalogId: card.catalogId,
      cardInstanceId: card.id,
      cardEvent,
    } : {}),
    ...(playerId ? { playerId } : {}),
  });
};
const withVersion = (state: MatchState) => {
  advanceRevealedFlipPreparation(state);
  // Energize-triggered abilities enter the Batch during the Energize Step.
  // Do not advance to Selection until all players finish their decisions AND
  // the pending Batch, choice and effect-Draw queue have finished resolving.
  if (state.phase === "energize" && state.players.every((player) => player.energizedThisTurn)
    && state.batch.length === 0 && state.triggerOrders.length === 0
    && !state.pendingChoice && !hasQueuedEffectDraw(state)) {
    setPhase(state, "selection", "Roll Phase • Selection Step", state.startingPlayer);
  }
  state.version += 1;
  return state;
};


function normalizedCardName(value: string) {
  return value
    .replace(/[\[\]]/g, "")
    .replace(/^(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function cardMatchesEffectPlayOpportunity(
  state: MatchState,
  opportunity: PendingEffectPlay,
  card: GameCard,
) {
  const owner = state.players.find((candidate) => candidate.id === opportunity.sourceOwnerId);
  if (!owner?.hand.some((candidate) => candidate.id === card.id)) return false;
  if (opportunity.cardType && !cardTypeMatches(card.type, opportunity.cardType)) return false;
  if (opportunity.excludedCardTypes?.some((type) => cardTypeMatches(card.type, type))) return false;
  if (opportunity.factions?.length && !effectiveCardFactions(card).some((faction) => opportunity.factions!.includes(faction))) return false;
  if (opportunity.cardMechanic && !cardHasMechanic(card, opportunity.cardMechanic)) return false;
  if (opportunity.cardName) {
    const wanted = normalizedCardName(opportunity.cardName);
    if (![card.displayName, card.name].some((value) => normalizedCardName(value) === wanted)) return false;
  }
  const printedCost = card.cost === "X" ? Number.POSITIVE_INFINITY : card.cost;
  if (opportunity.maximumCost != null && (card.cost==="X"&&opportunity.free ? 0 : printedCost) > opportunity.maximumCost) return false;
  if (card.type === "Geogan" && !geoganPlayTimingLegal(state, opportunity.controllerId)) return false;
  if (card.type === "Evo") {
    const definition = ruleDefinitionForCard(card);
    if (!owner.bakugan.some((bakugan) => canonicalEvoTargetAllowed(definition, bakugan))) return false;
  }
  return true;
}

export function effectPlayCardIsLegal(
  state: MatchState,
  playerId: string,
  card: GameCard,
) {
  const opportunity = state.pendingEffectPlay;
  return Boolean(
    opportunity
    && opportunity.controllerId === playerId
    && opportunity.sourceOwnerId === playerId
    && cardMatchesEffectPlayOpportunity(state, opportunity, card)
  );
}

const otherPlayer = (state: MatchState, playerId: string) => state.players.find((player) => player.id !== playerId)!;
const playerById = (state: MatchState, playerId: string) => state.players.find((player) => player.id === playerId)!;
export const syncRevealIsActive = (card: GameCard, now = Date.now()) => (
  Number.isFinite(card.revealedToOpponentsUntil) && Number(card.revealedToOpponentsUntil) > now
);
export const clearSyncReveals = (state: MatchState) => {
  for (const player of state.players) {
    for (const card of player.hand) {
      delete card.revealedToOpponentsUntil;
    }
  }
};
function shuffleDeckDuringPlay(player:PlayerState){
  shuffle(player.deckCards);
  player.deckShuffles=(player.deckShuffles??0)+1;
}
const syncDeck = (player: PlayerState) => { player.deck = player.deckCards.length; };
export const recordCardPlayedForTurn = (player: PlayerState, card: GameCard, turn: number) => {
  card.playedTurn = turn;
  player.cardsPlayedThisTurn += 1;
  player.playedCardCostsThisTurn = [...(player.playedCardCostsThisTurn ?? []), card.cost === "X" ? 0 : card.cost];
  player.playedCardTypesThisTurn = [...(player.playedCardTypesThisTurn ?? []), card.type];
  player.playedCardMechanicsThisTurn = [...(player.playedCardMechanicsThisTurn ?? []), ...(card.mechanics ?? [])];
  player.factionsPlayedThisTurn = [...new Set([
    ...(player.factionsPlayedThisTurn ?? []),
    ...effectiveCardFactions(card),
  ])];
};
const drawCards = (state: MatchState, player: PlayerState, amount: number) => {
  if (amount > 0) {
    state.informationEpoch += 1;
    if (state.undoWindow) state.undoWindow.irreversibleInformation = true;
    state.undoWindow = undefined;
  }
  for (let index = 0; index < amount; index += 1) {
    const card = player.deckCards.shift();
    if (!card) { entry(state, "game", `${player.name} could not draw because their deck is empty.`); break; }
    player.hand.push(card);
  }
  syncDeck(player);
};

const discardFromHand = (state: MatchState, player: PlayerState, amount: number, selected: string[] = []) => {
  const ids = selected.length ? selected : player.hand.slice(0, amount).map((card) => card.id);
  const discarded: GameCard[] = [];
  for (const id of ids.slice(0, amount)) {
    const index = player.hand.findIndex((card) => card.id === id);
    if (index >= 0) {
      const [card] = player.hand.splice(index, 1);
      player.discard.push(card);
      discarded.push(card);
      player.discardedCardIdsThisTurn = [...new Set([...(player.discardedCardIdsThisTurn ?? []), card.id])];
    }
  }
  entry(state, "game", `${player.name} discarded ${Math.min(amount, ids.length)} card${amount === 1 ? "" : "s"}.`);
  const active = activeBakugan(state, player.id);
  emitGameEvent(state, {
    id: `${state.turn}:discard:${discarded.map((card) => card.id).join(",")}:${state.version}`,
    type: "discard",
    playerId: player.id,
    targetBakuganId: active?.id,
    sourceCards: discarded,
  });
  if (player.hand.length === 0) emitGameEvent(state, {
    id: `${state.turn}:hand-empty:${player.id}:${state.version}`,
    type: "hand-empty",
    playerId: player.id,
  });
};

const shuffle = <T,>(values: T[]) => {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swap = secureRandomInt(index + 1); [values[index], values[swap]] = [values[swap], values[index]];
  }
};

const setPhase = (state: MatchState, phase: Phase, label: string, priority = state.startingPlayer) => {
  if (phase === "energize") clearSyncReveals(state);
  state.phase = phase; state.stepLabel = label; state.priority = priority; state.passes = []; state.deadline = deadlineFor(phase);
};

export const createMatch = (code: string, format: "bo1" | "bo3", players: PlayerState[]): MatchState => {
  const startingPlayer = players[0]?.id ?? "";
  return {
    matchSchema: MATCH_STATE_SCHEMA, id: uid(), code, format, version: 1, gameNumber: 1, turn: 0,
    series: Object.fromEntries(players.map((player) => [player.id, 0])), phase: "lobby", stepLabel: "Players ready",
    players, startingPlayer, initialStartingPlayer: startingPlayer, startingPlayerRevealedAt: 0,
    priority: startingPlayer, placementTurn: 0, placements: [], selected: {}, targets: {}, rolls: {},
    coinFlipResults: {}, rerollOpenedByEffect: {}, rerollTargetByEffect: {}, rerollUsage: {}, rerollSequence: 0, repeatRollAfterReroll: false, nextCardCostReduction: {}, nextCardEmpowerReduction: {}, nextCardEmpowerFree: {}, temporaryVictorDiscards: {},
    passes: [], batch: [], victorByDamage: false,
    pendingDamage: 0, pendingLoser: "", damageOrigin: "", teamAttack: false, pendingBrawlRetracts: [], delayedRetracts: [], copyNextAction: {}, brawlWinner: "", winner: "", resultReason: "",
    triggerOrders: [], collectedEventKeys: [], gameStartEventedGame: 0, informationEpoch: 0, priorityEpoch: 0,
    deadline: deadlineFor("lobby"),
    log: [{ id: "start", at: Date.now(), kind: "system", message: `Match ${code} created • ${format.toUpperCase()} • complete Battle Planet rules` }],
  };
};

const flipCoin = (): CoinFlipResult => secureRandomInt(2) === 0 ? "heads" : "tails";

export const OPENING_READY_LEASE_MS = 12_000;
export const OPENING_COIN_START_LEAD_MS = 750;

function startOpeningCoinFlip(state: MatchState, result: CoinFlipResult, leadMs = 0) {
  const [heads, tails] = state.players;
  const sides = { heads: heads.id, tails: tails.id };
  const createdAt = Date.now() + leadMs;
  const resolveAt = createdAt + COIN_PRESENTATION_MS;
  delete state.openingGameplayReady;
  const firstPlacer = sides[result];

  state.startingPlayerCoinFlip = {
    id: `${state.id}:opening-coin:${state.gameNumber}`,
    result,
    sides,
    createdAt,
    resolveAt,
  };
  state.initialStartingPlayer = firstPlacer;
  state.startingPlayer = firstPlacer;
  state.startingPlayerRevealedAt = resolveAt;
  setPhase(state, "startingPlayer", "Coin flip for first BakuCore placement", firstPlacer);
  state.deadline = resolveAt + 30_000;
  state.informationEpoch += 1;
  entry(state, "random", `Opening coin flip (starting-player selection): ${result}. ${playerById(state, firstPlacer).name} places the first BakuCore.`);
}

function prepareOpeningCoinFlip(state: MatchState, legacyResult?: CoinFlipResult) {
  if (!state.openingReadinessRequired) { startOpeningCoinFlip(state, legacyResult ?? flipCoin()); return; }
  state.startingPlayerCoinFlip = undefined;
  state.startingPlayerRevealedAt = 0;
  state.openingGameplayReady = {};
  setPhase(state, "startingPlayer", "Waiting for both players to enter the battlefield", state.players[0]?.id);
  // This is a presence wait, not a rules decision deadline. Recovery/abandonment
  // remains owned by the managed lobby and match coordinators.
  state.deadline = Date.now() + 120_000;
}

export function openingSeatReady(state: MatchState, playerId: string, now = Date.now()) {
  if (playerId === "training-bot") return true;
  const at = state.openingGameplayReady?.[playerId];
  return typeof at === "number" && now - at < OPENING_READY_LEASE_MS;
}

export function acknowledgeOpeningGameplay(input: MatchState, playerId: string, gameNumber: number) {
  if (input.phase !== "startingPlayer" || !input.openingGameplayReady || gameNumber !== input.gameNumber || !input.players.some(player => player.id === playerId)) {
    throw new Error("This game is not waiting for gameplay readiness.");
  }
  const state = cloneMatch(input);
  const now = Date.now();
  state.openingGameplayReady![playerId] = now;
  if (state.players.length === 2 && state.players.every(player => openingSeatReady(state, player.id, now))) {
    startOpeningCoinFlip(state, flipCoin(), OPENING_COIN_START_LEAD_MS);
  }
  return withVersion(state);
}

export const setReady = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input); const player = playerById(state, playerId);
  if (!player || state.phase !== "lobby") throw new Error("Ready is not legal now.");
  const ranked = (state as MatchState & {ranked?:{deckSize?:number}}).ranked;
  const expectedSize = ranked ? ranked.deckSize ?? 50 : 40;
  const expectedHand = Math.min(5, expectedSize);
  if (player.bakugan.length !== 3 || player.cores.length !== 6 || player.deckCards.length !== expectedSize - expectedHand || player.hand.length !== expectedHand) throw new Error(`Lock a legal ${expectedSize}-card deck, three Bakugan, and six matching BakuCores.`);
  player.ready = true; player.lastSeen = Date.now(); entry(state, "system", `${player.name} locked a legal deck.`);
  if (state.players.length === 2 && state.players.every((candidate) => candidate.ready)) {
    prepareOpeningCoinFlip(state);
  }
  return withVersion(state);
};

export const beginCorePlacement = (input: MatchState, now = Date.now()) => {
  const state = cloneMatch(input);
  if (state.phase !== "startingPlayer") throw new Error("Starting-player selection is not active.");
  if (state.openingGameplayReady) throw new Error("Waiting for both players to enter the battlefield.");
  if (now < state.startingPlayerRevealedAt) throw new Error("The starting-player reveal animation is still running.");
  state.startingPlayerCoinFlip = undefined;
  setPhase(state, "placement", "BakuCore placement 1 / 12", state.initialStartingPlayer);
  entry(state, "game", `${playerById(state, state.initialStartingPlayer).name} places the first BakuCore in the centre.`);
  return withVersion(state);
};

export const legalPlacementCells = (state: MatchState) => {
  if (!state.placements.length) return [CENTER_CELL];
  const occupied = new Set(state.placements.map((placement) => placement.cell));
  return HEX_CELLS.filter((cell) => !occupied.has(cell.id) && state.placements.some((placement) => {
    const other = cellAt(placement.cell); return other && distance(cell, other) === 1;
  })).map((cell) => cell.id);
};

export const placeCore = (input: MatchState, playerId: string, coreId: string, cell: string) => {
  const state = cloneMatch(input);
  if (state.phase !== "placement" || state.priority !== playerId) throw new Error("It is not your placement turn.");
  if (!legalPlacementCells(state).includes(cell)) throw new Error("That Core position is not legal on the connected hex grid.");
  const player = playerById(state, playerId); const core = player.cores.find((candidate) => candidate.id === coreId);
  if (!core || state.placements.some((placement) => placement.playerId === playerId && placement.core.id === coreId)) throw new Error("Choose an unused BakuCore.");
  state.placements.push({ playerId, core, cell, order: state.placements.length + 1 });
  entry(state, "game", `${player.name} placed a face-down BakuCore.`); state.placementTurn += 1;
  if (state.placements.length === 12) {
    state.startingPlayer = playerId;
    state.priority = playerId;
    beginTurn(state);
    entry(state, "game", `The twelve-Core Hide Matrix is complete. ${player.name} placed the final BakuCore and is the first turn's starting player.`);
  } else {
    state.priority = otherPlayer(state, playerId).id; state.stepLabel = `BakuCore placement ${state.placements.length + 1} / 12`; state.deadline = deadlineFor("placement");
  }
  return withVersion(state);
};

const beginTurn = (state: MatchState) => {
  state.turn += 1; state.startingPlayer = state.brawlWinner || state.startingPlayer; state.priority = state.startingPlayer;
  const rules = ensureRulesState(state);
  rules.delayedCardTriggers = [];
  rules.scheduledActions = [];
  rules.costModifiers = [];
  delete rules.damageResume;
  rules.modifiers = rules.modifiers.filter(modifier => modifier.duration !== "turn");
  state.selected = {}; state.targets = {}; state.rolls = {}; state.pendingReroll = undefined; state.pendingCoinFlip = undefined; state.coinFlipResults = {}; state.pendingEffectDamageResume = undefined; state.pendingRerollOpenEvent = undefined; state.rerollOpenedByEffect = {}; state.rerollTargetByEffect = {}; state.rerollUsage = {}; state.rerollSequence = 0; state.repeatRollAfterReroll = false; state.nextCardCostReduction = {}; state.nextCardEmpowerReduction = {}; state.nextCardEmpowerFree = {}; state.temporaryVictorDiscards = {};
  ensureRulesState(state).ignoreArmorRating = {};
  ensureRulesState(state).armorDamageReducedThisTurn = {};
  state.batch = []; state.victorByDamage = false; state.pendingDamage = 0;
  state.pendingLoser = ""; state.damageOrigin = ""; state.revealedFlip = undefined; state.teamAttack = false; state.pendingBrawlRetracts = []; state.delayedRetracts = []; state.winner = "";
  state.collectedEventKeys = [];
  for (const player of state.players) {
    player.energy = 0;
    normalizeEnergyCardState(player, state.turn);
    player.energizedThisTurn = false; player.energizeStepActionsThisTurn = 0; player.energizedCardCountThisTurn = 0; player.cardsPlayedThisTurn = 0; player.extraCardsDrawnThisTurn = 0; player.turnCardsDrawn = 0; player.stokedCardsThisTurn = 0;
    player.playedCardCostsThisTurn = []; player.playedCardTypesThisTurn = []; player.playedCardMechanicsThisTurn = []; player.factionsPlayedThisTurn = []; player.discardedCardIdsThisTurn = [];
  }
  const now = Date.now();
  const drawCounts = turnDrawCounts(state);
  state.drawPreparedTurn = state.turn;
  state.drawReadyAt = now + (state.turn === 1 ? 3_000 : 0);
  state.drawDeadline = state.drawReadyAt + PHASE_TIMERS.draw * 1_000;
  state.drawnPlayerIds = [];
  state.drawRemainingByPlayer = drawCounts;
  setPhase(state, "draw", state.turn === 1 ? `Turn ${state.turn} • Draw Step begins in 3 seconds` : `Turn ${state.turn} • Draw Step`, state.startingPlayer);
  state.deadline = state.drawDeadline;
  const drawSummary = state.players.map((player) => {
    const count = drawCounts[player.id] ?? 1;
    return `${player.name} has ${count} explicit Draw action${count === 1 ? "" : "s"}`;
  }).join("; ");
  entry(state, "game", `Turn ${state.turn} began. ${drawSummary}.`);
  if (state.turn === 1 && state.gameStartEventedGame !== state.gameNumber) {
    state.gameStartEventedGame = state.gameNumber;
    emitGameEvent(state, {
      id: `game-start:${state.gameNumber}`,
      type: "game-started",
      playerId: "*",
      playerIds: state.players.map((player) => player.id),
    });
  }
};

export const energizeCard = (input: MatchState, playerId: string, cardId?: string) => {
  const state = cloneMatch(input); const player = playerById(state, playerId);
  if (state.phase !== "energize" || player.energizedThisTurn) throw new Error("Your Energize decision is already complete.");
  if (cardId) {
    const index = player.hand.findIndex((card) => card.id === cardId); if (index < 0) throw new Error("Choose a card in your hand.");
    const [card] = player.hand.splice(index, 1);
    applyEnergyEntryVisibility([card], "hand");
    player.energyZone.push(card);
    setEnergyCardChargeState(state, player.id, [card.id], "charged");
    player.energizeStepActionsThisTurn = (player.energizeStepActionsThisTurn ?? 0) + 1;
    emitEnergizedEvents(state, player, [card], `${state.turn}:energize:${player.id}:${card.id}`, "hand");
    entry(state, "game", `${player.name} Energized a card face down.`);
    const allowedMoves = 1 + additionalTurnEnergizesForPlayer(state, player.id);
    // A live extra-Energize Hero grants another optional decision. Declining
    // that decision finishes the Step; leaving no hand cards also finishes it.
    player.energizedThisTurn = player.energizeStepActionsThisTurn >= allowedMoves || player.hand.length === 0;
  } else {
    entry(state, "game", `${player.name} declined to Energize.`);
    player.energizedThisTurn = true;
  }
  return withVersion(state);
};

const retractBakugan = (state: MatchState, bakugan: Bakugan) => {
  bakugan.open = false;
  for (const cell of bakugan.heldCoreCells) {
    const placement = state.placements.find((candidate) => candidate.cell === cell); if (placement) delete placement.attachedTo;
  }
  bakugan.heldCoreCells = [];
};

export const selectBakugan = (input: MatchState, playerId: string, bakuganId: string) => {
  const state = cloneMatch(input); const player = playerById(state, playerId);
  if (state.phase !== "selection") throw new Error("Bakugan selection is not legal now.");
  if (!player.bakugan.some((bakugan) => !bakugan.open)) player.bakugan.forEach((bakugan) => retractBakugan(state, bakugan));
  const bakugan = player.bakugan.find((candidate) => candidate.id === bakuganId);
  if (!bakugan || bakugan.open) throw new Error("Choose a closed Bakugan.");
  state.selected[playerId] = bakuganId; entry(state, "game", `${player.name} selected a closed Bakugan.`);
  emitGameEvent(state, { id: `${state.turn}:select:${playerId}:${bakuganId}`, type: "select", playerId, targetBakuganId: bakuganId });
  if (state.players.every((candidate) => state.selected[candidate.id])) {
    setPhase(state, "preRoll", "Roll Phase • Pre-roll priority", state.startingPlayer);
    entry(state, "game", "Both players selected. The pre-roll priority window is open.");
  }
  return withVersion(state);
};

export const rotationPhaseOpenCell = (
  state: MatchState,
  playerId: string,
  targetCell: string,
) => physicalRotationPhaseOpenCell(
  state,
  HEX_CELLS,
  playerId,
  targetCell,
  BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE,
);

export const resolveRollOutcome = (
  state: MatchState,
  player: PlayerState,
  randomRoll: (maximum: number) => number = secureRandomInt,
): RollOutcome => resolvePhysicalRollOutcome(
  state,
  HEX_CELLS,
  player,
  randomRoll,
  BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE,
);

const performRolls = (state: MatchState) => {
  const simulation = (() => {
    try {
      return simulatePhysicalRollStep(
        state,
        HEX_CELLS,
        secureRandomInt,
        BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE,
        { onAttempt: () => consumePhysicalRollAttempt() },
      );
    } catch (error) {
      if (error instanceof PhysicalSimulationError && error.code === "ROLL_ATTEMPT_LIMIT") {
        throw new EngineRuntimeLimitError(
          "physicalRollAttempts",
          MAX_PHYSICAL_ROLL_ATTEMPTS,
          MAX_PHYSICAL_ROLL_ATTEMPTS + 1,
        );
      }
      throw error;
    }
  })();
  for (const attempt of simulation.attempts) {
    for (const roll of attempt.outcomes) {
      entry(
        state,
        "random",
        `${playerById(state, roll.playerId).name}: physical ${simulation.profileId} attempt ${attempt.attempt}, accuracy ${roll.accuracyRoll}/100, double ${roll.doubleRoll}/100 → ${roll.result}. ${roll.note}`,
      );
    }
    if (attempt.repeated) {
      entry(
        state,
        "game",
        `Physical roll attempt ${attempt.attempt} left every Bakugan closed. The Rolling Step repeats under ${simulation.profileId}.`,
      );
    }
  }
  for (const decision of simulation.collisionDecisions) {
    entry(
      state,
      "game",
      `Physical collision on ${decision.coreCell}: ${playerById(state, decision.winnerPlayerId).name} kept the pickup; ${playerById(state, decision.affectedPlayerId).name} was resolved by ${decision.policy}.`,
    );
  }
  const outcomes = simulation.outcomes;
  state.informationEpoch += 1;
  state.undoWindow = undefined;
  const openedPlayerIds: string[] = [];
  for (const roll of outcomes) {
    captureRollCoreTypes(state,roll);
    state.rolls[roll.playerId] = roll;
    const player = playerById(state, roll.playerId);
    const bakugan = player.bakugan.find((candidate) => candidate.id === roll.bakuganId)!;
    // A fresh roll replaces the selected Bakugan's prior physical Core state.
    // This keeps an open-without-a-Core result from retaining stale Core
    // membership and incorrectly satisfying printed [MS]/[FF]/etc. abilities.
    retractBakugan(state, bakugan);
    bakugan.open = roll.result !== "miss-closed";
    if (bakugan.open) {
      openedPlayerIds.push(player.id);
      (bakugan as Bakugan & { openedTurn?: number }).openedTurn = state.turn;
      for (const cell of roll.cores) {
        const placement = state.placements.find((candidate) => candidate.cell === cell);
        if (placement) placement.attachedTo = bakugan.id;
      }
      bakugan.heldCoreCells.push(...roll.cores.filter((cell) => !bakugan.heldCoreCells.includes(cell)));
    }
  }
  setPhase(state, "power", "Brawl Phase • Power Step", state.startingPlayer);
  emitGameEvent(state, {
    id: `${state.turn}:open:${state.informationEpoch}:${openedPlayerIds.sort().join("+")}`,
    type: "open",
    playerId: "*",
    playerIds: openedPlayerIds,
  });
};
function captureRollCoreTypes(state:MatchState,roll:RollOutcome){
  const types=roll.cores.map(cell=>state.placements.find(p=>p.cell===cell)?.core.type);
  if(types.every((type):type is CoreType=>Boolean(type)))roll.capturedCoreTypes=types;
}
export const targetCore = (input: MatchState, playerId: string, cell: string) => {
  const state = cloneMatch(input);
  if (state.phase !== "target" || !state.placements.some((placement) => placement.cell === cell && !placement.attachedTo)) throw new Error("Choose an available Core in the Hide Matrix.");
  state.targets[playerId] = cell; entry(state, "game", `${playerById(state, playerId).name} locked a secret target.`);
  if (state.players.every((player) => state.targets[player.id])) performRolls(state);
  return withVersion(state);
};

const activeBakugan = activeCombatant;
const topCard = (bakugan: Bakugan) => bakugan.evoStack.at(-1) ?? (bakugan.fused ? bakugan.fusionCharacter : undefined) ?? bakugan.character;

const DRAGONOID_MAXIMUS_CARD_ID = "ex-2";
const DRAGONOID_MAXIMUS_REQUIRED_HEROES = ["Dan", "Wynton", "Lia"];

export function alternateWinEffectPending(
  state: Pick<MatchState, "batch"> | null | undefined,
) {
  return Boolean(state?.batch.some((effect) => effect.alternateWin));
}

function stageDragonoidMaximusWinEffect(state: MatchState) {
  if (state.phase === "result" || alternateWinEffectPending(state)) return false;
  for (const owner of state.players) {
    const sourceBakugan = owner.bakugan.find((bakugan) => (
      bakugan.evoStack.at(-1)?.catalogId === DRAGONOID_MAXIMUS_CARD_ID
    ));
    const source = sourceBakugan?.evoStack.at(-1);
    if (!source || !sourceBakugan) continue;
    if (!ruleConditionActive(
      state,
      owner,
      { kind: "controls-named-cards", names: [...DRAGONOID_MAXIMUS_REQUIRED_HEROES] },
      sourceBakugan,
    )) continue;
    const ability = ruleDefinitionForCard(source).abilities.find((candidate) => candidate.kind !== "triggered");
    if (!ability) continue;
    const effect = createRuleObject({
      controllerId: owner.id,
      card: source,
      ability,
      kind: "trigger",
      sourceId: source.id,
    });
    effect.alternateWin = true;
    effect.effect = source.effect;
    // The alternate-win effect is placed beneath every object already on the
    // batch. Existing objects resolve normally, but no new cards may be played.
    state.batch.unshift(effect);
    state.passes = [];
    state.undoWindow = undefined;
    state.stepLabel = `${source.displayName || source.name} • Alternate win effect`;
    entry(
      state,
      "system",
      `${source.displayName || source.name}'s alternate win effect entered the batch. No cards may be played until it resolves.`,
      source,
      "effect",
      owner.id,
    );
    return true;
  }
  return false;
}

class RerollResolutionSuspended extends Error {
  constructor() {
    super("Reroll resolution suspended for a physical roll.");
    this.name = "RerollResolutionSuspended";
  }
}

class DamageResolutionSuspended extends Error {
  constructor() {
    super("Card resolution suspended for a separate attack.");
    this.name = "DamageResolutionSuspended";
  }
}

class CoinFlipResolutionSuspended extends Error {
  constructor() {
    super("Card resolution suspended for a coin flip presentation.");
    this.name = "CoinFlipResolutionSuspended";
  }
}

class CardPlayResolutionSuspended extends Error {
  constructor() {
    super("Card resolution suspended while a nested card play is declared and paid.");
    this.name = "CardPlayResolutionSuspended";
  }
}

function rerollTargetPlayerId(state: MatchState, controllerId: string, target: "controller" | "opponent") {
  return target === "opponent" ? otherPlayer(state, controllerId).id : controllerId;
}

/** Legality is independent of payment and of printed Reroll abilities. */
export function geoganPlayTimingLegal(state: MatchState, playerId: string) {
  const active = activeCombatant(state, playerId);
  return Boolean(state.phase === "power" && !state.pendingReroll && active && state.rolls[playerId]
    && state.placements.some(placement => !placement.attachedTo || placement.attachedTo === active.id));
}

/** A temporary entity leaves exactly once. Its cards never become part of the permanent team. */
function departTemporaryCombatant(state: MatchState, player: PlayerState) {
  const temporary = player.temporaryCombatant;
  if (!temporary) return;
  retractBakugan(state, temporary);
  for (const gear of temporary.bakuGear ?? []) {
    if (!player.discard.some(card => card.id === gear.id)) player.discard.push(gear);
    entry(state, "game", gear.displayName + " was destroyed when the Geogan departed.", gear);
  }
  const owner = playerById(state, temporary.cardOwnerId);
  if (!owner.discard.some(card => card.id === temporary.character.id)) owner.discard.push(temporary.character);
  if (state.selected[player.id] === temporary.id) state.selected[player.id] = temporary.replacedBakuganId;
  delete player.temporaryCombatant;
  const rules = ensureRulesState(state);
  rules.modifiers = rules.modifiers.filter(modifier => modifier.targetBakuganId !== temporary.id && !(modifier.source.kind === "bakugan" && modifier.source.id === temporary.id));
  entry(state, "game", temporary.name + " retracted and was discarded.", temporary.character);
}

function deployTemporaryCombatant(state: MatchState, pending: PendingEffect) {
  const player = playerById(state, pending.controllerId);
  const cardOwner = playerById(state, pending.cardOwnerId ?? pending.controllerId);
  if (!geoganPlayTimingLegal(state, player.id)) {
    if (!cardOwner.discard.some(card => card.id === pending.card.id)) cardOwner.discard.push(pending.card);
    return;
  }
  const previous = activeCombatant(state, player.id)!;
  const originalId = player.temporaryCombatant?.replacedBakuganId ?? previous.id;
  if (player.temporaryCombatant) departTemporaryCombatant(state, player);
  else retractBakugan(state, previous);
  const temporary = createTemporaryCombatant(pending.card, cardOwner.id, originalId);
  player.temporaryCombatant = temporary;
  state.selected[player.id] = temporary.id;
  delete state.targets[player.id];
  state.pendingReroll = {
    id: "drop:" + state.gameNumber + ":" + state.turn + ":" + uid(),
    playerId: player.id, bakuganId: temporary.id, sourceName: temporary.name,
    mandatory: true, deployment: "drop", resumePriority: state.startingPlayer,
    resumeDeadline: deadlineFor("power"), resumeStepLabel: "Brawl Phase • Power Step",
  };
  state.passes = [];
  setPhase(state, "reroll", "Drop • Choose a BakuCore", player.id);
  state.undoWindow = undefined;
  entry(state, "game", player.name + " deployed " + temporary.name + ".", temporary.character);
}

function canStartReroll(state: MatchState, playerId: string) {
  const bakugan = activeBakugan(state, playerId);
  const bothMissed = state.players.every((player) => state.rolls[player.id]?.result === "miss-closed");
  return Boolean(
    state.phase === "power"
    && !bothMissed
    && !state.pendingReroll
    && bakugan
    && state.rolls[playerId]
    && state.placements.some((placement) => !placement.attachedTo || placement.attachedTo === bakugan.id),
  );
}

export function cardRerollTimingLegal(state: MatchState, controllerId: string, card: GameCard) {
  if (!/\bmust Reroll\b/i.test(card.effect)) return true;
  const target = /opponent(?:'s)?|opposing Bakugan|their Bakugan/i.test(card.effect) ? "opponent" : "controller";
  return canStartReroll(state, rerollTargetPlayerId(state, controllerId, target));
}

export function intrinsicRerollAbility(state: MatchState | null | undefined, playerId?: string) {
  if (!state || !playerId) return null;
  const bakugan = activeBakugan(state, playerId);
  const roll = state.rolls[playerId];
  if (!bakugan || !roll || roll.result !== "miss-closed") return null;
  const source = topCard(bakugan);
  const text = source.effect;
  if (!/\[Reroll\]|you may Reroll .*miss a Roll|miss a Roll .*you may Reroll|you may Reroll this .*miss/i.test(text)) return null;
  const unlimited = /any time you miss/i.test(text);
  const used = state.rerollUsage[source.id] ?? 0;
  if (!unlimited && used >= 1) return null;
  return { bakugan, source, unlimited, used };
}

export function playerCanActivateIntrinsicReroll(state: MatchState | null | undefined, playerId?: string) {
  return Boolean(
    state
    && playerId
    && state.phase === "power"
    && state.priority === playerId
    && intrinsicRerollAbility(state, playerId)
    && canStartReroll(state, playerId),
  );
}

function beginRerollMutable(
  state: MatchState,
  playerId: string,
  source: { effectId?: string; name: string; mandatory: boolean },
) {
  if (!canStartReroll(state, playerId)) {
    if (source.mandatory) throw new Error("A mandatory Reroll can resolve only after the first roll and before the Victor Step.");
    return false;
  }
  const bakugan = activeBakugan(state, playerId)!;
  const player = playerById(state, playerId);
  const resumePriority = state.startingPlayer;
  const resumeDeadline = deadlineFor("power");
  retractBakugan(state, bakugan);
  delete state.targets[playerId];
  state.pendingReroll = {
    id: `reroll:${state.gameNumber}:${state.turn}:${state.rerollSequence + 1}:${uid()}`,
    playerId,
    bakuganId: bakugan.id,
    sourceEffectId: source.effectId,
    sourceName: source.name,
    mandatory: source.mandatory,
    ...(bakugan.character.type === "Geogan" ? {deployment: "drop" as const} : {}),
    resumePriority,
    resumeDeadline,
    resumeStepLabel: "Brawl Phase • Power Step",
  };
  setPhase(state, "reroll", `Roll Phase • Reroll • ${player.name} chooses a BakuCore`, playerId);
  entry(state, "game", `${source.name} requires ${player.name} to reroll ${bakugan.name}.`);
  state.undoWindow = undefined;
  return true;
}

export function activateIntrinsicReroll(input: MatchState, playerId: string) {
  const state = cloneMatch(input);
  const ability = intrinsicRerollAbility(state, playerId);
  if (!playerCanActivateIntrinsicReroll(state, playerId) || !ability) {
    throw new Error("This Bakugan does not have an unused Reroll ability for its current miss.");
  }
  state.rerollUsage[ability.source.id] = (state.rerollUsage[ability.source.id] ?? 0) + 1;
  beginRerollMutable(state, playerId, { name: ability.source.displayName || ability.source.name, mandatory: true });
  return withVersion(state);
}

export function selectRerollTarget(input: MatchState, playerId: string, cell: string) {
  const state = cloneMatch(input);
  const pending = state.pendingReroll;
  if (state.phase !== "reroll" || !pending || pending.playerId !== playerId || state.priority !== playerId) {
    throw new Error("Reroll target selection is not legal now.");
  }
  if (!state.placements.some((placement) => placement.cell === cell && !placement.attachedTo)) {
    throw new Error("Choose an available BakuCore in the Hide Matrix.");
  }
  pending.targetCell = cell;
  state.targets[playerId] = cell;
  state.stepLabel = `Roll Phase • Reroll • ${playerById(state, playerId).name} confirms the roll`;
  state.deadline = Date.now() + PHASE_TIMERS.reroll * 1_000;
  entry(state, "game", `${playerById(state, playerId).name} locked a BakuCore target for the reroll.`);
  return withVersion(state);
}

function rerollSourceIsComplete(state: MatchState, sourceEffectId?: string) {
  return !sourceEffectId || !state.batch.some((effect) => effect.id === sourceEffectId);
}

export function finalizeRerollContinuation(state: MatchState, sourceEffectId?: string) {
  if (!rerollSourceIsComplete(state, sourceEffectId) || hasQueuedEffectDraw(state)) return;
  const openEvent = state.pendingRerollOpenEvent;
  if (openEvent && (!openEvent.sourceEffectId || openEvent.sourceEffectId === sourceEffectId)) {
    emitGameEvent(state, {
      id: `${state.turn}:reroll-open:${state.rerollSequence}:${openEvent.playerId}`,
      type: "open",
      playerId: openEvent.playerId,
      playerIds: [openEvent.playerId],
      targetBakuganId: openEvent.bakuganId,
    });
    state.pendingRerollOpenEvent = undefined;
  }
  if (sourceEffectId) {
    delete state.rerollOpenedByEffect[sourceEffectId];
    delete state.rerollTargetByEffect[sourceEffectId];
  }
  if (!state.repeatRollAfterReroll) return;
  state.repeatRollAfterReroll = false;
  state.targets = {};
  setPhase(state, "target", "Roll Phase • Rolling Step • Both players reroll after all Bakugan remained closed", state.startingPlayer);
  entry(state, "game", "The rerolled Bakugan missed while the opposing Bakugan was closed. Both players repeat the Rolling Step.");
}

export function confirmReroll(
  input: MatchState,
  playerId: string,
  randomRoll: (maximum: number) => number = secureRandomInt,
) {
  const state = cloneMatch(input);
  const pending = state.pendingReroll;
  if (state.phase !== "reroll" || !pending || pending.playerId !== playerId || state.priority !== playerId || !pending.targetCell) {
    throw new Error("Reroll confirmation is not legal now.");
  }
  const player = playerById(state, playerId);
  const bakugan = findCombatant(player, pending.bakuganId);
  if (!bakugan || state.selected[playerId] !== bakugan.id) throw new Error("The selected Bakugan is no longer available to reroll.");
  state.targets[playerId] = pending.targetCell;
  const outcome = resolveRollOutcome(state, player, randomRoll);
  state.rerollSequence += 1;
  outcome.rerollSequence = state.rerollSequence;
  outcome.rerollSource = pending.sourceName;
  captureRollCoreTypes(state,outcome);
  state.rolls[playerId] = outcome;
  const opened = outcome.result !== "miss-closed";
  bakugan.open = opened;
  bakugan.heldCoreCells = [];
  if (opened) {
    (bakugan as Bakugan & { openedTurn?: number }).openedTurn = state.turn;
    for (const cell of outcome.cores) {
      const placement = state.placements.find((candidate) => candidate.cell === cell);
      if (placement) placement.attachedTo = bakugan.id;
    }
    bakugan.heldCoreCells.push(...outcome.cores);
  }
  entry(
    state,
    "random",
    `${player.name}: ${pending.deployment==="drop"?"drop":"reroll"} ${state.rerollSequence}, accuracy ${outcome.accuracyRoll}/100, double ${outcome.doubleRoll}/100 → ${outcome.result}. ${outcome.note}`,
  );
  state.informationEpoch += 1;
  state.undoWindow = undefined;
  if (pending.sourceEffectId) {
    state.rerollOpenedByEffect[pending.sourceEffectId] = opened;
    state.rerollTargetByEffect[pending.sourceEffectId] = bakugan.id;
  }
  if (opened) state.pendingRerollOpenEvent = {
    playerId,
    bakuganId: bakugan.id,
    sourceEffectId: pending.sourceEffectId,
  };
  if (!opened && player.temporaryCombatant?.id === bakugan.id) departTemporaryCombatant(state, player);
  const opponent = otherPlayer(state, playerId);
  const opposingBakugan = activeBakugan(state, opponent.id);
  state.repeatRollAfterReroll = !opened && !opposingBakugan?.open;
  const sourceEffectId = pending.sourceEffectId;
  const resumePriority = pending.resumePriority;
  const resumeDeadline = Math.max(pending.resumeDeadline, Date.now() + PHASE_TIMERS.power * 1_000);
  state.pendingReroll = undefined;
  delete state.targets[playerId];
  state.phase = "power";
  state.stepLabel = pending.resumeStepLabel;
  state.priority = resumePriority;
  state.passes = [];
  state.deadline = resumeDeadline;

  if (sourceEffectId) {
    const effect = state.batch.find((candidate) => candidate.id === sourceEffectId);
    if (effect) {
      const completed = resolvePendingEffect(state, effect);
      if (completed) state.batch = state.batch.filter((candidate) => candidate.id !== effect.id);
      if (!completed || state.pendingChoice || state.pendingReroll) return withVersion(state);
    }
  }
  finalizeRerollContinuation(state, sourceEffectId);
  if (!state.pendingChoice && !state.pendingReroll && !hasQueuedEffectDraw(state) && state.phase === "power" && !state.triggerOrders.some((request) => !request.orderedIds)) {
    state.priority = state.startingPlayer;
    state.deadline = deadlineFor("power");
  }
  return withVersion(state);
}
const heldCores = (state: MatchState, bakugan: Bakugan) => bakugan.heldCoreCells.map((cell) => state.placements.find((placement) => placement.cell === cell)?.core).filter(Boolean) as Core[];
const hasCoreType = (state: MatchState, bakugan: Bakugan, type: CoreType) => heldCores(state, bakugan).some((core) => core.type === type);
const coreCode: Record<string, CoreType> = { MS: "Magic Shield", FF: "Flaming Fist", FT: "Fist", SD: "Shield", HE: "Helix" };

const conditionActive = (state: MatchState, player: PlayerState, text: string, choices: CardChoices) => {
  const lower = text.toLowerCase(); const opponent = otherPlayer(state, player.id);
  if (lower.includes("flow")) return player.cardsPlayedThisTurn > 1;
  if (lower.includes("fury")) return player.hand.length === 0;
  if (lower.includes("turbo")) return player.energyZone.length > opponent.energyZone.length;
  if (lower.includes("domination")) return combatants(player).reduce((sum, b) => sum + b.heldCoreCells.length, 0) > combatants(opponent).reduce((sum, b) => sum + b.heldCoreCells.length, 0);
  if (lower.includes("sacrifice")) return Boolean(choices.discardCardIds?.length);
  if (lower.includes("only have one open bakugan")) return player.bakugan.filter((bakugan) => bakugan.open).length === 1;
  if (lower.includes("three or more heroes")) return player.heroes.length >= 3;
  if (lower.includes("five or more hero")) return player.heroes.length >= 5;
  if (lower.includes("15 or more energy")) return player.energyZone.length >= 15;
  if (lower.includes("played two or more cards this turn")) return player.cardsPlayedThisTurn >= 2;
  if (lower.includes("if you do")) return choices.confirmed !== false && Boolean(
    choices.discardCardIds?.length || choices.handCardIds?.length || choices.targetHeroId || choices.targetBakuganId,
  );
  if (/damage rating\] becomes 10 or greater/i.test(text)) {
    const bakugan = chooseBakugan(state, player.id, choices);
    return Boolean(bakugan && (topCard(bakugan).damage ?? bakugan.damage) + temporaryAmount(state, bakugan.id, "damage") >= 10);
  }
  const controlledHero = text.match(/if you control ([^,.]+)/i)?.[1]?.trim().toLowerCase();
  if (controlledHero) return player.heroes.some((hero) => hero.name.toLowerCase() === controlledHero);
  const inspectedType = text.match(/if (?:one|any) of (?:them|those cards) (?:is|are) (?:a|an) (Action|Flip|Hero|Evo|Character) card/i)?.[1] as CardType | undefined;
  if (inspectedType) {
    const inspectedId = choices.deckCardId ?? choices.orderedCardIds?.[0]
      ?? state.players.map((owner) => owner.revealedDeckCardId).find(Boolean);
    return state.players.some((owner) => owner.deckCards.some((candidate) => candidate.id === inspectedId && cardTypeMatches(candidate.type, inspectedType)));
  }
  if (/(?:not|isn['’]t) a Flip card/i.test(text)) {
    const revealedId = (player as PlayerState & { revealedDeckCardId?: string }).revealedDeckCardId;
    const revealed = player.deckCards.find((card) => card.id === revealedId);
    return Boolean(revealed && revealed.type !== "Flip" && revealed.type !== "Flip Hero");
  }
  return false;
};


export const cardChoiceSpec = (_state: MatchState, _playerId: string, card: GameCard) => {
  const mapping: Partial<Record<keyof CardChoices, string>> = {
    targetBakuganId: "targetBakugan",
    targetEffectId: "targetEffect",
    targetPlayerId: "targetPlayer",
    targetHeroId: "targetHero",
    targetEvoId: "targetEvo",
    targetEnergyId: "targetEnergy",
    targetEnergyIds: "targetEnergy",
    sourceBakuganId: "targetBakugan",
    secondaryTargetBakuganId: "targetBakugan",
    targetCardId: "targetCard",
    coreCell: "core",
    secondaryCoreCell: "core",
    discardCardIds: "discard",
    handCardIds: "multiHand",
    orderedCardIds: "deckOrder",
    deckCardId: "deckCard",
    deckCardIds: "deckCard",
    xValue: "xValue",
    mode: "mode",
    paymentMode: "mode",
    empower: "mode",
    stoke: "mode",
    confirmed: "mode",
  };
  const definition = ruleDefinitionForCard(card);
  const result = [...new Set(definition.play.choices
    .filter((choice) => choice.timing === "announce" || choice.timing === "pay")
    .map((choice) => mapping[choice.id])
    .filter((value): value is string => Boolean(value)))];
  if (instabrawlCostFor(card) != null && !result.includes("mode")) result.push("mode");
  return result;
};

const stageSimultaneousTriggers = (state: MatchState, event: string, triggers: PendingEffect[]) => {
  if (!triggers.length) return;
  const apnap = [...state.players].sort((a, b) => Number(b.id === state.startingPlayer) - Number(a.id === state.startingPlayer));
  const requests = apnap.map((player) => {
    const controlled = triggers.filter((trigger) => trigger.controllerId === player.id);
    return {
      id: uid(),
      event,
      controllerId: player.id,
      triggerIds: controlled.map((trigger) => trigger.id),
      triggers: controlled,
      orderedIds: controlled.length <= 1 ? controlled.map((trigger) => trigger.id) : undefined,
    };
  }).filter((request) => request.triggers.length);
  state.triggerOrders.push(...requests);
  traceEngine(() => ({
    kind: "trigger", label: "Triggers queued",
    detail: { event, requests: requests.map(({ controllerId, triggerIds, orderedIds }) => ({ controllerId, triggerIds, orderedIds })) },
  }), "trigger");
  if (state.triggerOrders.some((request) => !request.orderedIds)) {
    state.stepLabel = `${event} • Order simultaneous triggers`;
    state.priority = state.triggerOrders.find((request) => !request.orderedIds)!.controllerId;
    state.deadline = Date.now() + 35_000;
  } else {
    for (const request of state.triggerOrders) state.batch.push(...request.triggers);
    state.triggerOrders = [];
  }
};

export const orderTriggers = (input: MatchState, playerId: string, requestId: string, orderedIds: string[]) => {
  const state = cloneMatch(input);
  const request = state.triggerOrders.find((candidate) => candidate.id === requestId);
  if (!request || request.controllerId !== playerId || request.orderedIds) throw new Error("You do not have triggers to order.");
  if (orderedIds.length !== request.triggerIds.length || new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !request.triggerIds.includes(id))) {
    throw new Error("Order every simultaneous trigger exactly once.");
  }
  request.orderedIds = orderedIds;
  const unresolved = state.triggerOrders.find((candidate) => !candidate.orderedIds);
  if (unresolved) {
    state.priority = unresolved.controllerId;
    state.deadline = Date.now() + 35_000;
  } else {
    for (const group of state.triggerOrders) {
      for (const id of group.orderedIds!) state.batch.push(group.triggers.find((trigger) => trigger.id === id)!);
    }
    entry(state, "game", `${request.event} triggers entered the batch in active-player/non-active-player order.`);
    state.triggerOrders = [];
    state.priority = state.startingPlayer;
    state.deadline = deadlineFor(state.phase);
  }
  return withVersion(state);
};

export type GameEvent = {
  id: string;
  type: "select" | "open" | "discard" | "energize" | "gear-attach" | "card-play" | "fusion" | "victor" | "attack" | "team-attack-started" | "team-attack-completed" | "damage-taken" | "hand-empty" | "end-turn" | "game-started";
  playerId: string;
  playerIds?: string[];
  cardType?: CardType;
  targetBakuganId?: string;
  sourceCards?: GameCard[];
  choices?: CardChoices;
  /** The physical zone left by an Energized card. */
  energizeSourceZone?: "hand" | "deck" | "discard" | "hero" | "permanent" | "self";
  /** Per-turn Energize count for threshold effects. */
  amount?: number;
};

/** Collect typed triggered abilities for one authoritative game event. */
export const collectTriggersForEvent = (state: MatchState, event: GameEvent) => {
  if (state.collectedEventKeys.includes(event.id)) return [];
  state.collectedEventKeys.push(event.id);
  const names = {
    "game-started": "GAME_STARTED", select: "BAKUGAN_SELECTED", open: "BAKUGAN_OPENED", discard: "CARD_DISCARDED", energize: "ENERGY_CARD_ENERGIZED",
    "gear-attach": "BAKU_GEAR_ATTACHED",
    "card-play": "CARD_PLAYED", fusion: "FUSION_COMPLETED", victor: "VICTOR_DECLARED", attack: "ATTACK_CREATED",
    "team-attack-started": "TEAM_ATTACK_STARTED", "team-attack-completed": "TEAM_ATTACK_COMPLETED",
    "damage-taken": "DAMAGE_TAKEN", "hand-empty": "HAND_EMPTIED", "end-turn": "TURN_ENDED",
  } as const;
  const actorIds = (event.type === "open" || event.type === "game-started") && event.playerIds
    ? [...new Set(event.playerIds)]
    : [event.playerId === "*" ? state.startingPlayer : event.playerId];
  return actorIds.flatMap((actorId) => collectRuleTriggers(state, {
    id: actorIds.length > 1 ? `${event.id}:${actorId}` : event.id,
    name: names[event.type],
    actorId,
    controllerId: event.playerId === "*" ? actorId : event.playerId,
    card: event.sourceCards?.[0],
    cardType: event.cardType,
    targetBakuganId: event.targetBakuganId ?? (event.type === "open" ? state.selected[actorId] : undefined),
    choices: event.choices,
    energizeSourceZone: event.energizeSourceZone,
    amount: event.type === "attack" ? state.pendingDamage : event.amount,
    createdAt: Date.now(),
  })) as PendingEffect[];
};

/** Resolve trigger objects created by an immediate event before its phase can continue. */
export function resolveImmediateRuleObjects(state: MatchState, objects: PendingEffect[]) {
  for (const object of objects) {
    const live = state.batch.find((candidate) => candidate.id === object.id);
    if (!live) continue;
    const completed = live.negated || resolvePendingEffect(state, live);
    if (completed) state.batch = state.batch.filter((candidate) => candidate.id !== live.id);
    else break;
  }
}

/** Build the reveal-time-only objects without announcing or paying for the Flip. */
export function beginRevealedFlipPreparation(state: MatchState, card: GameCard, controllerId: string, preceding: PendingEffect[] = []) {
  const abilities = ruleDefinitionForCard(card).abilities.filter(ability=>ability.kind==="pre-payment");
  if (!abilities.length) return;
  const objects=abilities.map(ability=>createRuleObject({controllerId,card,ability,kind:"trigger",createdByEventId:`${state.turn}:flip-pre-payment:${card.id}:${state.informationEpoch}`}));
  state.batch.push(...objects);
  state.flipPrePayment={cardId:card.id,controllerId,objectIds:[...preceding,...objects].map(object=>object.id),reduction:0,ready:false};
  advanceRevealedFlipPreparation(state);
}

export function advanceRevealedFlipPreparation(state: MatchState) {
  const preparation=state.flipPrePayment;
  if (!preparation) return;
  if(state.phase!=="damage" || state.revealedFlip?.id!==preparation.cardId || state.pendingLoser!==preparation.controllerId){
    delete state.flipPrePayment;
    return;
  }
  if(preparation.ready || state.pendingChoice || state.pendingEffectPlay || state.pendingReroll || state.pendingCoinFlip || hasQueuedEffectDraw(state) || state.triggerOrders.some(request=>!request.orderedIds))return;
  const objects=preparation.objectIds.map(id=>state.batch.find(object=>object.id===id)).filter((object):object is PendingEffect=>Boolean(object));
  resolveImmediateRuleObjects(state,objects);
  if(preparation.objectIds.some(id=>state.batch.some(object=>object.id===id)) || state.pendingChoice || state.pendingEffectPlay || state.pendingReroll || state.pendingCoinFlip || hasQueuedEffectDraw(state))return;
  preparation.ready=true;
  state.stepLabel=`Damage Step • Flip decision • ${state.pendingDamage} remaining`;
  state.priority=preparation.controllerId;
  state.deadline=Date.now()+35_000;
}

export const emitGameEvent = (state: MatchState, event: GameEvent) => {
  const triggers = collectTriggersForEvent(state, event);
  stageSimultaneousTriggers(state, event.type, triggers);
  return triggers;
};

type MutableCardPlayResult = "staged" | "committed";

function choiceValuePresent(choices: CardChoices, id: keyof CardChoices) {
  const value = choices[id];
  return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== "";
}

function captureCardPlayMoment(state: MatchState, request: PendingCardPlay, moment: EvaluationMoment) {
  const { card } = playSourceCard(state, request);
  const definition = ruleDefinitionForCard(card);
  request.valueSnapshots = captureCardPlayValues(state, definition.play, moment, {
    controllerId: request.controllerId,
    chosenPlayerId: request.choices.targetPlayerId,
    choices: request.choices,
    sourceCardId: card.id,
  }, request.valueSnapshots ?? {});
  return request.valueSnapshots;
}

function playSourceCard(state: MatchState, request: PendingCardPlay) {
  const owner = playerById(state, request.sourceOwnerId);
  if (!owner) throw new Error("The card's source-zone owner is no longer in the match.");
  if (request.sourceZone === "hand") {
    const card = owner.hand.find((candidate) => candidate.id === request.cardId);
    if (!card) throw new Error("The card is no longer in the requested hand.");
    return { owner, card };
  }
  if (request.sourceZone === "deck") {
    const card = owner.deckCards.find((candidate) => candidate.id === request.cardId);
    if (!card) throw new Error("The card is no longer in the requested deck position.");
    return { owner, card };
  }
  if (request.sourceZone === "damage-reveal") {
    const card = owner.discard.find((candidate) => candidate.id === request.cardId);
    if (!card || state.revealedFlip?.id !== card.id) throw new Error("The revealed Flip is no longer available to play.");
    return { owner, card };
  }
  const card = owner.discard.find((candidate) => candidate.id === request.cardId);
  if (!card) throw new Error("The card is no longer in the requested discard pile.");
  return { owner, card };
}

function removePlaySourceCard(state: MatchState, request: PendingCardPlay) {
  const { owner, card } = playSourceCard(state, request);
  if (request.sourceZone === "hand") owner.hand = owner.hand.filter((candidate) => candidate.id !== card.id);
  else if (request.sourceZone === "deck") {
    owner.deckCards = owner.deckCards.filter((candidate) => candidate.id !== card.id);
    syncDeck(owner);
    delete owner.revealedDeckCardId;delete owner.revealedDeckCardIds;
  } else {
    owner.discard = owner.discard.filter((candidate) => candidate.id !== card.id);
    if (request.sourceZone === "damage-reveal") {state.revealedFlip = undefined; delete state.flipPrePayment;}
  }
  return card;
}

function validateCardPlayRequest(state: MatchState, request: PendingCardPlay, choices: CardChoices) {
  if (alternateWinEffectPending(state)) throw new Error("Dragonoid Maximus's alternate win effect cannot be responded to with cards.");
  const { card } = playSourceCard(state, request);
  if (card.type === "Character") throw new Error("Character cards cannot be played from a card zone.");
  if (card.type === "Geogan" && !geoganPlayTimingLegal(state, request.controllerId)) throw new Error("Geogan can only be deployed during the Power Step with a selected combatant.");
  if (request.instabrawl && (request.origin !== "priority" || card.type !== "Hero" || instabrawlCostFor(card) == null)) {
    throw new Error("Only a Hero with a printed InstaBrawl cost can use InstaBrawl.");
  }
  if (!cardRerollTimingLegal(state, request.controllerId, card)) {
    throw new Error("This mandatory Reroll card can be played only after the first roll and before the Victor Step.");
  }
  if (request.origin === "priority") {
    if (!["preRoll", "power", "victor", "postDamage", "endPlay"].includes(state.phase) || state.priority !== request.controllerId) {
      throw new Error("You do not have priority in a card-play window.");
    }
    if(request.sourceOwnerId!==request.controllerId||!(request.sourceZone==="hand"||request.sourceZone==="discard"&&ruleDefinitionForCard(card).play.sourceZones.includes("discard"))){throw Error("This card cannot be played from that zone.");}
    if (card.type === "Flip" || card.type === "Flip Hero") throw new Error("Flip cards are played only when revealed by damage.");
  }
  if (request.origin === "damage") {
    if (state.phase !== "damage" || state.pendingLoser !== request.controllerId || request.sourceZone !== "damage-reveal") {
      throw new Error("A damage-revealed Flip can only be played during its Damage Step decision.");
    }
    if (!["Flip", "Flip Hero"].includes(card.type) || !revealedFlipCanBePlayed(state, request.controllerId, card)) {
      throw new Error("This revealed Flip cannot legally be played against the current attack.");
    }
  }
  if (card.type === "Baku-Gear") {
    const target = findCombatant(playerById(state, request.controllerId), choices.targetBakuganId);
    // Allow the declaration stage to expose the target choice. Once a target
    // has been supplied, validate the attachment against the live state.
    if (!target && choices.targetBakuganId) throw new Error("Choose one of your Bakugan for this Baku-Gear.");
    if (!target) return;
    
    const requiredFaction = card.effect.match(/only play this on an? \[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\] Bakugan/i)?.[1];
    if (requiredFaction && !effectiveBakuganFactions(target).includes(requiredFaction as Faction)) {
      throw new Error(`This Baku-Gear can only be played on a ${requiredFaction} Bakugan.`);
    }
    const attached = target.bakuGear ?? [];
    if (attached.length >= 2) throw new Error("That Bakugan has no open Baku-Gear slot.");
  }
  if (card.cost === "X" && !request.forcedFreeBase && !Number.isFinite(choices.xValue)) {
    const definition = ruleDefinitionForCard(card);
    if (!definition.play.choices.some((choice) => choice.id === "xValue" && choice.timing === "pay")) {
      throw new Error("Choose X before paying for this card.");
    }
  }
}

function selectedPaymentMode(state: MatchState, request: PendingCardPlay, card: GameCard, choices: CardChoices) {
  const modes = cardPaymentModes(state, request.controllerId, card, choices, { forcedFreeBase: request.forcedFreeBase, capturedValues: request.valueSnapshots });
  const inferredAlternative = modes.find((mode) => mode.id !== "normal" && mode.id !== "forced-free"
    && mode.additionalCosts.some((cost) => choiceValuePresent(choices, cost.choiceId)));
  const id = request.forcedFreeBase ? "forced-free" : choices.paymentMode ?? inferredAlternative?.id ?? "normal";
  return { modes, mode: modes.find((candidate) => candidate.id === id) };
}

function paymentModeField(state: MatchState, request: PendingCardPlay, card: GameCard, choices: CardChoices) {
  if (request.forcedFreeBase) return undefined;
  const { modes } = selectedPaymentMode(state, request, card, choices);
  if (modes.length <= 1) return undefined;
  return {
    id: "paymentMode" as const,
    kind: "mode" as const,
    label: "Choose how to pay for this card",
    chooserId: request.controllerId,
    visibility: "public" as const,
    timing: "pay" as const,
    minimum: 1,
    maximum: 1,
    required: true,
    options: modes.map((mode) => ({
      id: mode.id,
      label: mode.label,
      description: mode.legal
        ? `${mode.energyCost} Energy${mode.additionalCosts.length ? " plus the listed additional cost" : ""}.`
        : mode.reason ?? "This payment method is unavailable.",
      disabled: !mode.legal,
    })),
  };
}

function alternativeCostChoiceIds(card: GameCard) {
  return new Set(ruleDefinitionForCard(card).play.costModifiers.flatMap((modifier) => (
    modifier.kind === "cost-alternative"
      ? modifier.components.filter((component): component is Extract<typeof component, { kind: "cost-discard" }> => component.kind === "cost-discard").map((component) => component.choiceId)
      : []
  )));
}

function stageAdditionalCardPlayCosts(state: MatchState, request: PendingCardPlay): MutableCardPlayResult {
  const { card } = playSourceCard(state, request);
  const choices = request.choices;
  const { mode } = selectedPaymentMode(state, request, card, choices);
  if (!mode) throw new Error("The selected card payment method is no longer available.");
  if (!mode.legal) throw new Error(mode.reason ?? "The selected card payment method is unavailable.");
  const missing = mode.additionalCosts.find((cost) => {
    const value = choices[cost.choiceId];
    return !Array.isArray(value) || value.length !== cost.amount;
  });
  if (missing?.kind === "discard") {
    const payer = playerById(state, request.controllerId);
    const options = payer.hand
      .filter((candidate) => candidate.id !== card.id)
      .map((candidate) => ({ id: candidate.id, label: candidate.displayName || candidate.name, ownerId: payer.id }));
    if (options.length < missing.amount) throw new Error(`This payment requires ${missing.amount} discardable card${missing.amount === 1 ? "" : "s"}.`);
    state.pendingChoice = {
      id: uid(),
      kind: "card-play",
      controllerId: request.controllerId,
      cardId: request.cardId,
      schema: {
        id: `${state.id}:${state.version}:${request.cardId}:additional-cost`,
        sourceId: request.cardId,
        sourceName: card.displayName || card.name,
        controllerId: request.controllerId,
        timing: "pay",
        simultaneous: false,
        fields: [{
          id: missing.choiceId,
          kind: "hand-cards",
          label: `Choose ${missing.amount} card${missing.amount === 1 ? "" : "s"} to discard as an additional cost`,
          chooserId: request.controllerId,
          visibility: "private",
          timing: "pay",
          minimum: missing.amount,
          maximum: missing.amount,
          required: true,
          options,
        }],
      },
      answers: {},
      createdVersion: state.version,
      beforeState: request.beforeState,
      playRequest: request,
      playStage: "additional-cost",
      cancellable: request.origin !== "effect" || Boolean(request.optional),
      irreversibleInformation: request.irreversibleInformation,
    };
    state.priority = request.controllerId;
    state.stepLabel = `${card.displayName || card.name} • Additional cost`;
    state.deadline = Date.now() + 35_000;
    return "staged";
  }
  captureCardPlayMoment(state, request, "pay");
  commitCardPlayMutable(state, request);
  return "committed";
}

function emitPaymentDiscardEvents(state: MatchState, controllerId: string, cards: GameCard[]) {
  if (!cards.length) return;
  const player = playerById(state, controllerId);
  emitGameEvent(state, {
    id: `${state.turn}:discard:${cards.map((card) => card.id).join(",")}:${state.version}:payment`,
    type: "discard",
    playerId: controllerId,
    targetBakuganId: activeBakugan(state, controllerId)?.id,
    sourceCards: cards,
  });
  if (player.hand.length === 0) emitGameEvent(state, {
    id: `${state.turn}:hand-empty:${controllerId}:${state.version}:payment`,
    type: "hand-empty",
    playerId: controllerId,
  });
}

function commitCardPlayMutable(state: MatchState, request: PendingCardPlay) {
  const located = playSourceCard(state, request);
  const card = located.card;
  const choices = request.choices;
  validateCardPlayRequest(state, request, choices);
  const { mode } = selectedPaymentMode(state, request, card, choices);
  if (!mode || !mode.legal) throw new Error(mode?.reason ?? "This card has no legal payment method.");
  if (mode.instabrawl && request.origin !== "priority") {
    throw new Error("InstaBrawl can only be declared when playing a Hero from your hand.");
  }
  request.instabrawl = Boolean(mode.instabrawl);

  const discardedBeforePayment = mode.additionalCosts.flatMap((cost) => {
    const value = choices[cost.choiceId];
    const ids = new Set(Array.isArray(value) ? value.map(String) : []);
    return playerById(state, request.controllerId).hand.filter((candidate) => ids.has(candidate.id));
  });
  const context = {
    forcedFreeBase: request.forcedFreeBase,
    instabrawlBaseCost: mode.instabrawl ? instabrawlCostFor(card) ?? undefined : undefined,
    selectedAlternativeId: mode.id === "normal" || mode.id === "forced-free" ? undefined : mode.id,
    capturedValues: request.valueSnapshots,
  };
  const payment = beginCardPayment(state, request.controllerId, card, choices, context);
  prepareDeclaredEnergyPayment(state, request.controllerId, payment.calculatedCost);
  commitCardPayment(state, request.controllerId);
  emitPaymentDiscardEvents(state, request.controllerId, discardedBeforePayment);

  const played = removePlaySourceCard(state, request);
  if (request.instabrawl) played.instabrawl = true;
  if (mode.freeBase) played.playedForFreeTurn = state.turn;
  else delete played.playedForFreeTurn;
  const controller = playerById(state, request.controllerId);
  recordCardPlayedForTurn(controller, played, state.turn);
  if ((choices.stoke === true || choices.stoke === "yes") && /\bStoke\s*:/i.test(played.effect)) controller.stokedCardsThisTurn = (controller.stokedCardsThisTurn ?? 0) + 1;
  state.nextCardEmpowerReduction ??= {};
  state.nextCardEmpowerFree ??= {};
  state.nextCardCostReduction[request.controllerId] = 0;
  state.nextCardEmpowerReduction[request.controllerId] = 0;
  state.nextCardEmpowerFree[request.controllerId] = false;
  ensureRulesState(state).costModifiers = ensureRulesState(state).costModifiers.filter((modifier) => !(
    modifier.duration === "next-card"
    && (!modifier.cardType || cardTypeMatches(played.type, modifier.cardType))
    && playerIdsForScope(state, modifier.playerScope, { controllerId: modifier.controllerId }).includes(request.controllerId)
  ));

  const definition = ruleDefinitionForCard(played);
  const ability = definition.abilities.find((candidate) => candidate.kind !== "triggered" && candidate.kind !== "pre-payment") ?? definition.abilities.find(candidate=>candidate.kind!=="pre-payment");
  if (!ability) throw new Error(`${played.name} does not have a legal card-play ability.`);
  const batchObject = createRuleObject({
    controllerId: request.controllerId,
    cardOwnerId: request.cardOwnerId,
    card: played,
    ability,
    choices,
    kind: "card",
  });
  batchObject.valueSnapshots = structuredClone(request.valueSnapshots ?? {});
  state.batch.push(batchObject);
  batchObject.previewTargets = selectedInteractionTargets(state, choices, played.type === "Evo");
  state.passes = [];
  if (played.type === "Action") {
    if ((state.copyNextAction[request.controllerId] ?? 0) > 0) {
      state.copyNextAction[request.controllerId] -= 1;
      state.batch.push(copyRuleObject(batchObject, request.controllerId));
    }
  }

  emitGameEvent(state, {
    id: `${state.turn}:card-play:${played.id}`,
    type: "card-play",
    playerId: request.controllerId,
    cardType: played.type,
    sourceCards: [played],
    targetBakuganId: played.type === "Evo"
      ? (choices.sourceBakuganId ?? choices.targetBakuganId)
      : activeBakugan(state, request.controllerId)?.id,
    choices,
  });

  if (request.origin === "damage") {
    const rules = ensureRulesState(state);
    rules.damageResume = { playerId: request.controllerId, previousPhase: "damage", revealedFlipId: played.id };
    state.phase = "postDamage";
    state.stepLabel = `Damage Step • Respond to ${played.displayName || played.name}`;
    state.priority = request.controllerId;
    state.deadline = Date.now() + 25_000;
  }

  const freeWording = mode.freeBase ? " after its base Energy cost became free" : "";
  entry(state, "game", `${controller.name} added ${played.name} to the batch for ${payment.calculatedCost} Energy${freeWording}.`, played, "played", request.controllerId, effectInteraction(state,batchObject,"pending"));

  if (request.origin === "priority") {
    state.undoWindow = {
      actorId: request.controllerId,
      action: "play-card",
      beforeVersion: state.version,
      afterVersion: state.version + 1,
      batchObjectId: batchObject.id,
      informationEpoch: state.informationEpoch,
      priorityEpoch: state.priorityEpoch,
      irreversibleInformation: Boolean(request.irreversibleInformation),
      snapshot: request.beforeState,
    };
  } else state.undoWindow = undefined;
  return batchObject;
}

function stageCardPlayMutable(state: MatchState, request: PendingCardPlay): MutableCardPlayResult {
  const { card } = playSourceCard(state, request);
  validateCardPlayRequest(state, request, request.choices);
  const definition = ruleDefinitionForCard(card);
  if (card.type === "Evo") {
    const recipientChoice = definition.play.choices.find((choice) => (
      choice.timing === "announce"
      && choice.selector === "chosen-bakugan"
      && choice.label === "Choose the matching Character"
      && (choice.id === "sourceBakuganId" || choice.id === "targetBakuganId")
    ));
    if (recipientChoice && !choiceValuePresent(request.choices, recipientChoice.id)) {
      const legalRecipients = playerById(state, request.controllerId).bakugan
        .filter((bakugan) => canonicalEvoTargetAllowed(definition, bakugan));
      if (legalRecipients.length === 1) {
        Object.assign(request.choices, { [recipientChoice.id]: legalRecipients[0].id });
      }
    }
  }
  const alternativeIds = alternativeCostChoiceIds(card);
  const alreadyChosen = (id: keyof CardChoices) => choiceValuePresent(request.choices, id);
  const announce = buildChoiceSchemaFromSpecs(
    state,
    request.controllerId,
    card,
    definition.play.choices.filter((choice) => !alreadyChosen(choice.id)),
    "announce",
    request.choices,
  );
  const pay = buildChoiceSchemaFromSpecs(
    state,
    request.controllerId,
    card,
    definition.play.choices.filter((choice) => !alternativeIds.has(choice.id) && !alreadyChosen(choice.id)),
    "pay",
    request.choices,
  );
  const mode = paymentModeField(state, request, card, request.choices);
  const fields = [...announce.fields, ...pay.fields, ...(mode && !alreadyChosen("paymentMode") ? [mode] : [])];
  if (fields.length) {
    const schema = { ...announce, timing: "announce" as const, fields, simultaneous: announce.simultaneous || pay.simultaneous };
    const enabledCompletion = schemaHasLegalCompletion(schema);
    // A damage-revealed Flip may expose unavailable payment methods so the
    // player can see why it cannot be paid and choose Skip instead.
    if (!enabledCompletion && request.origin !== "damage") {
      throw new Error(`${card.displayName || card.name} has no legal targets, choices, or payment method.`);
    }
    state.pendingChoice = {
      id: uid(),
      kind: "card-play",
      controllerId: request.controllerId,
      cardId: request.cardId,
      schema,
      answers: {},
      createdVersion: state.version,
      beforeState: request.beforeState,
      playRequest: request,
      playStage: "declare",
      cancellable: request.origin !== "effect" || Boolean(request.optional),
      irreversibleInformation: request.irreversibleInformation,
    };
    state.priority = fields.find((field) => field.options.some((option) => !option.disabled))?.chooserId
      ?? fields[0]?.chooserId
      ?? request.controllerId;
    state.stepLabel = `${card.displayName || card.name} • Declare card play`;
    state.deadline = Date.now() + 35_000;
    return "staged";
  }
  captureCardPlayMoment(state, request, "announce");
  return stageAdditionalCardPlayCosts(state, request);
}

function finishNestedCardPlayContinuation(state: MatchState, request: PendingCardPlay) {
  if (request.origin !== "effect" || !request.parentEffectId) return;
  const parent = state.batch.find((candidate) => candidate.id === request.parentEffectId);
  if (!parent) return;
  const nextInstructionIndex = request.parentNextInstructionIndex ?? (isRuleObject(parent) ? parent.cursor.instructionIndex : parent.instructionIndex ?? 0);
  parent.instructionIndex = nextInstructionIndex;
  if (isRuleObject(parent)) parent.cursor.instructionIndex = nextInstructionIndex;
  state.priority = request.resumePriority ?? state.startingPlayer;
  state.deadline = request.resumeDeadline ?? deadlineFor(state.phase);
  state.stepLabel = request.resumeStepLabel ?? state.stepLabel;
  const completed = resolvePendingEffect(state, parent);
  if (completed) {
    state.batch = state.batch.filter((candidate) => candidate.id !== parent.id);
    finalizeRerollContinuation(state, parent.id);
    if (!state.pendingChoice && !state.pendingReroll && !hasQueuedEffectDraw(state)) {
      state.priority = state.startingPlayer;
      state.deadline = deadlineFor(state.phase);
    }
  }
}

function cancelNestedCardPlayContinuation(state: MatchState, request: PendingCardPlay) {
  if (request.origin === "effect") {
    finishNestedCardPlayContinuation(state, request);
    return;
  }
  if (request.origin === "damage") {
    state.phase = "damage";
    state.priority = request.controllerId;
    state.stepLabel = `Damage Step • Flip decision • ${state.pendingDamage} remaining`;
    state.deadline = Date.now() + 35_000;
  }
}

export const skipPendingEffectPlay = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input);
  const opportunity = state.pendingEffectPlay;
  if (!opportunity || opportunity.controllerId !== playerId) throw new Error("There is no effect card play to skip.");
  if (!opportunity.optional) throw new Error("This effect requires you to play a legal card if one is available.");
  delete state.pendingEffectPlay;
  state.priority = opportunity.resumePriority;
  state.deadline = opportunity.resumeDeadline;
  state.stepLabel = opportunity.resumeStepLabel;
  const parent = state.batch.find((candidate) => candidate.id === opportunity.parentEffectId);
  if (parent) {
    const nextInstructionIndex = opportunity.instructionIndex + 1;
    parent.instructionIndex = nextInstructionIndex;
    if (isRuleObject(parent)) parent.cursor.instructionIndex = nextInstructionIndex;
    const completed = resolvePendingEffect(state, parent);
    if (completed) {
      state.batch = state.batch.filter((candidate) => candidate.id !== parent.id);
      finalizeRerollContinuation(state, parent.id);
    }
  }
  return withVersion(state);
};

export const prepareRevealedFlipPlay = (input: MatchState, playerId: string, cardId: string, choices: CardChoices = {}) => {
  const state = cloneMatch(input);
  if (state.pendingChoice) throw new Error("Complete the current choice before playing the revealed Flip.");
  const flip = state.revealedFlip;
  if (!flip || flip.id !== cardId) throw new Error("Only the currently revealed Flip card may be played.");
  const request: PendingCardPlay = {
    controllerId: playerId,
    cardId,
    sourceZone: "damage-reveal",
    sourceOwnerId: playerId,
    cardOwnerId: playerId,
    origin: "damage",
    choices: { ...choices },
    beforeState: undefined,
  };
  stageCardPlayMutable(state, request);
  return withVersion(state);
};

function effectOriginCardPlayRequest(
  state: MatchState,
  playerId: string,
  cardId: string,
  choices: CardChoices,
): PendingCardPlay | undefined {
  const opportunity = state.pendingEffectPlay;
  if (!opportunity || opportunity.controllerId !== playerId) return undefined;
  const card = playerById(state, opportunity.sourceOwnerId).hand.find((candidate) => candidate.id === cardId);
  if (!card || !cardMatchesEffectPlayOpportunity(state, opportunity, card)) {
    throw new Error("That card is not legal for the pending effect play.");
  }
  const childChoices = { ...choices };
  if (opportunity.requiredBakuganId) childChoices.targetBakuganId = opportunity.requiredBakuganId;
  if (card.type === "Evo" && !childChoices.targetBakuganId && !childChoices.sourceBakuganId) {
    const definition = ruleDefinitionForCard(card);
    const owner = playerById(state, playerId);
    const active = activeBakugan(state, playerId);
    const candidate = active && canonicalEvoTargetAllowed(definition, active)
      ? active
      : owner.bakugan.find((bakugan) => canonicalEvoTargetAllowed(definition, bakugan));
    if (candidate) {
      childChoices.sourceBakuganId = candidate.id;
      childChoices.targetBakuganId = candidate.id;
    }
  }
  delete state.pendingEffectPlay;
  return {
    controllerId: playerId,
    cardId,
    sourceZone: "hand",
    sourceOwnerId: opportunity.sourceOwnerId,
    cardOwnerId: opportunity.cardOwnerId,
    forcedFreeBase: opportunity.free,
    origin: "effect",
    parentEffectId: opportunity.parentEffectId,
    parentNextInstructionIndex: opportunity.instructionIndex + 1,
    resumePriority: opportunity.resumePriority,
    resumeDeadline: opportunity.resumeDeadline,
    resumeStepLabel: opportunity.resumeStepLabel,
    resumePhase: state.phase,
    optional: false,
    choices: childChoices,
  };
}

export const prepareCardPlay = (
  input: MatchState,
  playerId: string,
  cardId: string,
  choices: CardChoices = {},
) => {
  const state = cloneMatch(input);
  if (state.pendingChoice) throw new Error("Complete the current choice before starting another action.");
  const preparedChoices = structuredClone(choices);
  const effectRequest = effectOriginCardPlayRequest(state, playerId, cardId, preparedChoices);
  if (effectRequest) {
    const result = stageCardPlayMutable(state, effectRequest);
    if (result === "committed") finishNestedCardPlayContinuation(state, effectRequest);
    return withVersion(state);
  }
  const player = playerById(state, playerId);
  const card = player.hand.find(candidate=>candidate.id===cardId)??player.discard.find(candidate=>candidate.id===cardId&&ruleDefinitionForCard(candidate).play.sourceZones.includes("discard"));
  if(!card)throw Error("That card is not available to play.");
  const request: PendingCardPlay = {
    controllerId: playerId,
    cardId,
    sourceZone: player.hand.some(c=>c.id===cardId)?"hand":"discard",
    sourceOwnerId: playerId,
    cardOwnerId: playerId,
    origin: "priority",
    choices: preparedChoices,
    beforeState: JSON.stringify({ ...input, pendingChoice: undefined, undoWindow: undefined }),
  };
  stageCardPlayMutable(state, request);
  return withVersion(state);
};

export const cancelCardChoice = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input);
  const pending = state.pendingChoice;
  if (!pending || ["resolution", "forced-discard", "gear-replacement"].includes(pending.kind) || pending.controllerId !== playerId || Object.keys(pending.answers).length) {
    throw new Error("This card choice can no longer be cancelled.");
  }
  if (pending.cancellable === false) throw new Error("This card play is mandatory and cannot be cancelled.");
  const request = pending.playRequest;
  const card = request ? playSourceCard(state, request).card : playerById(state, playerId).hand.find((candidate) => candidate.id === pending.cardId);
  state.pendingChoice = undefined;
  if (request) cancelNestedCardPlayContinuation(state, request);
  if (!request || request.origin === "priority") {
    state.priority = playerId;
    state.stepLabel = `${state.phase} • Priority`;
  }
  entry(state, "game", `${playerById(state, playerId).name} cancelled ${card?.name ?? "the pending card"} before playing it.`);
  return withVersion(state);
};

export const submitCardChoice = (input: MatchState, playerId: string, choices: CardChoices) => {
  const state = cloneMatch(input);
  const pending = state.pendingChoice;
  if (!pending) throw new Error("There is no pending card choice.");
  if (!pending.schema.fields.some((field) => field.chooserId === playerId)) throw new Error("This choice belongs to another player.");
  validateChoices(pending.schema, playerId, choices);
  pending.answers[playerId] = choices;
  const irreversible = playerId !== pending.controllerId
    || pending.schema.fields.some((field) => field.chooserId === playerId && field.visibility === "private");
  if (irreversible) {
    pending.irreversibleInformation = true;
    state.informationEpoch += 1;
    if (state.undoWindow) state.undoWindow.irreversibleInformation = true;
    state.undoWindow = undefined;
  }
  entry(state, "game", `${playerById(state, playerId).name} locked ${pending.schema.simultaneous ? "a private" : "a"} choice for ${pending.schema.sourceName}.`);
  if (!schemaIsComplete(pending.schema, pending.answers)) {
    const next = pending.schema.fields.find((field) => !pending.answers[field.chooserId]);
    if (next) state.priority = next.chooserId;
    return withVersion(state);
  }
  const merged = mergeChoiceAnswers(pending.schema, pending.answers);
  // syncCardId is a single-select field. Older UI/tests sometimes submitted a
  // one-element array, while the AI submits the canonical scalar string.
  // Normalize both shapes before revealing the selected physical card.
  const submittedSyncValue = choices.syncCardId ?? merged.syncCardId;
  const submittedSyncCardId = Array.isArray(submittedSyncValue)
    ? submittedSyncValue[0]
    : submittedSyncValue;
  const syncCauseCard = pending.kind === "resolution" && pending.pendingEffectId
    ? state.batch.find((candidate) => candidate.id === pending.pendingEffectId)?.card
    : undefined;
  let revealTriggers: PendingEffect[] = [];
  if (submittedSyncCardId) {
    const revealed = playerById(state, pending.controllerId).hand.find((card) => card.id === submittedSyncCardId);
    if (revealed) {
      revealed.revealedToOpponentsUntil = Date.now() + SYNC_REVEAL_DURATION_MS;
      entry(state, "game", `${playerById(state, pending.controllerId).name} revealed ${revealed.name} from hand for Sync.`);
      revealTriggers = syncCauseCard ? emitHandRevealEvents(
        state,
        pending.controllerId,
        [revealed],
        syncCauseCard,
        `${pending.id}:hand-reveal:sync`,
      ) : [];
    }
  }
  if (pending.kind === "resolution" && pending.instructionIndex != null
    && submittedSyncCardId && pending.schema.fields.some((field) => field.id === "syncCardId")) {
    const effect = state.batch.find((candidate) => candidate.id === pending.pendingEffectId);
    if (!effect) throw new Error("The resolving batch object is no longer available.");
    effect.resolvedChoices = {
      ...(effect.resolvedChoices ?? {}),
      [String(pending.instructionIndex)]: {
        ...(effect.resolvedChoices?.[String(pending.instructionIndex)] ?? {}),
        syncCardId: submittedSyncCardId,
      },
    };
    if (revealTriggers.length) {
      state.pendingChoice = undefined;
      resolveImmediateRuleObjects(state, revealTriggers);
      if (!state.pendingChoice && !state.pendingReroll && !state.pendingCoinFlip) {
        state.priority = pending.resumePriority ?? state.startingPlayer;
        state.deadline = pending.resumeDeadline ?? deadlineFor(state.phase);
        state.stepLabel = pending.resumeStepLabel ?? state.stepLabel;
      }
      return withVersion(state);
    }
    const remainingFields = pending.schema.fields.filter((field) => {
      if (field.id === "syncCardId") return false;
      const value = choices[field.id];
      return value === undefined || (Array.isArray(value) && value.length === 0);
    }).map((field) => ({ ...field, minimum: Math.max(1, field.minimum), required: true }));
    if (remainingFields.length) {
      pending.schema = { ...pending.schema, fields: remainingFields };
      pending.answers = {};
      state.priority = remainingFields[0].chooserId;
      state.stepLabel = `${effect.card.displayName || effect.card.name} • Complete Sync clause`;
      state.deadline = Date.now() + 35_000;
      return withVersion(state);
    }
  }
  if (pending.kind === "card-play" && pending.playRequest) {
    const request: PendingCardPlay = structuredClone(pending.playRequest);
    request.choices = { ...request.choices, ...merged };
    request.irreversibleInformation = Boolean(request.irreversibleInformation || pending.irreversibleInformation);
    state.pendingChoice = undefined;
    if (pending.playStage === "declare") captureCardPlayMoment(state, request, "announce");
    const result = stageAdditionalCardPlayCosts(state, request);
    if (result === "committed") finishNestedCardPlayContinuation(state, request);
    return withVersion(state);
  }
  if (pending.kind === "forced-discard") {
    const field = pending.schema.fields.find((candidate) => candidate.id === "discardCardIds" && candidate.chooserId === playerId);
    const amount = field?.maximum ?? 0;
    state.pendingChoice = undefined;
    if (amount > 0) discardFromHand(state, playerById(state, playerId), amount, merged.discardCardIds ?? []);
    state.priority = pending.resumePriority ?? state.startingPlayer;
    state.deadline = pending.resumeDeadline ?? deadlineFor(state.phase);
    state.stepLabel = pending.resumeStepLabel ?? state.stepLabel;
    return withVersion(state);
  }
  if (pending.kind === "gear-replacement") {
    const target = findCombatant(playerById(state, pending.controllerId), pending.gearReplacement?.bakuganId);
    const keepId = merged.keepBakuGearId;
    if (target && keepId && pending.gearReplacement?.gearIds.includes(keepId)) {
      const kept = target.bakuGear?.find((gear) => gear.id === keepId);
      const removed = target.bakuGear?.filter((gear) => gear.id !== keepId) ?? [];
      target.bakuGear = kept ? [kept] : [];
      playerById(state, pending.controllerId).discard.push(...removed);
    }
    state.pendingChoice = undefined;
    state.priority = pending.resumePriority ?? state.startingPlayer;
    state.deadline = pending.resumeDeadline ?? deadlineFor(state.phase);
    state.stepLabel = pending.resumeStepLabel ?? state.stepLabel;
    return withVersion(state);
  }
  if (pending.kind === "resolution" && pending.instructionIndex != null) {
    const effect = state.batch.find((candidate) => candidate.id === pending.pendingEffectId);
    const instruction = effect
      ? effectProgram(effect).instructions[pending.instructionIndex]
      : undefined;
    const targetPlayerId = merged.targetPlayerId;
    const chosenPlayerDiscard = instruction?.sourceText.match(
      /choose a player to discard (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) cards?\b/i,
    );
    if (effect && instruction && targetPlayerId
      && instruction.actions.some((action) => action.kind === "discard")
      && chosenPlayerDiscard
      && !merged.discardCardIds?.length) {
      const printed = chosenPlayerDiscard[1].toLowerCase();
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const requested = words[printed] ?? Number(printed);
      const targetPlayer = playerById(state, targetPlayerId);
      const amount = Math.min(requested, targetPlayer.hand.length);
      effect.resolvedChoices = {
        ...(effect.resolvedChoices ?? {}),
        [String(pending.instructionIndex)]: {
          ...(effect.resolvedChoices?.[String(pending.instructionIndex)] ?? {}),
          targetPlayerId,
        },
      };
      if (amount > 0) {
        state.pendingChoice = {
          ...pending,
          id: uid(),
          schema: {
            id: `${state.id}:${state.version}:${effect.card.id}:chosen-player-discard`,
            sourceId: effect.card.id,
            sourceName: effect.card.displayName || effect.card.name,
            controllerId: effect.controllerId,
            timing: "resolve",
            simultaneous: false,
            fields: [{
              id: "discardCardIds",
              kind: "hand-cards",
              label: `Choose ${amount} card${amount === 1 ? "" : "s"} to discard`,
              chooserId: targetPlayerId,
              visibility: "private",
              timing: "resolve",
              minimum: amount,
              maximum: amount,
              required: true,
              options: targetPlayer.hand.map((card) => ({
                id: card.id,
                label: card.displayName || card.name,
                ownerId: targetPlayerId,
              })),
            }],
          },
          answers: {},
        };
        state.priority = targetPlayerId;
        state.stepLabel = `${effect.card.displayName || effect.card.name} • Choose a discard`;
        state.deadline = Date.now() + 35_000;
        return withVersion(state);
      }
    }
  }
  if (pending.kind === "resolution") {
    const effect = state.batch.find((candidate) => candidate.id === pending.pendingEffectId);
    if (!effect || pending.instructionIndex == null) throw new Error("The resolving batch object is no longer available.");
    effect.resolvedChoices = {
      ...(effect.resolvedChoices ?? {}),
      [String(pending.instructionIndex)]: {
        ...(effect.resolvedChoices?.[String(pending.instructionIndex)] ?? {}),
        ...merged,
      },
    };
    state.pendingChoice = undefined;
    state.priority = pending.resumePriority ?? state.startingPlayer;
    state.deadline = pending.resumeDeadline ?? deadlineFor(state.phase);
    state.stepLabel = pending.resumeStepLabel ?? state.stepLabel;
    const completed = resolvePendingEffect(state, effect);
    if (completed) {
      state.batch = state.batch.filter((candidate) => candidate.id !== effect.id);
      if (!hasQueuedEffectDraw(state)) {
        state.priority = state.startingPlayer;
        state.deadline = deadlineFor(state.phase);
      }
      if (state.phase === "damage" && state.pendingDamage <= 0 && !state.revealedFlip) finishDamage(state);
      finalizeRerollContinuation(state, effect.id);
    }
    return withVersion(state);
  }
  return playCard(state, pending.controllerId, pending.cardId, merged);
};

export const splitWhenPlayedEffect = (effect: string) => {
  const sentences = effect.split(/(?<=\.)\s+/);
  const triggerIndex = sentences.findIndex((sentence) => /when you play this(?: card)?/i.test(sentence));
  if (triggerIndex < 0) return { cardEffect: effect, triggerEffect: "" };
  const sentence = sentences[triggerIndex];
  const triggerEffect = sentence.replace(/^.*?when you play this(?: card)?\s*[:,]?\s*/i, "").trim();
  return {
    cardEffect: sentences.filter((_, index) => index !== triggerIndex).join(" ").trim(),
    triggerEffect: triggerEffect || sentence,
  };
};

export const playCard = (input: MatchState, playerId: string, cardId: string, choices: CardChoices = {}) => {
  const state = cloneMatch(input);
  const effectRequest = effectOriginCardPlayRequest(state, playerId, cardId, choices);
  if (effectRequest) {
    commitCardPlayMutable(state, effectRequest);
    finishNestedCardPlayContinuation(state, effectRequest);
    return withVersion(state);
  }
  const request: PendingCardPlay = {
    controllerId: playerId,
    cardId,
    sourceZone:playerById(state,playerId).hand.some(c=>c.id===cardId)?"hand":"discard",
    sourceOwnerId: playerId,
    cardOwnerId: playerId,
    origin: "priority",
    choices: { ...choices },
    beforeState: JSON.stringify({ ...input, pendingChoice: undefined, undoWindow: undefined }),
  };
  commitCardPlayMutable(state, request);
  return withVersion(state);
};

export type FusionActivationRequirement = {
  id: string;
  label: string;
  energyCost: number;
  coreTypes: CoreType[];
  sourceText?: string;
  condition?: RuleCondition;
  legal: boolean;
  reason?: string;
};

const fusionCoreTypes: Record<string, CoreType> = {
  FT: "Fist",
  FF: "Flaming Fist",
  SD: "Shield",
  MS: "Magic Shield",
  HE: "Helix",
};

function fusionRequirementsFromCard(card: GameCard): Array<Pick<FusionActivationRequirement, "id" | "label" | "energyCost" | "coreTypes" | "sourceText" | "condition">> {
  const requirements: Array<Pick<FusionActivationRequirement, "id" | "label" | "energyCost" | "coreTypes" | "sourceText" | "condition">> = [];
  for (const line of card.effect.split(/\n|(?<=\.)/)) {
    const match = line.trim().match(/^(?:(\d+)\s+\[Energy\]|\[((?:FT|FF|SD|MS|HE)(?:\]\s*(?:or|and)\s*\[(?:FT|FF|SD|MS|HE))*)\])\s*:\s*<Fusion>/i);
    if (!match) continue;
    const symbols = match[2]
      ? [...match[2].matchAll(/(FT|FF|SD|MS|HE)/gi)].map((candidate) => fusionCoreTypes[candidate[1].toUpperCase()])
      : [];
    const energyCost = Number(match[1] ?? 0);
    const coreLabel = symbols.join(" or ");
    requirements.push({
      id: match[1] ? `energy:${energyCost}` : `core:${coreLabel}`,
      label: match[1] ? `Pay ${energyCost} Energy` : `Hold ${coreLabel} Core`,
      energyCost,
      coreTypes: symbols,
      sourceText: line.trim(),
    });
  }
  // A Fusion with no Energy/Core prefix is a zero-cost activated ability when
  // its own printed condition is satisfied. Triggered text such as
  // "When you ... <Fusion>" is handled by the normal trigger system instead
  // and must not become a duplicate manual button.
  if (!requirements.length && card.type === "Character" && /<Fusion>/i.test(card.effect)
    && !/^\s*(?:\[?Victor\]?|when\b|if you\b|each player\b)/i.test(card.effect)) {
    requirements.push({
      id: "condition",
      label: "Meet printed condition",
      energyCost: 0,
      coreTypes: [],
      sourceText: card.effect.trim(),
      condition: ruleDefinitionForCard(card).abilities
        .flatMap((ability) => ability.instructions)
        .find((instruction) => instruction.actions.some((action) => action.kind === "fusion"))?.condition,
    });
  }
  return requirements;
}

export function fusionActivationRequirements(
  state: MatchState,
  playerId: string,
  bakuganId: string,
): FusionActivationRequirement[] {
  const owner = state.players.find((candidate) => candidate.id === playerId);
  const bakugan = owner && findCombatant(owner, bakuganId);
  if (!owner || !bakugan?.fusionCharacter) return [];
  const base = fusionRequirementsFromCard(bakugan.character);
  const heldTypes = new Set(effectiveBakucoreCells(state, bakugan, owner)
    .map((cell) => state.placements.find((placement) => placement.cell === cell)?.core?.type)
    .filter((type): type is CoreType => Boolean(type)));
  return base.map((requirement) => {
    if (bakugan.fused) return { ...requirement, legal: false, reason: "This Bakugan is already fused." };
    if (bakugan.evoStack.length) return { ...requirement, legal: false, reason: "A Bakugan with an Evo cannot fuse." };
    if (requirement.condition && !ruleConditionActive(state, owner, requirement.condition, bakugan)) {
      return { ...requirement, legal: false, reason: "The printed Fusion condition is not met." };
    }
    if (requirement.coreTypes.length && !requirement.coreTypes.some((type) => heldTypes.has(type))) {
      return { ...requirement, legal: false, reason: `This Bakugan is not holding a ${requirement.label.replace(/^Hold /, "")}.` };
    }
    if (requirement.energyCost > maximumPayableEnergy(state, playerId)) {
      return { ...requirement, legal: false, reason: `Not enough Energy. ${requirement.energyCost} required.` };
    }
    return { ...requirement, legal: true };
  });
}

export function activateFusion(
  input: MatchState,
  playerId: string,
  bakuganId: string,
  requirementId?: string,
) {
  const state = cloneMatch(input);
  if (!["preRoll", "power", "victor", "postDamage", "endPlay"].includes(state.phase) || state.priority !== playerId) {
    throw new Error("You do not have priority to activate Fusion.");
  }
  if (state.pendingChoice || state.pendingCoinFlip || state.pendingReroll || state.triggerOrders.some((request) => !request.orderedIds)) {
    throw new Error("Fusion cannot be activated while another decision is pending.");
  }
  const owner = playerById(state, playerId);
  const bakugan = findCombatant(owner, bakuganId);
  if (!bakugan?.fusionCharacter) throw new Error("This Bakugan has no Fusion face.");
  const legal = fusionActivationRequirements(state, playerId, bakuganId).filter((requirement) => requirement.legal);
  const requirement = requirementId ? legal.find((candidate) => candidate.id === requirementId) : legal[0];
  if (!requirement) throw new Error("This Bakugan has no legal Fusion requirement.");

  payEnergyCost(state, playerId, requirement.energyCost, bakugan.character.id);
  const ability: AbilityDefinition = {
    id: `${bakugan.character.catalogId}:fusion-activation`,
    kind: "activated",
    instructions: [{
      id: `${bakugan.character.catalogId}:fusion-activation:instruction`,
      condition: { kind: "always" },
      effects: [{ kind: "fusion", operation: "fuse", targetChoiceId: "targetBakuganId", requirement: requirement.id }],
      actions: [{ kind: "fusion", operation: "fuse", targetChoiceId: "targetBakuganId", requirement: requirement.id }],
      choices: [],
      sourceText: requirement.sourceText ?? `${requirement.label}: <Fusion>`,
    }],
  };
  const pending = createRuleObject({
    controllerId: playerId,
    cardOwnerId: playerId,
    card: bakugan.character,
    ability,
    choices: { targetBakuganId: bakuganId },
    kind: "card",
    sourceId: bakugan.character.id,
  });
  state.batch.push(pending);
  state.passes = [];
  entry(state, "game", `${owner.name} activated Fusion for ${bakugan.name}.`, bakugan.character, "effect", playerId);
  return withVersion(state);
}

const chooseBakugan = (state: MatchState, controllerId: string, choices: CardChoices, preferEnemy = false) => {
  const all = state.players.flatMap((player) => combatants(player));
  if (choices.targetBakuganId) return all.find((bakugan) => bakugan.id === choices.targetBakuganId);
  if (!preferEnemy && choices.sourceBakuganId) return all.find((bakugan) => bakugan.id === choices.sourceBakuganId);
  const owner = preferEnemy ? otherPlayer(state, controllerId) : playerById(state, controllerId);
  return activeBakugan(state, owner.id) ?? combatants(owner).find((bakugan) => bakugan.open) ?? owner.bakugan[0];
};

function destroyHeroCard(state: MatchState, owner: PlayerState, hero: GameCard, sourceId: string) {
  const result = applyReplacements(state, {
    id: `${state.turn}:destroy:hero:${owner.id}:${hero.id}:${state.version}`,
    kind: "DESTROY",
    actorId: owner.id,
    sourceId,
    targetId: hero.id,
    metadata: { object: "hero", ownerId: owner.id, cardType: hero.type },
  });
  if (!result.event) return false;
  const discarded = { ...hero };
  delete discarded.instabrawl;
  owner.discard.push(discarded);
  return true;
}

function destroyEvoCard(state: MatchState, owner: PlayerState, evo: GameCard, sourceId: string) {
  const result = applyReplacements(state, {
    id: `${state.turn}:destroy:evo:${owner.id}:${evo.id}:${state.version}`,
    kind: "DESTROY",
    actorId: owner.id,
    sourceId,
    targetId: evo.id,
    metadata: { object: "evo", ownerId: owner.id, cardType: evo.type },
  });
  if (!result.event) return false;
  const discarded = { ...evo };
  delete discarded.instabrawl;
  owner.discard.push(discarded);
  return true;
}

const destroyHero = (state: MatchState, controllerId: string, choices: CardChoices, allEnemy: boolean, sourceId = "system") => {
  const owners = allEnemy ? [otherPlayer(state, controllerId)] : state.players;
  for (const owner of owners) {
    const selected = allEnemy ? owner.heroes : owner.heroes.filter((hero) => hero.id === choices.targetHeroId);
    if (!selected.length) continue;
    const ids = new Set(selected.map((hero) => hero.id));
    const remaining: GameCard[] = [];
    for (const hero of owner.heroes) {
      if (!ids.has(hero.id) || !destroyHeroCard(state, owner, hero, sourceId)) remaining.push(hero);
    }
    owner.heroes = remaining;
  }
};

const destroyEvo = (
  state: MatchState,
  controllerId: string,
  choices: CardChoices,
  options: { allEnemy?: boolean; allPlayers?: boolean; excludeSourceId?: string } = {},
  sourceId = "system",
) => {
  const owners = options.allPlayers
    ? state.players
    : options.allEnemy ? [otherPlayer(state, controllerId)] : state.players;
  for (const owner of owners) for (const bakugan of combatants(owner)) {
    const selected = options.allEnemy || options.allPlayers
      ? bakugan.evoStack.filter((evo) => evo.id !== options.excludeSourceId)
      : bakugan.evoStack.filter((evo) => evo.id === choices.targetEvoId);
    if (!selected.length) continue;
    const ids = new Set(selected.map((evo) => evo.id));
    const remaining: GameCard[] = [];
    for (const evo of bakugan.evoStack) {
      if (!ids.has(evo.id) || !destroyEvoCard(state, owner, evo, sourceId)) remaining.push(evo);
    }
    bakugan.evoStack = remaining;
  }
};

const destroyEnergy = (state: MatchState, amount: number, selectedIds: string[]) => {
  const ids = new Set(selectedIds.slice(0, amount));
  const located = state.players.flatMap((owner) => owner.energyZone
    .filter((card) => ids.has(card.id))
    .map((card) => ({ owner, card })));
  if (amount <= 0 || located.length !== amount) return;
  for (const owner of state.players) {
    const selected = located.filter((item) => item.owner.id === owner.id).map((item) => item.card);
    if (!selected.length) continue;
    const selectedSet = new Set(selected.map((card) => card.id));
    owner.energyZone = owner.energyZone.filter((card) => !selectedSet.has(card.id));
    owner.discard.push(...selected);
    normalizeEnergyCardState(owner, state.turn);
  }
  state.informationEpoch += 1;
  state.undoWindow = undefined;
};

function applyEnergizedEntryState(
  state: MatchState,
  player: PlayerState,
  cards: readonly GameCard[],
  enters: "charged" | "uncharged",
) {
  if (!cards.length) return;
  setEnergyCardChargeState(state, player.id, cards.map((card) => card.id), enters);
}

function emitEnergizedEvents(
  state: MatchState,
  player: PlayerState,
  cards: readonly GameCard[],
  eventPrefix: string,
  sourceZone: "hand" | "deck" | "discard" | "hero" | "permanent" | "self",
) {
  for (const card of cards) {
    player.energizedCardCountThisTurn = (player.energizedCardCountThisTurn ?? 0) + 1;
    emitGameEvent(state, {
      id: `${eventPrefix}:${card.id}`,
      type: "energize",
      playerId: player.id,
      targetBakuganId: activeBakugan(state, player.id)?.id,
      sourceCards: [card],
      energizeSourceZone: sourceZone,
      amount: player.energizedCardCountThisTurn,
    });
  }
}

/** Queue triggers caused by an effect revealing one or more hand cards. */
function emitHandRevealEvents(
  state: MatchState,
  handOwnerId: string,
  cards: readonly GameCard[],
  causeCard: GameCard,
  eventPrefix: string,
) {
  return cards.flatMap((revealed, index) => emitRuleEvent(state, {
    id: `${eventPrefix}:${index}:${revealed.id}`,
    name: "CARD_REVEALED_FROM_HAND",
    actorId: handOwnerId,
    controllerId: handOwnerId,
    card: revealed,
    cardType: revealed.type,
    causeCard,
    createdAt: Date.now(),
  }));
}

const instructionChoices = (pending: PendingEffect, instructionIndex: number):CardChoices => {
  const special=/\[Scan\]|\bScrounge\s*:|\bStoke\s*:/i.test(pending.card.effect);
  if(special){ const instruction=effectProgram(pending).instructions[instructionIndex]; if(instruction?.independentChoices){const base={...pending.choices};for(const spec of instruction.choices)delete base[spec.id];return {...base,...pending.resolvedChoices?.[String(instructionIndex)]};} }
  return Object.entries(pending.resolvedChoices ?? {})
  .filter(([index]) => Number(index) <= instructionIndex)
  .sort(([left], [right]) => Number(left) - Number(right))
  .reduce<CardChoices>((merged, [, answers]) => ({ ...merged, ...answers }), { ...pending.choices });
};

const actionResultKey = (instructionIndex: number, actionIndex: number) => `${instructionIndex}:${actionIndex}`;

function previousActionResult(pending: PendingEffect, instructionIndex: number, actionIndex: number) {
  if (!isRuleObject(pending)) return undefined;
  return Object.entries(pending.actionResults ?? {})
    .map(([key, result]) => {
      const [priorInstruction, priorAction] = key.split(":").map(Number);
      return { priorInstruction, priorAction, result };
    })
    .filter(({ priorInstruction, priorAction }) => Number.isFinite(priorInstruction) && Number.isFinite(priorAction)
      && (priorInstruction < instructionIndex || (priorInstruction === instructionIndex && priorAction < actionIndex)))
    .sort((left, right) => left.priorInstruction - right.priorInstruction || left.priorAction - right.priorAction)
    .at(-1)?.result;
}

function storeActionResult(pending: PendingEffect, instructionIndex: number, actionIndex: number, result: RuleActionResult) {
  if (!isRuleObject(pending)) return;
  pending.actionResults = pending.actionResults ?? {};
  pending.actionResults[actionResultKey(instructionIndex, actionIndex)] = {
    amount: Math.max(0, Math.floor(result.amount)),
    ...(result.amountByPlayer ? {
      amountByPlayer: Object.fromEntries(Object.entries(result.amountByPlayer).map(([id, amount]) => [id, Math.max(0, Math.floor(amount))])),
    } : {}),
    ...(result.cardCost != null ? { cardCost: Math.max(0, Math.floor(result.cardCost)) } : {}),
  };
}

type EffectDrawState = MatchState & {
  pendingDrawQueue?: Array<{ id: string; playerId: string; remaining: number; total: number; sourceName: string; sourceEffectId?: string }>;
  pendingDrawResumePriority?: string;
  pendingDrawResumeDeadline?: number;
  pendingDrawResumeStepLabel?: string;
};

const enqueueEffectDraw = (state: MatchState, player: PlayerState, amount: number, sourceName: string, sourceEffectId?: string) => {
  if (amount <= 0) return;
  const queued = state as EffectDrawState;
  if (!queued.pendingDrawQueue?.length) {
    queued.pendingDrawResumePriority = state.priority;
    queued.pendingDrawResumeDeadline = state.deadline;
    queued.pendingDrawResumeStepLabel = state.stepLabel;
  }
  queued.pendingDrawQueue = [...(queued.pendingDrawQueue ?? []), {
    id: uid(),
    playerId: player.id,
    remaining: amount,
    total: amount,
    sourceName,
    sourceEffectId,
  }];
  const active = queued.pendingDrawQueue[0];
  state.priority = active.playerId;
  state.stepLabel = `${active.sourceName} • Draw ${active.remaining} card${active.remaining === 1 ? "" : "s"}`;
  state.deadline = Date.now() + 35_000;
};

const hasQueuedEffectDraw = (state: MatchState) => Boolean((state as EffectDrawState).pendingDrawQueue?.length);

const ruleConditionIsActive = (
  state: MatchState,
  pending: PendingEffect,
  instruction: RuleInstruction,
  instructionIndex = pending.instructionIndex ?? 0,
) => {
  const player = playerById(state, pending.controllerId);
  const choices = instructionChoices(pending, instructionIndex);
  if (instruction.condition.kind === "selection-made") {
    const selected = pending.resolvedChoices?.[String(instructionIndex)]?.[instruction.condition.choiceId];
    return Array.isArray(selected) ? selected.length > 0 : Boolean(selected);
  }
  if (instruction.condition.kind === "previous-optional-accepted") {
    return instructionIndex > 0
      && pending.resolvedChoices?.[String(instructionIndex - 1)]?.confirmed === true;
  }
  if (instruction.condition.kind === "mode-selected") {
    return choices.mode === instruction.condition.mode || choices.mode === "both";
  }
  if (instruction.condition.kind === "empower-selected") {
    return choices.empower === true || choices.empower === "yes" || choices.empower === "true";
  }
  if (instruction.condition.kind === "previous-card-faction") return Boolean(previousActionResult(pending,instructionIndex,0)?.cardFactions?.includes(instruction.condition.faction));
  if (instruction.condition.kind === "reroll-opened") return Boolean(state.rerollOpenedByEffect[pending.id]);
  if (instruction.condition.kind === "coin-result") return state.coinFlipResults[pending.id] === instruction.condition.result;
  if (instruction.condition.kind === "printed") return conditionActive(state, player, instruction.condition.text, choices);
  // A conditional Reroll must refer to the same recipient as the preceding modifier.
  if (instruction.condition.kind === "fusion" && instruction.condition.subject === "target"
    && instruction.actions.some(action => action.kind === "reroll")) {
    const recipient = chooseBakugan(state, pending.controllerId, choices);
    return Boolean(recipient?.fused
      && activeBakugan(state, pending.controllerId)?.id === recipient.id
      && canStartReroll(state, pending.controllerId));
  }
  const conditionTarget = pending.kind === "trigger" && choices.sourceBakuganId
    ? state.players.flatMap((candidate) => combatants(candidate))
      .find((bakugan) => bakugan.id === choices.sourceBakuganId)
    : chooseBakugan(state, pending.controllerId, choices);
  return ruleConditionActive(state, player, instruction.condition, conditionTarget, choices, pending.card);
};

function returnSelfCardToHand(state: MatchState, owner: PlayerState, card: GameCard) {
  if (owner.hand.some((candidate) => candidate.id === card.id)) return false;
  let returned: GameCard | undefined;

  const heroIndex = owner.heroes.findIndex((candidate) => candidate.id === card.id);
  if (heroIndex >= 0) {
    [returned] = owner.heroes.splice(heroIndex, 1);
    if (returned) delete returned.instabrawl;
  }
  if (!returned) {
    for (const bakugan of combatants(owner)) {
      const evoIndex = bakugan.evoStack.findIndex((candidate) => candidate.id === card.id);
      if (evoIndex >= 0) {
        [returned] = bakugan.evoStack.splice(evoIndex, 1);
        break;
      }
      const gearIndex = (bakugan.bakuGear ?? []).findIndex((candidate) => candidate.id === card.id);
      if (gearIndex >= 0) {
        [returned] = bakugan.bakuGear!.splice(gearIndex, 1);
        break;
      }
    }
  }
  if (!returned) {
    const deckIndex = owner.deckCards.findIndex((candidate) => candidate.id === card.id);
    if (deckIndex >= 0) [returned] = owner.deckCards.splice(deckIndex, 1);
    if (returned) syncDeck(owner);
  }
  if (!returned) {
    const discardIndex = owner.discard.findIndex((candidate) => candidate.id === card.id);
    if (discardIndex >= 0) [returned] = owner.discard.splice(discardIndex, 1);
  }
  if (!returned) {
    const energyIndex = owner.energyZone.findIndex((candidate) => candidate.id === card.id);
    if (energyIndex >= 0) [returned] = owner.energyZone.splice(energyIndex, 1);
  }

  // A damage-revealed card is temporarily detached from every zone. The
  // pending effect still owns the physical instance, so use it as the
  // fallback instead of manufacturing a duplicate.
  returned ??= card;
  delete returned.revealedToOpponentsUntil;
  owner.hand.push(returned);
  entry(state, "game", `${returned.displayName || returned.name} returned to ${owner.name}'s hand.`, returned, "effect", owner.id);
  return true;
}

const executeRuleAction = (
  state: MatchState,
  pending: PendingEffect,
  instruction: RuleInstruction,
  action: RuleAction,
  instructionIndex: number,
  actionIndex: number,
) => {
  const { card, controllerId } = pending;
  const choices = instructionChoices(pending, instructionIndex);
  const player = playerById(state, controllerId);
  const opponent = otherPlayer(state, controllerId);
  const text = instruction.sourceText;
  const lower = text.toLowerCase();
  // A faction-team predicate describes the condition, not the effect recipient.
  const targetingText = lower.replace(/\bif all (?:enemy|opposing|your) bakugan are the same faction\s*,\s*/gi, "");
  const preferEnemy = /^-|enemy|opposing|non-\[/.test(targetingText) && !/one of your/.test(targetingText);
  const rerollTargetId = state.rerollTargetByEffect[pending.id];
  const allBakugan = state.players.flatMap((candidate) => combatants(candidate));
  const target = allBakugan.find((bakugan) => bakugan.id === rerollTargetId)
    ?? chooseBakugan(state, controllerId, choices, preferEnemy);
  const resolveNumber = (value: NumberValue, scopedChoices: CardChoices = choices, chooserId?: string) => evaluateNumberValue(state, value, {
    controllerId,
    chooserId,
    chosenPlayerId: scopedChoices.targetPlayerId,
    choices: scopedChoices,
    sourceBakuganId: scopedChoices.sourceBakuganId,
    sourceCardId: pending.sourceId ?? pending.card.id,
    moment: "resolve",
    capturedValues: isRuleObject(pending) ? pending.valueSnapshots : undefined,
    previousResult: previousActionResult(pending, instructionIndex, actionIndex),
    characteristics: (candidate, owner) => evaluateBakuganCharacteristics(state, candidate, owner),
  });
  const recordResult = (result: RuleActionResult) => storeActionResult(pending, instructionIndex, actionIndex, result);

  switch (action.kind) {
    case "choice":
      return;
    case "pay-energy": {
      if (choices.confirmed === false) return;
      const amount = Math.max(0, Math.floor(resolveNumber(action.amount)));
      if (maximumPayableEnergy(state, controllerId) < amount) return;
      payEnergyCost(state, controllerId, amount, pending.sourceId ?? card.id);
      recordResult({ amount });
      return;
    }
    case "trigger": {
      if (action.event === "VICTOR_DECLARED" && target) {
        const amount = Number(text.match(/opponent.*discard\s+(\d+)\s+cards?/i)?.[1] ?? 0);
        if (amount > 0) {
          const existing = state.temporaryVictorDiscards[target.id];
          state.temporaryVictorDiscards[target.id] = {
            controllerId,
            sourceName: existing
              ? `${existing.sourceName} + ${card.displayName || card.name}`
              : card.displayName || card.name,
            amount: (existing?.amount ?? 0) + amount,
          };
        }
      }
      return;
    }
    case "ignore-armor-rating": {
      if (action.duration === "turn") {
        ensureRulesState(state).ignoreArmorRating![controllerId] = true;
      }
      return;
    }
    case "fusion": {
      const selectedId = action.targetChoiceId ? choices[action.targetChoiceId] : choices.targetBakuganId ?? choices.sourceBakuganId;
      const fusionTarget = allBakugan.find((candidate) => candidate.id === selectedId)
        ?? (action.targetChoiceId === "sourceBakuganId" ? allBakugan.find((candidate) => candidate.id === choices.sourceBakuganId) : undefined);
      if (!fusionTarget?.fusionCharacter) return;
      if (action.operation === "unfuse") {
        if (!fusionTarget.fused) return;
        fusionTarget.fused = false;
        entry(state, "game", `${fusionTarget.name} was unfused.`, fusionTarget.character, "effect", controllerId);
        return;
      }
      // Fusion is legal only for an unfused, non-Evolved Fusion Bakugan. The
      // activation requirement was checked when the ability entered the
      // batch; only the target's continuing legality is checked on resolve.
      if (fusionTarget.fused || fusionTarget.evoStack.length) return;
      fusionTarget.fused = true;
      entry(state, "game", `${fusionTarget.name} fused.`, fusionTarget.fusionCharacter, "effect", controllerId);
      emitGameEvent(state, {
        id: `${state.turn}:fusion:${fusionTarget.id}:${pending.id}`,
        type: "fusion",
        playerId: controllerId,
        targetBakuganId: fusionTarget.id,
        sourceCards: [fusionTarget.character],
        choices,
      });
      return;
    }
    case "watch-turn-event": {
      const candidates = action.definition.relationship === "opponent"
        ? state.players.filter((owner) => owner.id !== controllerId)
        : action.definition.relationship === "controller"
          ? [player]
          : state.players;
      if (action.definition.cardType && candidates.some((owner) => owner.playedCardTypesThisTurn?.some(type => cardTypeMatches(type, action.definition.cardType)))) return;
      const rules = ensureRulesState(state);
      const watchId = `${pending.id}:${instructionIndex}:${actionIndex}:watch`;
      rules.delayedCardTriggers = rules.delayedCardTriggers.filter((watch) => watch.id !== watchId && watch.createdTurn === state.turn);
      rules.delayedCardTriggers.push({
        id: watchId,
        controllerId,
        cardOwnerId: pending.cardOwnerId ?? controllerId,
        card: structuredClone(card),
        definition: structuredClone(action.definition),
        effectText: action.effectText,
        createdTurn: state.turn,
      });
      return;
    }
    case "schedule": {
      const rules = ensureRulesState(state);
      const scheduledId = `${pending.id}:${instructionIndex}:${actionIndex}:${action.timing}`;
      rules.scheduledActions = rules.scheduledActions.filter((scheduled) => (
        scheduled.id !== scheduledId && scheduled.createdTurn === state.turn
      ));
      rules.scheduledActions.push({
        id: scheduledId,
        timing: action.timing,
        controllerId,
        cardOwnerId: pending.cardOwnerId ?? controllerId,
        card: structuredClone(card),
        sourceId: pending.sourceId ?? card.id,
        effects: structuredClone(action.effects),
        createdTurn: state.turn,
      });
      return;
    }
    case "cost":
      if (action.duration === "next-card" && (action.cardType || action.operation === "free") && action.costScope !== "empower") {
        ensureRulesState(state).costModifiers.push({
          id: `${pending.id}:${instructionIndex}:${actionIndex}:cost-next`,
          sourceId: pending.sourceId ?? pending.card.id,
          controllerId,
          kind: action.operation,
          amount: resolveNumber(action.amount),
          duration: "next-card",
          cardType: action.cardType,
          playerScope: action.playerScope ?? "controller",
          createdTurn: state.turn,
        });
      } else if (action.duration === "next-card") {
        state.nextCardEmpowerReduction ??= {};
        state.nextCardEmpowerFree ??= {};
        if (action.costScope === "empower") {
          if (action.operation === "reduce") state.nextCardEmpowerReduction[controllerId] = (state.nextCardEmpowerReduction[controllerId] ?? 0) + resolveNumber(action.amount);
          else if (action.operation === "increase") state.nextCardEmpowerReduction[controllerId] = (state.nextCardEmpowerReduction[controllerId] ?? 0) - resolveNumber(action.amount);
          else if (action.operation === "free") state.nextCardEmpowerFree[controllerId] = true;
        } else if (action.operation === "reduce") state.nextCardCostReduction[controllerId] = (state.nextCardCostReduction[controllerId] ?? 0) + resolveNumber(action.amount);
        else if (action.operation === "increase") state.nextCardCostReduction[controllerId] = (state.nextCardCostReduction[controllerId] ?? 0) - resolveNumber(action.amount);
      } else if ((action.operation === "free" || action.operation === "reduce") && action.duration === "turn") {
        const rules = ensureRulesState(state);
        rules.costModifiers.push({
          id: `${pending.id}:${instructionIndex}:${actionIndex}:cost-turn`,
          sourceId: pending.sourceId ?? pending.card.id,
          controllerId,
          kind: action.operation,
          amount: action.operation === "free" ? 0 : resolveNumber(action.amount),
          duration: "turn",
          cardType: action.cardType,
          playerScope: action.playerScope ?? "controller",
          choices: structuredClone(choices),
          valueSnapshots: isRuleObject(pending) ? structuredClone(pending.valueSnapshots ?? {}) : undefined,
          createdTurn: state.turn,
        });
      }
      return;
    case "coin-flip": {
      const now = Date.now();
      const result = flipCoin();
      state.coinFlipResults[pending.id] = result;
      pending.instructionIndex = instructionIndex + 1;
      if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex + 1;
      state.pendingCoinFlip = {
        id: uid(),
        controllerId,
        sourceEffectId: pending.id,
        sourceName: card.displayName || card.name,
        result,
        createdAt: now,
        resolveAt: now + COIN_PRESENTATION_MS,
        resumePriority: state.priority,
        resumeDeadline: state.deadline,
        resumeStepLabel: state.stepLabel,
      };
      state.priority = controllerId;
      state.stepLabel = `${card.displayName || card.name} • Coin flip`;
      state.deadline = now + 35_000;
      state.informationEpoch += 1;
      state.undoWindow = undefined;
      entry(state, "random", `${player.name}: ${card.displayName || card.name} coin flip → ${result}.`, card, "effect", controllerId, effectInteraction(state,pending,"pending"));
      throw new CoinFlipResolutionSuspended();
    }
    case "reroll": {
      if (!action.mandatory && choices.confirmed === false) return;
      if (action.requiresDiscard && !choices.discardCardIds?.length) return;
      if (action.requiresDiscard && choices.discardCardIds!.some((id) => player.hand.some((candidate) => candidate.id === id))) {
        throw new Error("The selected Sacrifice must be discarded before the Reroll begins.");
      }
      const rollerId = rerollTargetPlayerId(state, controllerId, action.target);
      if (instruction.condition.kind === "fusion" && instruction.condition.subject === "target") {
        const recipient = chooseBakugan(state, controllerId, choices);
        if (!recipient?.fused || activeBakugan(state, rollerId)?.id !== recipient.id) return;
      }
      pending.instructionIndex = instructionIndex + 1;
      if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex + 1;
      if (!beginRerollMutable(state, rollerId, {
        effectId: pending.id,
        name: card.displayName || card.name,
        mandatory: action.mandatory,
      })) return;
      throw new RerollResolutionSuspended();
    }
    case "continuous": {
      if (pending.kind === "card" && ["Hero", "Evo"].includes(card.type)
        && action.modifier.duration === "while-source-active") return;
      const rules = ensureRulesState(state);
      const modifier = {
        ...structuredClone(action.modifier),
        id: `${pending.id}:${action.modifier.id}`,
        controllerId,
        source: pending.sourceId
          ? { kind: "card" as const, instanceId: pending.sourceId, catalogId: pending.card.catalogId as `bb-${number}` }
          : action.modifier.source,
        createdTurn: state.turn,
        choices: structuredClone(choices),
        valueSnapshots: isRuleObject(pending) ? structuredClone(pending.valueSnapshots ?? {}) : undefined,
      };
      rules.modifiers = rules.modifiers.filter((candidate) => candidate.id !== modifier.id);
      rules.modifiers.push(modifier);
      return;
    }
    case "replacement":
    case "prevention":
      registerReplacement(state, {
        id: `${pending.id}:${instructionIndex}:${actionIndex}:${action.kind}`,
        source: pending.sourceId
          ? { kind: "card", instanceId: pending.sourceId, catalogId: pending.card.catalogId as `bb-${number}` }
          : { kind: "card", instanceId: pending.card.id, catalogId: pending.card.catalogId as `bb-${number}` },
        controllerId,
        effect: action,
      });
      return;
    case "incoming-attack-damage-cap":
      // Derived from the active Hero zone, not stored on resolution.
      return;
    case "modify-attack-damage": {
      // Printed static effects are derived from their live source, never stored.
      if (action.duration === "while-source-active") return;
      const rules = ensureRulesState(state);
      const key = `${pending.id}:attack-damage:${instructionIndex}:${actionIndex}`;
      let id = key;
      for (let occurrence = 2; rules.modifiers.some((modifier) => modifier.id === id); occurrence++) id = `${key}:${occurrence}`;
      rules.modifiers.push({
        id, source: { kind: "card", instanceId: pending.sourceId ?? card.id, catalogId: card.catalogId as RulesCardId },
        controllerId, target: "all-friendly", attackDamage: true, amount: resolveNumber(action.amount),
        layer: "temporary", duration: "turn", createdTurn: state.turn, sourceCategory: "card",
      });
      return;
    }
    case "modify-stat": {
      if (pending.kind === "card" && ["Hero", "Evo", "Baku-Gear"].includes(card.type) && action.duration === "while-source-active") return;
      if (card.name === "Gravity Shift" && (
        (choices.mode === "damage" && action.stat === "power")
        || (choices.mode === "power" && action.stat === "damage")
      )) return;
      const amount = resolveNumber(action.amount);
      const explicitActionTarget = action.targetChoiceId
        ? choices[action.targetChoiceId]
        : undefined;
      const selectedTarget = typeof explicitActionTarget === "string"
        ? allBakugan.find((bakugan) => bakugan.id === explicitActionTarget)
        : target;
      const targets = action.scope === "all-enemy" ? combatants(opponent)
        : action.scope === "all-friendly" ? combatants(player)
          : action.scope === "all-bakugan" ? allBakugan
            : selectedTarget ? [selectedTarget] : [];
      for (const selected of targets) {
        const visibleTarget=publicBakuganCard(selected);
        if(visibleTarget&&amount!==0)pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],[cardInteractionTarget(visibleTarget,choices.targetBakuganId===selected.id||choices.secondaryTargetBakuganId===selected.id?"target":"affected",amount>0?"increased":"decreased",`${amount>0?"+":""}${amount} ${action.stat==="power"?"B-Power":action.stat==="damage"?"Damage":"FrostStrike"}`)]);
        recordTemporaryCardStatModifier(
          state,
          pending,
          action,
          selected.id,
          amount,
          instructionIndex,
          actionIndex,
        );
      }
      return;
    }
    case "grant-keyword":
      if (pending.kind === "card" && ["Hero", "Evo", "Baku-Gear"].includes(card.type) && action.duration === "while-source-active") return;
      if (!target) return;
      if (action.keyword === "DoubleStrike" || action.keyword === "ShadowStrike") {
        const rules=ensureRulesState(state);
        const id=`${pending.id}:keyword:${instructionIndex}:${actionIndex}:${target.id}:${action.keyword}`;
        const modifier:ContinuousModifier={id,source:{kind:"card",instanceId:pending.sourceId??card.id,catalogId:card.catalogId as RulesCardId},controllerId,target:"chosen-bakugan",targetBakuganId:target.id,keyword:action.keyword,amount:1,layer:"temporary",duration:"turn",createdTurn:state.turn,sourceCategory:"card"};
        rules.modifiers=rules.modifiers.filter(m=>m.id!==id);
        rules.modifiers.push(modifier);
      } else if (action.keyword === "FrostStrike") {
        const amount=resolveNumber(action.value??1);
        recordTemporaryCardStatModifier(state,pending,{kind:"modify-stat",stat:"frost",amount,duration:"turn"},target.id,amount,instructionIndex,actionIndex);
      }
      else if (action.keyword === "Stop" && flipStopsDamage(state, card)) {
        state.pendingDamage = 0;
        state.revealedFlip = undefined;
      }
      return;
    case "draw": {
      if (/\bmay draw/i.test(text) && choices.confirmed === false) return;
      const recipientIds = playerIdsForScope(state, action.playerScope ?? "controller", { controllerId, choices, chosenPlayerId: choices.targetPlayerId });
      for (const recipientId of recipientIds) {
        const amount = Math.max(0, Math.floor(resolveNumber(action.amount, choices, recipientId)));
        enqueueEffectDraw(state, playerById(state, recipientId), amount, card.displayName || card.name, pending.id);
      }
      return;
    }
    case "discard": {
      const affectedIds = choices.targetPlayerId
        ? [choices.targetPlayerId]
        : playerIdsForScope(state, action.playerScope ?? (/your opponent|opponent discards/i.test(text) ? "opponent" : "controller"), { controllerId, choices });
      const amountByPlayer: Record<string, number> = {};
      const discardedCards: GameCard[] = [];
      for (const affectedId of affectedIds) {
        const affected = playerById(state, affectedId);
        const beforeCards = [...affected.hand];
        const before = affected.hand.length;
        const scopedChoices = choices.simultaneousAnswers?.[affectedId] ?? choices;
        const selected = scopedChoices.discardCardIds ?? scopedChoices.handCardIds ?? [];
        const factionChoice = action.factionChoiceId ? scopedChoices[action.factionChoiceId] : undefined;
        const chosenFaction = typeof factionChoice === "string" ? factionChoice : undefined;
        const factionSelected = chosenFaction
          ? affected.hand.filter((candidate) => effectiveCardFactions(candidate).includes(chosenFaction as Faction)).map((candidate) => candidate.id)
          : selected;
        const expressionAmount = Math.max(0, Math.floor(resolveNumber(action.amount, scopedChoices, affectedId)));
        const minimum = Math.max(0, Math.floor(resolveNumber(action.minimum, scopedChoices, affectedId)));
        const maximum = Math.max(minimum, Math.floor(resolveNumber(action.maximum, scopedChoices, affectedId)));
        const entireHandDiscard = /\bdiscards?\s+(?:their|your) entire hand\b|\bdiscard your hand\b/i.test(text);
        const amount = entireHandDiscard ? before : chosenFaction ? factionSelected.length : minimum === 0 ? selected.length : selected.length || expressionAmount;
        if (amount > 0) discardFromHand(state, affected, Math.min(maximum, amount), factionSelected);
        amountByPlayer[affectedId] = Math.max(0, before - affected.hand.length);
        const remainingIds = new Set(affected.hand.map((candidate) => candidate.id));
        discardedCards.push(...beforeCards.filter((candidate) => !remainingIds.has(candidate.id)));
      }
      recordResult({
        amount: Object.values(amountByPlayer).reduce((sum, amount) => sum + amount, 0),
        amountByPlayer,
        ...(discardedCards.length === 1 ? {
          cardCost: discardedCards[0].cost === "X" ? 0 : discardedCards[0].cost,
        } : {}),
      });
      return;
    }
    case "energize": {
      if (action.source === "hand" || action.source === "deck" || action.source === "discard") {
        const affectedIds = playerIdsForScope(state, action.playerScope ?? "controller", { controllerId, choices });
        for (const affectedId of affectedIds) {
          const scopedChoices = choices.simultaneousAnswers?.[affectedId] ?? choices;
          if (scopedChoices.confirmed === false) continue;
          const ownership = {
            controllerId,
            chooserId: affectedId,
            chosenPlayerId: scopedChoices.targetPlayerId,
            choices: scopedChoices,
          };
          const destinationId = zoneOwnerIdsFor(
            state,
            action.destinationOwner ?? (action.playerScope === "each-player" ? "each-player" : "controller"),
            ownership,
          )[0] ?? affectedId;
          const sourceId = zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", ownership)[0] ?? destinationId;
          const destination = playerById(state, destinationId);
          const source = playerById(state, sourceId);
          const amount = Math.max(0, Math.floor(resolveNumber(action.amount, scopedChoices, affectedId)));
          if (action.source === "hand") {
            const selectedIds = scopedChoices.handCardIds?.slice(0, amount) ?? [];
            if (selectedIds.length !== amount || new Set(selectedIds).size !== amount) continue;
            const selected = new Set(selectedIds);
            const energized = source.hand.filter((candidate) => selected.has(candidate.id));
            if (energized.length !== amount) continue;
            source.hand = source.hand.filter((candidate) => !selected.has(candidate.id));
            applyEnergyEntryVisibility(energized, "hand");
            destination.energyZone.push(...energized);
            applyEnergizedEntryState(state, destination, energized, action.enters);
            emitEnergizedEvents(state, destination, energized, `${pending.id}:energize:${actionIndex}`, "hand");
          } else if (action.source === "deck") {
            const energized: GameCard[] = [];
            for (let index = 0; index < amount; index += 1) {
              const energyCard = source.deckCards.shift();
              if (energyCard) energized.push(energyCard);
            }
            applyEnergyEntryVisibility(energized, "deck");
            destination.energyZone.push(...energized);
            applyEnergizedEntryState(state, destination, energized, action.enters);
            emitEnergizedEvents(state, destination, energized, `${pending.id}:energize:${actionIndex}`, "deck");
            syncDeck(source);
          } else {
            // Selected discard cards are physical identities, not the first N
            // entries of the pile. Whole-pile effects retain their old behavior.
            const selectedIds = scopedChoices.discardCardIds;
            const selected = selectedIds && new Set(selectedIds.slice(0, amount));
            if (selected && (selected.size !== amount || selectedIds!.length !== amount)) continue;
            const energized = selected
              ? source.discard.filter((candidate) => selected.has(candidate.id))
              : source.discard.slice(0, amount);
            if (selected && energized.length !== amount) continue;
            const movedIds = new Set(energized.map((candidate) => candidate.id));
            source.discard = source.discard.filter((candidate) => !movedIds.has(candidate.id));
            applyEnergyEntryVisibility(energized, "discard");
            destination.energyZone.push(...energized);
            applyEnergizedEntryState(state, destination, energized, action.enters);
            emitEnergizedEvents(state, destination, energized, `${pending.id}:energize:${actionIndex}`, "discard");
          }
        }
      } else if (choices.confirmed === false) return;
      else if (action.source === "permanent") {
        const selectedIds = action.targetChoiceId ? choices[action.targetChoiceId] : choices.targetCardIds;
        const ids = Array.isArray(selectedIds) ? selectedIds.map(String) : [];
        const amount = Math.max(0, Math.floor(resolveNumber(action.amount)));
        if (ids.length !== amount || new Set(ids).size !== amount) return;
        const allowedOwners = new Set(zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", { controllerId, choices }));
        const selected = ids.map((id) => {
          for (const owner of state.players) {
            if (!allowedOwners.has(owner.id)) continue;
            const hero = owner.heroes.find((candidate) => candidate.id === id);
            if (hero) return { owner, card: hero, zone: "hero" as const };
            for (const bakugan of combatants(owner)) {
              const gear = bakugan.bakuGear?.find((candidate) => candidate.id === id);
              if (gear) return { owner, card: gear, zone: "baku-gear" as const, bakugan };
            }
          }
          return undefined;
        });
        if (selected.some((entry) => !entry)) return;
        for (const item of selected) {
          if (!item) continue;
          const { owner, card: moved } = item;
          if (item.zone === "hero") owner.heroes = owner.heroes.filter((candidate) => candidate.id !== moved.id);
          else if (item.zone === "baku-gear") item.bakugan.bakuGear = (item.bakugan.bakuGear ?? []).filter((candidate) => candidate.id !== moved.id);
          delete moved.instabrawl;
          applyEnergyEntryVisibility([moved], item.zone === "hero" ? "hero" : "self");
          owner.energyZone.push(moved);
          applyEnergizedEntryState(state, owner, [moved], action.enters);
          emitEnergizedEvents(state, owner, [moved], `${pending.id}:energize:${actionIndex}`, "permanent");
        }
      } else if (action.source === "hero") {
        const owners = action.all
          ? state.players.filter((owner) => playerIdsForScope(state, action.playerScope ?? "controller", { controllerId, choices }).includes(owner.id))
          : state.players;
        for (const owner of owners) {
          const heroIndex = action.all ? 0 : owner.heroes.findIndex((hero) => hero.id === choices.targetHeroId);
          if (!action.all && heroIndex < 0) continue;
          const energized = action.all ? owner.heroes.splice(0) : owner.heroes.splice(heroIndex, 1);
          if (!energized.length) continue;
          for (const moved of energized) delete moved.instabrawl;
          applyEnergyEntryVisibility(energized, "hero");
          owner.energyZone.push(...energized);
          applyEnergizedEntryState(state, owner, energized, action.enters);
          emitEnergizedEvents(state, owner, energized, `${pending.id}:energize:${actionIndex}`, "hero");
          if (!action.all) break;
        }
      } else if (action.source === "self" && !player.energyZone.some((candidate) => candidate.id === card.id)) {
        for (const owner of state.players) owner.heroes = owner.heroes.filter((candidate) => candidate.id !== card.id);
        player.discard = player.discard.filter((candidate) => candidate.id !== card.id);
        applyEnergyEntryVisibility([card], "self");
        player.energyZone.push(card);
        applyEnergizedEntryState(state, player, [card], action.enters);
        emitEnergizedEvents(state, player, [card], `${pending.id}:energize:${actionIndex}`, "self");
      }
      return;
    }
    case "generate-energy": {
      const recipientIds = playerIdsForScope(state, action.playerScope ?? "controller", { controllerId, choices, chosenPlayerId: choices.targetPlayerId });
      for (const recipientId of recipientIds) {
        const recipient = playerById(state, recipientId);
        const amount = resolveNumber(action.amount, choices, recipientId);
        recipient.energy += Math.max(0, amount);
      }
      return;
    }
    case "uncharge-energy": {
      const recipientIds = playerIdsForScope(state, action.playerScope ?? "controller", { controllerId, choices, chosenPlayerId: choices.targetPlayerId });
      for (const recipientId of recipientIds) {
        const recipient = playerById(state, recipientId);
        const uncharged = new Set(activeUnchargedEnergyIds(recipient));
        const charged = recipient.energyZone.filter((energyCard) => !uncharged.has(energyCard.id));
        const amount = action.amount === "all"
? charged.length
: Math.max(0, Math.floor(resolveNumber(action.amount, choices, recipientId)));
        const requested = (choices.targetEnergyIds ?? []).filter((id) => charged.some((energyCard) => energyCard.id === id));
        const selected = requested.length
? requested.slice(0, amount)
: charged.slice(0, amount).map((energyCard) => energyCard.id);
        unchargeEnergyCards(state, recipientId, selected, {
producesEnergy: action.producesEnergy,
preventChargeStepRecharge: action.preventChargeStepRecharge,
        });
      }
      return;
    }
    case "prevent-charge-step-recharge": {
      for (const recipientId of playerIdsForScope(state, action.playerScope, { controllerId, choices, chosenPlayerId: choices.targetPlayerId })) {
        playerById(state, recipientId).energyChargeStepBlockedTurn = state.turn;
      }
      return;
    }
    case "recharge-energy": {
      if (choices.confirmed === false) return;
      const selected = action.amount === "all" ? undefined : (choices.targetEnergyIds ?? []).slice(0, Math.max(0, Math.floor(resolveNumber(action.amount))));
      rechargeEnergyCards(state, controllerId, selected);
      return;
    }
    case "set-stat":
      if (target) {
        const value = resolveNumber(action.value);
        const base = action.stat === "power" ? (topCard(target).bPower ?? target.bPower) : (topCard(target).damage ?? target.damage);
        const delta = value - base - temporaryAmount(state, target.id, action.stat);
        recordTemporaryCardStatModifier(state, pending, {kind:"modify-stat",stat:action.stat,amount:delta,duration:"turn"}, target.id, delta, instructionIndex, actionIndex);
      }
      return;
    case "set-rule":
      if (action.rule === "victor-stat") state.victorByDamage = action.value === "damage";
      return;
    case "win-game": {
      if (card.catalogId === DRAGONOID_MAXIMUS_CARD_ID) {
        // The printed condition is state-based. Its ordinary Evo program only
        // checks whether the unique effect should be staged after the Evo has
        // entered play; the staged object performs the actual game win.
        if (!pending.alternateWin) return;
        const sourceStillActive = playerById(state, controllerId).bakugan.some((bakugan) => (
bakugan.evoStack.at(-1)?.id === (pending.sourceId ?? card.id)
        ));
        if (!sourceStillActive) {
entry(state, "system", `${card.displayName || card.name}'s alternate win effect resolved without an active source.`);
return;
        }
      }
      completeMatch(state, controllerId, action.reason);
      return;
    }
    case "damage-to-hand": {
      const amount = state.pendingDamage;
      for (let index = 0; index < amount; index += 1) {
        const damageCard = player.deckCards.shift();
        if (!damageCard) break;
            player.hand.push({ ...damageCard, revealedToOpponentsUntil: undefined });
      }
      syncDeck(player);
      state.pendingDamage = 0;
      state.informationEpoch += 1;
      state.undoWindow = undefined;
      entry(state, "game", `${player.name} put all remaining damage into their hand.`);
      return;
    }
    case "end-turn":
      state.pendingDamage = 0;
      state.revealedFlip = undefined;
      state.batch = [];
      for (const owner of state.players) {
        if (action.recharge) rechargeEnergyCards(state, owner.id, undefined, { respectChargeStepLocks: true });
        owner.energy = 0;
      }
      beginTurn(state);
      entry(state, "game", `${card.name} ended the turn${action.recharge ? "" : " without recharging Energy"}.`);
      return;
    case "shuffle-deck":
      shuffleDeckDuringPlay(player);
      syncDeck(player);
      return;
case "swap-bakucore": {
  if (choices.confirmed === false) return;
  const holderBakugan = (holder: typeof action.leftHolder) => {
    if (holder === "source-bakugan") return allBakugan.find((candidate) => candidate.id === choices.sourceBakuganId);
    if (holder === "opponent-active") return activeBakugan(state, opponent.id);
    return activeBakugan(state, controllerId);
  };
  const leftBakugan = holderBakugan(action.leftHolder);
  const rightBakugan = holderBakugan(action.rightHolder);
  const leftCell = choices[action.leftCoreChoiceId];
  const rightCell = choices[action.rightCoreChoiceId];
  if (!leftBakugan || !rightBakugan || leftBakugan.id === rightBakugan.id
    || typeof leftCell !== "string" || typeof rightCell !== "string" || leftCell === rightCell) return;
  const leftPlacement = state.placements.find((placement) => placement.cell === leftCell);
  const rightPlacement = state.placements.find((placement) => placement.cell === rightCell);
  if (!leftPlacement || !rightPlacement
    || leftPlacement.attachedTo !== leftBakugan.id || rightPlacement.attachedTo !== rightBakugan.id
    || !leftBakugan.heldCoreCells.includes(leftCell) || !rightBakugan.heldCoreCells.includes(rightCell)) return;
  leftPlacement.attachedTo = rightBakugan.id;
  rightPlacement.attachedTo = leftBakugan.id;
  leftBakugan.heldCoreCells = leftBakugan.heldCoreCells.map((cell) => cell === leftCell ? rightCell : cell);
  rightBakugan.heldCoreCells = rightBakugan.heldCoreCells.map((cell) => cell === rightCell ? leftCell : cell);
  entry(
    state,
    "game",
    `${card.displayName || card.name} swapped ${leftPlacement.core.name} and ${rightPlacement.core.name}.`,
    card,
    "effect",
    controllerId,
  );
  return;
}
    case "move": {
      const actionAmount = Math.max(0, Math.floor(resolveNumber(action.amount)));
      if(action.sourceZone==="discard"&&action.verb==="return"){
        if(choices.confirmed===false)return;
        const ids=new Set(choices.discardCardIds??[]);
        const moved=player.discard.filter(c=>ids.has(c.id)&&(action.object!=="baku-gear"||c.type==="Baku-Gear")).slice(0,actionAmount);
        if(moved.length!==ids.size)return;
        player.discard=player.discard.filter(c=>!ids.has(c.id));player.hand.push(...moved);
        for(const c of moved)entry(state,"game",player.name+" returned "+c.name+" to hand.");return;
      }
      const destroyCount = (owner: PlayerState) => action.object === "hero"
        ? owner.heroes.length
        : action.object === "evo"
          ? owner.bakugan.reduce((sum, bakugan) => sum + bakugan.evoStack.length, 0)
          : action.object === "energy"
            ? owner.energyZone.length
            : 0;
      const tracksDestroyedObjects = action.verb === "destroy" && ["hero", "evo", "energy"].includes(action.object);
      const beforeByPlayer = tracksDestroyedObjects
        ? Object.fromEntries(state.players.map((owner) => [owner.id, destroyCount(owner)]))
        : undefined;

      if (action.verb === "destroy" && action.object === "card") {
        const id = choices.targetCardId;
        if (!id || choices.confirmed === false) return;
        const sourceId = pending.sourceId ?? card.id;
        for (const owner of state.players) {
          if (owner.heroes.some(hero => hero.id === id)) {
            destroyHero(state, controllerId, { ...choices, targetHeroId: id }, false, sourceId);
            return;
          }
          if (owner.energyZone.some(energy => energy.id === id)) {
            destroyEnergy(state, 1, [id]);
            return;
          }
          if (owner.bakugan.some(member => member.evoStack.at(-1)?.id === id)) {
            destroyEvo(state, controllerId, { ...choices, targetEvoId: id }, {}, sourceId);
            return;
          }
          for (const member of combatants(owner)) {
            const index = (member.bakuGear ?? []).findIndex(gear => gear.id === id);
            if (index < 0) continue;
            const [destroyed] = member.bakuGear!.splice(index, 1);
            owner.discard.push(destroyed);
            return;
          }
        }
      } else if (action.verb === "destroy" && action.object === "hero" && /destroy this/i.test(text)) {
        for (const owner of state.players) {
          const destroyed = owner.heroes.filter((hero) => hero.id === pending.sourceId || hero.id === card.id);
          const destroyedIds = new Set(destroyed.map((hero) => hero.id));
          const remaining: GameCard[] = [];
          for (const hero of owner.heroes) {
            if (!destroyedIds.has(hero.id) || !destroyHeroCard(state, owner, hero, pending.sourceId ?? card.id)) remaining.push(hero);
          }
          owner.heroes = remaining;
        }
      } else if (action.verb === "destroy" && action.object === "hero") {
        if (action.playerScope === "all-players") {
          for (const owner of state.players) {
            const remaining: GameCard[] = [];
            for (const hero of owner.heroes) {
              if (!destroyHeroCard(state, owner, hero, pending.sourceId ?? card.id)) remaining.push(hero);
            }
            owner.heroes = remaining;
          }
        } else destroyHero(state, controllerId, choices, actionAmount > 2, pending.sourceId ?? card.id);
      } else if (action.verb === "destroy" && action.object === "evo") destroyEvo(state, controllerId, choices, {
        allEnemy: actionAmount > 2 && action.playerScope !== "all-players",
        allPlayers: action.playerScope === "all-players",
        excludeSourceId: action.excludeSource ? pending.sourceId ?? card.id : undefined,
      }, pending.sourceId ?? card.id);
      else if (action.verb === "destroy" && action.object === "energy") {
        if (action.retainChoiceId && action.playerScope === "each-player") {
          for (const owner of state.players) {
            const scopedChoices = choices.simultaneousAnswers?.[owner.id] ?? choices;
            const selectedValue = scopedChoices[action.retainChoiceId];
            const keptIds = new Set(Array.isArray(selectedValue) ? selectedValue.map(String) : []);
            if (!keptIds.size || [...keptIds].some((id) => !owner.energyZone.some((energy) => energy.id === id))) continue;
            const destroyed = owner.energyZone.filter((energy) => !keptIds.has(energy.id));
            owner.energyZone = owner.energyZone.filter((energy) => keptIds.has(energy.id));
            owner.discard.push(...destroyed);
          }
        } else {
          const requested = choices.targetEnergyIds ?? [];
          const eligibleOwners = action.playerScope
            ? new Set(playerIdsForScope(state, action.playerScope, { controllerId, choices }))
            : new Set(state.players.map((owner) => owner.id));
          const eligibleIds = new Set(state.players
            .filter((owner) => eligibleOwners.has(owner.id))
            .flatMap((owner) => owner.energyZone.map((energy) => energy.id)));
          const selected = requested.filter((id) => eligibleIds.has(id));
          const available = eligibleIds.size;
          const amount = card.catalogId === "bb-97"
            ? selected.length
            : Math.min(actionAmount, available);
          // When fewer than N Energy cards exist, a mandatory "destroy N"
          // effect destroys everything available; it cannot fail atomically
          // because the caller selected fewer than its printed amount.
          if (selected.length === amount) { const destroyed=state.players.flatMap(p=>p.energyZone).filter(c=>selected.includes(c.id));destroyEnergy(state, amount, selected);recordResult({amount:destroyed.length,cardFactions:[...new Set(destroyed.flatMap(c=>effectiveCardFactions(c)))]});return; }
        }
      } else if (action.verb === "destroy" && action.object === "baku-gear") {
        const gearId = choices.targetCardId;
        if (gearId) for (const owner of state.players) {
          for (const bakugan of combatants(owner)) {
            const index = (bakugan.bakuGear ?? []).findIndex((gear) => gear.id === gearId);
            if (index < 0) continue;
            const [destroyed] = bakugan.bakuGear!.splice(index, 1);
            owner.discard.push(destroyed);
            break;
          }
        }
      } else if (action.verb === "control" && action.object === "hero") {
        const index = opponent.heroes.findIndex((hero) => hero.id === choices.targetHeroId);
        if (index >= 0) {
          const moved = opponent.heroes.splice(index, 1);
          for (const hero of moved) delete hero.instabrawl;
          player.heroes.push(...moved);
        }
      } else if (action.verb === "control" && action.object === "baku-gear") {
        const gearId = choices.targetCardId;
        const destination = target;
        if (gearId && destination && destination.open) for (const owner of state.players) {
          const sourceBakugan = combatants(owner).find((bakugan) => bakugan.bakuGear?.some((gear) => gear.id === gearId));
          const gearIndex = sourceBakugan?.bakuGear?.findIndex((gear) => gear.id === gearId) ?? -1;
          if (!sourceBakugan || gearIndex < 0 || (destination.bakuGear?.length ?? 0) >= 1) continue;
          const [gear] = sourceBakugan.bakuGear!.splice(gearIndex, 1);
          destination.bakuGear = [...(destination.bakuGear ?? []), gear];
          emitGameEvent(state, {
            id: `${pending.id}:gear-attach:${destination.id}:${gear.id}`,
            type: "gear-attach",
            playerId: controllerId,
            targetBakuganId: destination.id,
            sourceCards: [gear],
            choices,
          });
          break;
        }
      } else if (action.verb === "retract" && action.object === "bakugan") {
        const targets = actionAmount > 2
          ? state.players.flatMap((owner) => combatants(owner)).filter((bakugan) => bakugan.open)
          : target ? [target] : [];
        for (const candidate of targets) retractBakugan(state, candidate);
      }
      else if (action.verb === "attach" && action.object === "bakucore" && target) {
        const selectedCoreCell = choices.secondaryCoreCell ?? choices.coreCell;
        const placement = state.placements.find((candidate) => candidate.cell === selectedCoreCell && !candidate.attachedTo);
        const recipient = choices.secondaryTargetBakuganId
          ? state.players.flatMap((owner) => combatants(owner)).find((bakugan) => bakugan.id === choices.secondaryTargetBakuganId)
          : target;
        if (placement && recipient?.open) {
          placement.attachedTo = recipient.id;
          recipient.heldCoreCells.push(placement.cell);
        }
      } else if (action.verb === "attach" && action.object === "baku-gear" && target) {
        const cardOwner = playerById(state, pending.cardOwnerId ?? controllerId);
        const sourceIndex = cardOwner.discard.findIndex((candidate) => candidate.id === card.id);
        const attached = target.bakuGear ?? [];
        if (target.open && sourceIndex >= 0 && attached.length < 2) {
          const [gear] = cardOwner.discard.splice(sourceIndex, 1);
          target.bakuGear = [...(target.bakuGear ?? []), gear];
          emitGameEvent(state, {
            id: `${pending.id}:gear-attach:${target.id}:${gear.id}`,
            type: "gear-attach",
            playerId: controllerId,
            targetBakuganId: target.id,
            sourceCards: [gear],
            choices,
          });
        }
      } else if (action.verb === "remove" && action.object === "bakucore") {
        const owners = actionAmount > 2 && !action.targetChoiceId ? [opponent] : state.players;
        for (const owner of owners) for (const bakugan of combatants(owner)) {
          const cells = actionAmount > 2 ? (!action.targetChoiceId || bakugan.id===choices[action.targetChoiceId] ? [...bakugan.heldCoreCells] : []) : bakugan.heldCoreCells.filter((cell) => cell === choices.coreCell);
          for (const cell of cells) {
            const placement = state.placements.find((candidate) => candidate.cell === cell);
            if (placement) delete placement.attachedTo;
          }
          bakugan.heldCoreCells = bakugan.heldCoreCells.filter((cell) => !cells.includes(cell));
        }
      } else if (action.verb === "return" && action.object === "bakucore") {
        const placement = state.placements.find((candidate) => candidate.cell === choices.coreCell);
        if (placement) {
          delete placement.attachedTo;
          placement.revealed = false;
        }
      } else if (action.verb === "return" && action.object === "baku-gear") {
        const gearId = choices.targetCardId;
        if (gearId) for (const owner of state.players) {
          for (const bakugan of combatants(owner)) {
            const index = (bakugan.bakuGear ?? []).findIndex((gear) => gear.id === gearId);
            if (index < 0) continue;
            const [returned] = bakugan.bakuGear!.splice(index, 1);
            owner.hand.push({ ...returned, revealedToOpponentsUntil: undefined });
            break;
          }
        }
      } else if (action.verb === "return" && action.object === "card"
        && action.subject === "self" && action.destination === "owner-deck-bottom") {
        if (pending.kind === "card") {
          const cardOwner = playerById(state, pending.cardOwnerId ?? controllerId);
          if (!cardOwner.deckCards.some((candidate) => candidate.id === card.id)) {
            cardOwner.deckCards.push(card);
            syncDeck(cardOwner);
            entry(
              state,
              "game",
              `${card.displayName || card.name} returned to the bottom of ${cardOwner.name}'s deck.`,
              card,
              "effect",
              controllerId,
            );
          }
        }
      } else if (action.verb === "return" && action.object === "card") {
        if (action.subject === "self" && action.destination === "owner-hand") {
          const owner = playerById(state, pending.cardOwnerId ?? controllerId);
          returnSelfCardToHand(state, owner, card);
        } else if (choices.targetCardId) {
          for (const owner of state.players) {
            const heroIndex = owner.heroes.findIndex((candidate) => candidate.id === choices.targetCardId);
            if (heroIndex >= 0) {
              const returned = owner.heroes.splice(heroIndex, 1);
              for (const hero of returned) delete hero.instabrawl;
              owner.hand.push(...returned);
              break;
            }
            const bakugan = owner.bakugan.find((candidate) => candidate.evoStack.at(-1)?.id === choices.targetCardId);
            if (bakugan) {
              const returned = bakugan.evoStack.pop();
              if (returned) owner.hand.push(returned);
              break;
            }
          }
        } else if (!player.hand.some((candidate) => candidate.id === card.id)) {
          const owner = playerById(state, pending.cardOwnerId ?? controllerId);
          owner.discard = owner.discard.filter((candidate) => candidate.id !== card.id);
          owner.hand.push({ ...card, revealedToOpponentsUntil: undefined });
        }
      } else if (action.verb === "shuffle" && action.object === "card") {
        const fromHand = action.sourceZone === "hand";
        const ids = (fromHand ? choices.handCardIds : choices.discardCardIds) ?? [];
        const source = fromHand ? player.hand : player.discard;
        const moved = action.all ? [...source] : source.filter((candidate) => ids.includes(candidate.id)).slice(0, actionAmount);
        const movedIds = new Set(moved.map((candidate) => candidate.id));
        if (fromHand) player.hand = player.hand.filter((candidate) => !movedIds.has(candidate.id));
        else player.discard = player.discard.filter((candidate) => !movedIds.has(candidate.id));
        player.deckCards.push(...moved);
        shuffleDeckDuringPlay(player);
        syncDeck(player);
        recordResult({ amount: moved.length, amountByPlayer: { [player.id]: moved.length } });
        return;
      }

      if (beforeByPlayer) {
        const amountByPlayer = Object.fromEntries(state.players.map((owner) => [
          owner.id,
          Math.max(0, (beforeByPlayer[owner.id] ?? 0) - destroyCount(owner)),
        ]));
        recordResult({
          amount: Object.values(amountByPlayer).reduce((sum, amount) => sum + amount, 0),
          amountByPlayer,
        });
      }
      return;
    }
    case "reveal": {
      if (action.object === "bakucore") {
        const placement = state.placements.find((candidate) => candidate.cell === choices.coreCell && !candidate.attachedTo);
        if (placement) {
          placement.revealed = true;
          entry(state, "game", `${player.name} turned ${placement.core.name} face up in the Hide Matrix.`);
        }
      } else {
        const revealOwnerId = zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", { controllerId, choices })[0] ?? controllerId;
        const revealedCards = revealTopDeckCards(state, playerById(state, revealOwnerId), Math.max(0,Math.floor(resolveNumber(action.amount))));
        const revealed=revealedCards[0];
        recordResult({
          amount: revealedCards.length,
          ...(revealed ? { cardCost: revealed.cost === "X" ? 0 : revealed.cost } : {}),
        });
      }
      return;
    }
    case "compare-revealed-deck-costs": {
      const [own] = revealTopDeckCards(state, player, 1, "compare");
      const [other] = revealTopDeckCards(state, opponent, 1, "compare");
      const wins = own && other && (own.cost === "X" ? 0 : own.cost) > (other.cost === "X" ? 0 : other.cost);
      if (action.reward === "draw") {
        recordResult({ amount: wins ? 1 : 0 });
        if (wins) enqueueEffectDraw(state, player, 1, card.displayName || card.name, pending.id);
        return;
      }
      const targetChoiceId = action.targetChoiceId ?? "targetBakuganId";
      const opened = findCombatant(player, choices[targetChoiceId]);
      recordResult({ amount: wins && opened ? action.bonus || action.damageBonus || 0 : 0 });
      if (wins && opened) {
        if (action.bonus) executeRuleAction(state, pending, instruction, {
          kind: "modify-stat", stat: "power", amount: action.bonus, duration: "turn",
          scope: "target", targetChoiceId,
        }, instructionIndex, actionIndex);
        if (action.damageBonus) executeRuleAction(state, pending, instruction, {
          kind: "modify-stat", stat: "damage", amount: action.damageBonus, duration: "turn",
          scope: "target", targetChoiceId,
        }, instructionIndex, actionIndex + 1);
      }
      return;
    }
    case "amplify-stat-reduction": return;
    case "reduce-revealed-flip-cost": {
      const prep = state.flipPrePayment;
      const inspected = player.deckCards[0];
      if (!prep || prep.ready || prep.cardId !== pending.card.id || prep.controllerId !== controllerId
          || state.revealedFlip?.id !== prep.cardId || !prep.objectIds.includes(pending.id)
          || choices.confirmed !== true || !inspected || (action.excludedType && cardTypeMatches(inspected.type, action.excludedType))) return;
      revealTopDeckCards(state, player, 1);
      prep.reduction += Math.max(0, Math.floor(action.amount));
      entry(state, "game", `${pending.card.displayName || pending.card.name} costs ${action.amount} less Energy for this Flip decision.`, pending.card, "effect", controllerId);
      return;
    }
    case "scan-bottom": {
      if(choices.mode==="bottom"&&player.deckCards.length){player.deckCards.push(player.deckCards.shift()!);syncDeck(player);delete player.revealedDeckCardId;delete player.revealedDeckCardIds;} state.informationEpoch++;state.undoWindow=undefined;entry(state,"game",player.name+" completed Scan.");return;
    }
    case "inspection-reaction": {
      if(choices.confirmed!==true||!player.deckCards[0])return;const inspected=player.deckCards[0]; const reaction=inspected.effect.match(/If a \[Scan\] or Scrounge effect allows you to look at this card[\s\S]*?reveal (?:this|it) to ([\s\S]*)/i);if(!reaction)return;
      const recipient=allBakugan.find(b=>b.id===choices.targetBakuganId);if(!recipient)return;revealTopDeckCards(state,player,1);const source={...pending,card:inspected,sourceId:inspected.id};for(const match of reaction[1].matchAll(/([+-]\d+)\s*\[(B|Damage(?: Rating)?)\]/gi)){const stat=match[2].toLowerCase()==="b"?"power":"damage";recordTemporaryCardStatModifier(state,source,{kind:"modify-stat",stat,amount:Number(match[1]),duration:"turn"},recipient.id,Number(match[1]),instructionIndex,actionIndex);}
      return;
    }
    case "reorder-deck": {
      const ids = choices.orderedCardIds ?? [];
      const owner=playerById(state,zoneOwnerIdsFor(state,action.sourceOwner??"controller",{controllerId,choices})[0]??controllerId);
      const top = owner.deckCards.slice(0, Math.max(0, Math.floor(resolveNumber(action.amount))));
      if (ids.length !== top.length || new Set(ids).size !== ids.length || ids.some((id) => !top.some((card) => card.id === id))) return;
      const byId = new Map(top.map((candidate) => [candidate.id, candidate]));
      const ordered=ids.map(id=>byId.get(id)!);
      if(action.selectedDisposition){
        const selectedIds=choices.deckCardIds??(choices.deckCardId?[choices.deckCardId]:[]);
        if(new Set(selectedIds).size!==selectedIds.length||selectedIds.some(id=>!byId.has(id)))return;
        const selected=new Set(selectedIds),taken=ordered.filter(c=>selected.has(c.id)),rest=ordered.filter(c=>!selected.has(c.id));
        if(action.order==="random")shuffle(rest);
        owner.deckCards.splice(0,top.length);
        if(action.selectedDisposition==="hand"){
          player.hand.push(...taken.map(c=>({...c,revealedToOpponentsUntil:undefined})));
          for(const c of taken)entry(state,"game",player.name+" took "+c.name+" into hand.");
        }else owner.deckCards.unshift(...taken);
        if(action.destination==="bottom")owner.deckCards.push(...rest);else owner.deckCards.splice(action.selectedDisposition==="retain-for-play"?taken.length:0,0,...rest);
      }else owner.deckCards.splice(0, top.length, ...ordered);
      syncDeck(owner);
      state.informationEpoch += 1;
      state.undoWindow = undefined;
      entry(state, "game", `${player.name} reordered ${top.length} cards in ${owner.name}’s deck.`);
      return;
    }
    case "play": {
      if (alternateWinEffectPending(state)) {
        entry(state, "game", `${card.name} could not play another card while Dragonoid Maximus's alternate win effect was on the batch.`);
        return;
      }
      if (choices.confirmed === false) return;
      let sourceZone: PendingCardPlay["sourceZone"];
      let sourceOwnerId = controllerId;
      let selected: GameCard | undefined;
      if (action.source === "hand") {
        const ownerId = zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", { controllerId, choices })[0] ?? controllerId;
        const owner = playerById(state, ownerId);
        const selectedId = choices.handCardIds?.[0];
        if (!selectedId && ownerId === controllerId) {
          const opportunity: PendingEffectPlay = {
            controllerId,
            sourceOwnerId: ownerId,
            cardOwnerId: zoneOwnerIdsFor(state, action.destinationOwner ?? action.sourceOwner ?? "controller", { controllerId, choices })[0] ?? ownerId,
            parentEffectId: pending.id,
            instructionIndex,
            sourceName: card.displayName || card.name,
            free: action.free,
            optional: /\bmay\b/i.test(text),
            cardType: action.cardType,
            excludedCardTypes: action.excludedCardTypes,
            factions: action.factions,
            cardMechanic: action.cardMechanic,
            requiredBakuganId: action.onSourceBakugan ? choices.sourceBakuganId : undefined,
            cardName: action.cardName,
            maximumCost: action.maximumCost == null ? undefined : resolveNumber(action.maximumCost),
            resumePriority: state.priority,
            resumeDeadline: state.deadline,
            resumeStepLabel: state.stepLabel,
          };
          if (!owner.hand.some((candidate) => cardMatchesEffectPlayOpportunity(state, opportunity, candidate))) {
            entry(state, "game", `${card.name} had no legal card to play from hand.`);
            return;
          }
          state.pendingEffectPlay = opportunity;
          state.priority = controllerId;
          state.stepLabel = `${card.displayName || card.name} • Play a card from hand`;
          state.deadline = Date.now() + 35_000;
          pending.instructionIndex = instructionIndex;
          if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex;
          throw new CardPlayResolutionSuspended();
        }
        selected = owner.hand.find((candidate) => candidate.id === selectedId);
        sourceZone = "hand";
        sourceOwnerId = ownerId;
      } else if (action.source === "discard") {
        const ownerId = zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", { controllerId, choices })[0] ?? controllerId;
        const owner = playerById(state, ownerId);
        if(action.randomDiscard){
          shuffle(owner.discard);selected=owner.discard[0];
          if(selected){entry(state,"game",owner.name+" randomly revealed "+selected.name+" from the discard pile.");state.informationEpoch+=1;state.undoWindow=undefined;}
        }else{const selectedId=choices.discardCardIds?.[0];selected=owner.discard.find(candidate=>candidate.id===selectedId);}
        sourceZone = "discard";
        sourceOwnerId = ownerId;
      } else if (action.source === "self") {
        sourceZone = "discard";
        sourceOwnerId = pending.cardOwnerId ?? controllerId;
        selected = playerById(state, sourceOwnerId).discard.find((candidate) => candidate.id === card.id);
      } else if (action.source === "self-hand" || action.source === "revealed-hand") {
        sourceZone = "hand";
        sourceOwnerId = pending.cardOwnerId ?? controllerId;
        selected = playerById(state, sourceOwnerId).hand.find((candidate) => candidate.id === card.id);
      } else {
        sourceZone = "deck";
        sourceOwnerId=zoneOwnerIdsFor(state,action.sourceOwner??"controller",{controllerId,choices})[0]??controllerId;
        const owner=playerById(state,sourceOwnerId);
        const revealedId=action.requiresDeckSelection?choices.deckCardId:choices.deckCardId??owner.revealedDeckCardId;
        selected=owner.deckCards.find(candidate=>candidate.id===revealedId);
      }
      if (!selected || (action.cardType && !cardTypeMatches(selected.type, action.cardType))) return;
      if (action.excludedCardTypes?.some((type) => cardTypeMatches(selected.type, type))) return;
      if (action.factions?.length && !effectiveCardFactions(selected).some((faction) => action.factions!.includes(faction))) return;
      if (action.cardMechanic && !cardHasMechanic(selected, action.cardMechanic)) return;
      if (action.cardName) {
        const normalize = (value: string) => value
          .replace(/[\[\]]/g, "")
          .replace(/^(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\s+/i, "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        const wanted = normalize(action.cardName);
        if (![selected.displayName, selected.name].some((value) => normalize(value) === wanted)) return;
      }
      const printedCost = selected.cost === "X" ? (action.free ? 0 : Number.POSITIVE_INFINITY) : selected.cost;
      if (action.maximumCost != null && printedCost > resolveNumber(action.maximumCost)) return;
      const flipHeroAllowedByInstruction = selected.type === "Flip Hero" && (
        (action.cardType ? cardTypeMatches(selected.type, action.cardType) : false)
        || instruction.choices.some((choice) => (
          choice.id === "deckCardId"
          && (
            (choice.cardType ? cardTypeMatches(selected.type, choice.cardType) : false)
            || choice.cardTypes?.some((type) => cardTypeMatches(selected.type, type)) === true
          )
        ))
      );
      if (action.source === "revealed-deck" && (
        selected.type === "Flip"
        || (selected.type === "Flip Hero" && !flipHeroAllowedByInstruction)
      )) {
        delete player.revealedDeckCardId;
        return;
      }
      const childChoices: CardChoices = action.onSourceBakugan ? {targetBakuganId: choices.sourceBakuganId} : {};
      if (selected.type === "Evo") {
        const definition = ruleDefinitionForCard(selected);
        const printedTarget = choices.sourceBakuganId ?? choices.targetBakuganId;
        const candidate = player.bakugan.find((bakugan) => bakugan.id === printedTarget && canonicalEvoTargetAllowed(definition, bakugan))
          ?? (() => {
            const active = activeBakugan(state, controllerId);
            return active && canonicalEvoTargetAllowed(definition, active)
              ? active
              : player.bakugan.find((bakugan) => canonicalEvoTargetAllowed(definition, bakugan));
          })();
        if (candidate) {
          // The generic Evo declaration uses targetBakuganId while some
          // effect-originated plays historically carried sourceBakuganId.
          // Populate both aliases so the nested play does not reopen a target
          // choice that the parent effect has already determined.
          childChoices.sourceBakuganId = candidate.id;
          childChoices.targetBakuganId = candidate.id;
        }
      }
      const destinationOwnerId = zoneOwnerIdsFor(state, action.destinationOwner ?? action.sourceOwner ?? "controller", { controllerId, choices })[0]
        ?? sourceOwnerId;
      const request: PendingCardPlay = {
        controllerId,
        cardId: selected.id,
        sourceZone,
        sourceOwnerId,
        cardOwnerId: action.destinationOwner ? destinationOwnerId : sourceOwnerId,
        forcedFreeBase: action.free,
        origin: "effect",
        parentEffectId: pending.id,
        parentNextInstructionIndex: instructionIndex + 1,
        resumePriority: state.priority,
        resumeDeadline: state.deadline,
        resumeStepLabel: state.stepLabel,
        resumePhase: state.phase,
        optional: /\bmay\b/i.test(text),
        choices: childChoices,
      };
      try {
        const staged = stageCardPlayMutable(state, request);
        if (staged === "staged") {
          pending.instructionIndex = instructionIndex + 1;
          if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex + 1;
          throw new CardPlayResolutionSuspended();
        }
      } catch (error) {
        if (error instanceof CardPlayResolutionSuspended) throw error;
        if (request.optional) {
          entry(state, "game", `${card.name}: the optional free card play was unavailable and did nothing.`);
          return;
        }
        throw error;
      }
      return;
    }
    case "attack": {
      const attackAmount = Math.max(0, Math.floor(resolveNumber(action.amount)));
      state.pendingEffectDamageResume = {
        sourceEffectId: pending.id,
        phase: state.phase,
        priority: state.startingPlayer,
        deadline: deadlineFor(state.phase),
        stepLabel: state.stepLabel,
      };
      state.pendingLoser = opponent.id;
      state.pendingDamage = attackAmount;
      state.cardsFlippedThisAttack = 0;
      state.damageOrigin = pending.sourceId ?? pending.card.id;
      state.damageFaction = action.faction;
      state.damageFactions = action.factions?.length ? [...action.factions] : undefined;
      pending.instructionIndex = instructionIndex + 1;
      if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex + 1;
      setPhase(state, "damage", `Damage Step • ${attackAmount} incoming from ${pending.card.displayName || pending.card.name}`, opponent.id);
      entry(state, "game", `${pending.card.name} made a ${action.faction ?? "separate"} attack for ${attackAmount}.`);
      throw new DamageResolutionSuspended();
    }
    case "negate": {
      const selectedId = choices.targetEffectId;
      if (!selectedId) return;
      const index = state.batch.findIndex((effect) => {
        const printedCost = effect.card.cost === "X" ? Number.POSITIVE_INFINITY : effect.card.cost;
        return effect.id !== pending.id
          && effect.id === selectedId
          && !effect.negated
          && (!action.targetKinds?.length || action.targetKinds.includes(effect.kind))
          && (action.cardType === "any" || cardTypeMatches(effect.card.type, action.cardType))
          && (action.maximumCost == null || printedCost <= resolveNumber(action.maximumCost));
      });
      if (index >= 0) {
        const [negated] = state.batch.splice(index, 1);
        if (isRuleObject(negated)) negateRuleObject(negated);
        if(!negated.createdByEventId?.startsWith("game-start:")){
          pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],[{...cardInteractionTarget(negated.card,"target","negated"),key:"effect:"+negated.id}]);
          entry(state,"game",`${negated.card.displayName||negated.card.name} was negated.`,negated.card,"effect",negated.controllerId,effectInteraction(state,negated,"negated"));
        }
        if (negated.kind === "card" && ["Action", "Flip", "Flip Hero", "Hero", "Baku-Gear", "Evo"].includes(negated.card.type)) {
          if (action.destination?.zone === "energy" && action.destination.player === "target-controller") {
            const destination = playerById(state, negated.controllerId);
            if (!destination.energyZone.some((candidate) => candidate.id === negated.card.id)) {
              applyEnergyEntryVisibility([negated.card], "self");
              destination.energyZone.push(negated.card);
              applyEnergizedEntryState(state, destination, [negated.card], action.destination.enters);
              emitEnergizedEvents(state, destination, [negated.card], `${pending.id}:negate-energize:${actionIndex}`, "self");
            }
          } else {
            const owner = playerById(state, negated.cardOwnerId ?? negated.controllerId);
            if (!owner.discard.some((candidate) => candidate.id === negated.card.id)) owner.discard.push(negated.card);
          }
        }
        if (action.copy && choices.confirmed !== false) {
          const typed = isRuleObject(negated) ? negated : normalizeRuleObjects({ ...state, batch: [negated] }).batch[0];
          if (isRuleObject(typed)) state.batch.push(copyRuleObject(typed, controllerId, { independentChoices: true }));
        }
      }
      return;
    }
    case "search": {
      const index = player.deckCards.findIndex((candidate) => (
        candidate.id === choices.deckCardId
        && (!action.cardType || cardTypeMatches(candidate.type,action.cardType as CardType))
        && (!action.minimumFactions||new Set(effectiveCardFactions(candidate)).size>=action.minimumFactions)
      ));
      if (index >= 0) {
        const [found] = player.deckCards.splice(index, 1);
        player.hand.push({ ...found, revealedToOpponentsUntil: undefined });
        entry(state, "game", `${player.name} searched, revealed ${found.name}, put it into hand, then shuffled.`);
      }
      shuffleDeckDuringPlay(player);
      syncDeck(player);
      state.informationEpoch += 1;
      state.undoWindow = undefined;
      if(index<0)entry(state,"game",player.name+" shuffled their deck.");
      return;
    }
    case "copy": {
      if (choices.confirmed === false) return;
      const count = Math.max(0, Math.floor(action.count == null ? 1 : resolveNumber(action.count)));
      const copyControllers = playerIdsForScope(state, action.controller ?? "controller", { controllerId, choices, chosenPlayerId: choices.targetPlayerId });
      if (action.target === "next-action") {
        for (const copyControllerId of copyControllers) {
          state.copyNextAction[copyControllerId] = (state.copyNextAction[copyControllerId] ?? 0) + count;
        }
        return;
      }
      if (action.target === "played-action") {
        const selected = state.batch.find((effect) => effect.card.id === choices.eventCardId && effect.card.type === "Action" && !effect.negated);
        if (!selected) return;
        const normalized = isRuleObject(selected) ? selected : normalizeRuleObjects({ ...state, batch: [selected] }).batch[0];
        if (!isRuleObject(normalized)) return;
        for (const copyControllerId of copyControllers) {
          for (let copyIndex = 0; copyIndex < count; copyIndex += 1) {
            state.batch.push(copyRuleObject(normalized, copyControllerId, { independentChoices: action.independentChoices }));
          }
        }
        return;
      }
      if (action.target === "discarded-action-this-turn") {
      const selectedId = choices.targetCardId;
      if (typeof selectedId !== "string") return;
      const owner = state.players.find((candidate) => (
        (candidate.discardedCardIdsThisTurn ?? []).includes(selectedId)
        && candidate.discard.some((discarded) => discarded.id === selectedId && discarded.type === "Action")
      ));
      const selected = owner?.discard.find((discarded) => discarded.id === selectedId && discarded.type === "Action");
      if (!owner || !selected) return;
      const definition = ruleDefinitionForCard(selected);
      const ability = definition.abilities.find((candidate) => candidate.kind === "spell") ?? definition.abilities[0];
      if (!ability) return;
      for (const copyControllerId of copyControllers) {
        for (let copyIndex = 0; copyIndex < count; copyIndex += 1) {
          state.batch.push(createRuleObject({
            controllerId: copyControllerId,
            cardOwnerId: owner.id,
            card: selected,
            ability,
            choices: {},
            kind: "copy",
            sourceId: selected.id,
          }));
        }
      }
      return;
    }
      if (action.target === "revealed-action") {
        const ownerId = zoneOwnerIdsFor(state, action.sourceOwner ?? "controller", { controllerId, choices })[0] ?? controllerId;
        const owner = playerById(state, ownerId);
        const revealed = owner.deckCards.find((candidate) => candidate.id === owner.revealedDeckCardId && candidate.type === "Action");
        if (!revealed) return;
        const definition = ruleDefinitionForCard(revealed);
        const ability = definition.abilities.find((candidate) => candidate.kind === "spell") ?? definition.abilities[0];
        if (!ability) return;
        for (const copyControllerId of copyControllers) {
          for (let copyIndex = 0; copyIndex < count; copyIndex += 1) {
            state.batch.push(createRuleObject({ controllerId: copyControllerId, cardOwnerId: ownerId, card: revealed, ability, choices: {}, kind: "copy", sourceId: revealed.id }));
          }
        }
        return;
      }
      const targetChoiceId = action.targetChoiceId ?? "targetEffectId";
      const selectedId = choices[targetChoiceId];
      if (typeof selectedId !== "string") return;
      const selected = state.batch.find((effect) => effect.id === selectedId && effect.id !== pending.id && !effect.negated);
      if (!selected) return;
      const normalized = isRuleObject(selected) ? selected : normalizeRuleObjects({ ...state, batch: [selected] }).batch[0];
      if (!isRuleObject(normalized)) return;
      for (const copyControllerId of copyControllers) {
        for (let copyIndex = 0; copyIndex < count; copyIndex += 1) {
          state.batch.push(copyRuleObject(normalized, copyControllerId, { independentChoices: action.independentChoices }));
        }
      }
      return;
    }

  }
};

/** Record observations at the action boundary, not by comparing unrelated commands.
 * Only actual destruction of previously public permanents gets a red X. */
function executeTrackedRuleAction(state:MatchState,pending:PendingEffect,instruction:RuleInstruction,action:RuleAction,instructionIndex:number,actionIndex:number){
  const choices=instructionChoices(pending,instructionIndex);
  pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],selectedInteractionTargets(state,choices,pending.card.type==="Evo"));
  const destroying=action.kind==="move"&&action.verb==="destroy";
  const before=destroying?publicPermanentCards(state):[];
  const energyBefore=destroying?new Set(state.players.flatMap(p=>p.energyZone.map(c=>c.id))):null;
  const coreBefore=(action.kind==="move"||action.kind==="swap-bakucore")?state.placements.filter(p=>p.attachedTo||p.revealed).map(p=>({cell:p.cell,attachedTo:p.attachedTo,core:structuredClone(p.core)})):[];
  const discardedBefore=action.kind==="discard"?new Set(state.players.flatMap(p=>p.discard.map(c=>c.id))):null;
  executeRuleAction(state,pending,instruction,action,instructionIndex,actionIndex);
  if(before.length){
    const remaining=new Set(publicPermanentCards(state).map(c=>c.id));
    const discarded=new Set(state.players.flatMap(p=>p.discard.map(c=>c.id)));
    pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],before.filter(c=>!remaining.has(c.id)&&discarded.has(c.id)).map(c=>cardInteractionTarget(c,"affected","destroyed")));
  }
  if(energyBefore){
    const revealed=state.players.flatMap(p=>p.discard).filter(c=>energyBefore.has(c.id));
    pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],revealed.map(c=>cardInteractionTarget(c,"affected","destroyed")));
  }
  if(discardedBefore){
    const now=state.players.flatMap(p=>p.discard).filter(c=>!discardedBefore.has(c.id));
    pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],now.map(c=>cardInteractionTarget(c,"affected","discarded")));
  }
  for(const old of coreBefore){
    const next=state.placements.find(p=>p.cell===old.cell);
    if(old.attachedTo!==next?.attachedTo)pending.previewTargets=mergeInteractionTargets(pending.previewTargets??[],[coreInteractionTarget(old.core,"affected",next?.attachedTo?"attached":"removed")]);
  }
}

/** Execute and consume deterministic effects promised for the end of an attack. */
export function completeScheduledAttackActions(state: MatchState) {
  const rules = ensureRulesState(state);
  const due = rules.scheduledActions.filter((scheduled) => (
    scheduled.timing === "after-attack" && scheduled.createdTurn === state.turn
  ));
  if (!due.length) return;
  const dueIds = new Set(due.map((scheduled) => scheduled.id));
  rules.scheduledActions = rules.scheduledActions.filter((scheduled) => !dueIds.has(scheduled.id));
  for (const scheduled of due) {
    const instruction: RuleInstruction = {
      id: `${scheduled.id}:instruction`,
      condition: { kind: "always" },
      effects: scheduled.effects,
      actions: scheduled.effects,
      choices: [],
      sourceText: `After this attack: ${scheduled.card.effect}`,
    };
    const ability = {
      id: `${scheduled.id}:ability`,
      kind: "spell" as const,
      instructions: [instruction],
    };
    const object = createRuleObject({
      controllerId: scheduled.controllerId,
      cardOwnerId: scheduled.cardOwnerId,
      card: scheduled.card,
      ability,
      kind: "trigger",
      sourceId: scheduled.sourceId,
    });
    for (const [index, effect] of scheduled.effects.entries()) {
      executeTrackedRuleAction(state, object, instruction, effect, 0, index);
    }
  }
}

function ruleActionIsExecutable(action: RuleAction): boolean {
  if (action.kind === "choice") return false;
  if (action.kind === "sequence") return action.effects.some(ruleActionIsExecutable);
  if (action.kind === "conditional") {
    return action.whenTrue.some(ruleActionIsExecutable)
      || Boolean(action.whenFalse?.some(ruleActionIsExecutable));
  }
  return true;
}

function ruleActionMatches(
  action: RuleAction,
  predicate: (candidate: RuleAction) => boolean,
): boolean {
  if (predicate(action)) return true;
  if (action.kind === "sequence") return action.effects.some((nested) => ruleActionMatches(nested, predicate));
  if (action.kind === "conditional") return action.whenTrue.some((nested) => ruleActionMatches(nested, predicate))
    || Boolean(action.whenFalse?.some((nested) => ruleActionMatches(nested, predicate)));
  if (action.kind === "replacement") return action.replaceWith.some((nested) => ruleActionMatches(nested, predicate));
  if (action.kind === "schedule") return action.effects.some((nested) => ruleActionMatches(nested, predicate));
  return false;
}

function instructionHasAction(
  instruction: RuleInstruction,
  predicate: (candidate: RuleAction) => boolean,
) {
  return instruction.effects.some((action) => ruleActionMatches(action, predicate));
}

function instructionOffersRevealedDeckPlay(instruction: RuleInstruction) {
  return instructionHasAction(instruction, (action) => (
    action.kind === "play" && action.source === "revealed-deck"
  ));
}

function revealTopDeckCards(state:MatchState,owner:PlayerState,count:number, purpose: "selection" | "compare" = "selection"){
  const cards=owner.deckCards.slice(0,count);
  const known=new Set(owner.revealedDeckCardIds??(owner.revealedDeckCardId?[owner.revealedDeckCardId]:[]));
  const newlyRevealed=cards.filter(c=>!known.has(c.id));
  // A comparison reveals both cards publicly without authorising later selection.
  if (purpose === "selection") {
    owner.revealedDeckCardIds=cards.map(c=>c.id);
    owner.revealedDeckCardId=cards[0]?.id;
  }
  if(newlyRevealed.length){state.informationEpoch+=1;state.undoWindow=undefined;for(const c of newlyRevealed)entry(state,"game",owner.name+" revealed "+c.name+" from the top of their deck.");}
  return cards;
}

function stageMandatoryDeckReveal(state:MatchState,pending:PendingEffect,instruction:RuleInstruction,schema:ReturnType<typeof buildChoiceSchema>){
  const field=schema.fields.find(f=>f.kind==="deck-order"&&f.visibility==="public"&&(f.deckScope?.kind==="top"||f.requestedWindowSize));
  if(!field)return;
  const ownerId=field.options[0]?.ownerId??pending.controllerId;
  const cards=revealTopDeckCards(state,playerById(state,ownerId),field.deckScope?.kind==="top"?field.deckScope.count:field.requestedWindowSize??1);
  const revealed=cards[0];
  if(cards.length!==1||(revealed?.type!=="Flip"&&revealed?.type!=="Flip Hero")||!instructionOffersRevealedDeckPlay(instruction))return;
  const confirmation=schema.fields.find(f=>f.id==="confirmed");
  if(confirmation)confirmation.options=confirmation.options.filter(o=>o.id==="no");
}

function captureResolvedInstructionValues(
  state: MatchState,
  pending: PendingEffect,
  instruction: RuleInstruction,
  instructionIndex: number,
) {
  if (!isRuleObject(pending)) return;
  const scopedChoices = instructionChoices(pending, instructionIndex);
  pending.valueSnapshots = captureInstructionValues(state, instruction, "resolve", {
    controllerId: pending.controllerId,
    chosenPlayerId: scopedChoices.targetPlayerId,
    choices: scopedChoices,
    sourceCardId: pending.sourceId ?? pending.card.id,
    sourceBakuganId: scopedChoices.sourceBakuganId,
  }, pending.valueSnapshots ?? {});
}

function stageResolutionInstructionChoice(
  state: MatchState,
  pending: PendingEffect,
  instruction: RuleInstruction,
  instructionIndex: number,
  stopWhenEmpty?: keyof CardChoices,
): "continue" | "suspend" | "skip" {
  const skip = (reason: string) => {
    traceEngine(() => ({
      kind: "choice", label: pending.card.displayName || pending.card.name, outcome: "skipped",
      detail: { effectId: pending.id, instructionId: instruction.id, instructionIndex, reason },
    }));
    return "skip" as const;
  };
  const existing = pending.resolvedChoices?.[String(instructionIndex)];
  const partialSync = Boolean(existing?.syncCardId && instruction.choices.some((choice) => choice.id === "syncCardId"));
  // Ask whether to use an optional targeted effect before asking for targets.
  // Accepted confirmations are preserved while a second choice is staged.
  const optionalTargetSelection = instruction.choices.some((choice) => choice.id === "confirmed")
    && instruction.choices.some((choice) => choice.id !== "confirmed" && choice.timing === "resolve")
    && /\bmay\b/i.test(instruction.sourceText)
    // Keep multi-player and payment/permission decisions in their existing
    // compound workflow; only stage the source controller's target choices.
    && instruction.choices.every((choice) => choice.chooser === "controller")
    && !instruction.choices.some((choice) => choice.id === "mode" || choice.id === "syncCardId")
    // Selectable hand/discard Energize needs its source cards and confirmation together.
    // Payment-gated clauses also retain their target fields so legality is
    // checked before payment and the accepted answer can resolve atomically.
    && !instruction.actions.some((action) => action.kind === "pay-energy"
      || (action.kind === "energize" && (action.source === "hand" || action.source === "discard")))
    // Inspection windows must be shown before the optional play decision.
    // Keep the viewer, selection and confirmation in one resolution schema.
    && !instruction.choices.some((choice) => choice.id === "orderedCardIds" && choice.deckScope?.kind === "top");
  const partialOptionalTarget = optionalTargetSelection && existing?.confirmed === true
    && instruction.choices.some((choice) => choice.id !== "confirmed"
      && choice.timing === "resolve" && existing[choice.id] == null);
  if (existing && !partialSync && !partialOptionalTarget) {
    captureResolvedInstructionValues(state, pending, instruction, instructionIndex);
    return existing.confirmed === false ? skip("Controller declined") : "continue";
  }
  if (!instruction.effects.some(ruleActionIsExecutable)) {
    captureResolvedInstructionValues(state, pending, instruction, instructionIndex);
    return "continue";
  }
  const schema = instruction.independentChoices ? buildChoiceSchemaFromSpecs(state,pending.controllerId,pending.card,instruction.choices.map(c=>({...c,timing:"resolve" as const})),"resolve",instructionChoices(pending,instructionIndex)) : buildChoiceSchema(
    state,
    pending.controllerId,
    pending.card,
    instruction.sourceText,
    instructionChoices(pending, instructionIndex),
    "resolve",
  );
  const delegatesHandPlayToHud = instruction.actions.some((action) => (
    action.kind === "play"
    && action.source === "hand"
    && (action.sourceOwner == null || action.sourceOwner === "controller")
  ));
  schema.fields = schema.fields.filter((field) => (
    !(field.id === "xValue" && pending.choices.xValue != null)
    && !(delegatesHandPlayToHud && (field.id === "handCardIds" || field.id === "confirmed"))
  ));
  // Optional Sync gates any choices that follow it in the same printed
  // clause. They are initially skippable so declining Sync can resolve the
  // clause; a successful reveal promotes the remaining choices to required
  // and asks for them before the gated effects execute.
  const syncField = schema.fields.find((field) => field.id === "syncCardId");
  if (partialSync) {
    schema.fields = schema.fields
      .filter((field) => field.id !== "syncCardId")
      .map((field) => ({ ...field, minimum: Math.max(1, field.minimum), required: true }));
  } else if (syncField?.minimum === 0) {
    schema.fields = schema.fields.map((field) => field.id === "syncCardId"
      ? field
      : { ...field, minimum: 0, required: false });
  }
  if (optionalTargetSelection) {
    schema.fields = existing?.confirmed === true
      ? schema.fields.filter((field) => field.id !== "confirmed")
      : schema.fields.filter((field) => field.id === "confirmed");
  }
  const payAction = instruction.actions.find((action): action is Extract<RuleAction, { kind: "pay-energy" }> => action.kind === "pay-energy");
  if (payAction) {
    const payAmount = evaluateNumberValue(state, payAction.amount, {
      controllerId: pending.controllerId,
      choices: instructionChoices(pending, instructionIndex),
      sourceCardId: pending.sourceId ?? pending.card.id,
      moment: "resolve",
    });
    const confirmation = schema.fields.find((field) => field.id === "confirmed");
    if (confirmation) {
      const paymentUnavailable = maximumPayableEnergy(state, pending.controllerId) < payAmount;
      const targetUnavailable = schema.fields.some((field) => (
        field.id !== "confirmed"
        && field.minimum > 0
        && field.options.filter((option) => !option.disabled).length < field.minimum
      ));
      const reason = paymentUnavailable
        ? `Requires ${payAmount} available Energy`
        : targetUnavailable ? "No legal target or card is available" : undefined;
      if (reason) confirmation.options = confirmation.options.map((option) => (
        option.id === "yes" ? { ...option, disabled: true, description: reason } : option
      ));
    }
  }
  if (!schema.fields.length) {
    captureResolvedInstructionValues(state, pending, instruction, instructionIndex);
    return "continue";
  }
  const flipDiscount = instruction.effects.find((effect): effect is Extract<RuleAction,{kind:"reduce-revealed-flip-cost"}> => effect.kind === "reduce-revealed-flip-cost");
  const inspectionReaction = instruction.effects.some(effect => effect.kind === "inspection-reaction");
  if (flipDiscount || inspectionReaction) {
    const confirmField = schema.fields.find(field=>field.id==="confirmed");
    const inspected=playerById(state,pending.controllerId).deckCards[0];
    const reason=flipDiscount && (!inspected || (flipDiscount.excludedType && cardTypeMatches(inspected.type,flipDiscount.excludedType)))
      ? "The inspected card does not meet Scrounge's condition"
      : inspectionReaction && !schema.fields.find(field=>field.id==="targetBakuganId")?.options.some(option=>!option.disabled)
        ? "No legal combatant" : undefined;
    if(reason && confirmField)confirmField.options=confirmField.options.map(option=>option.id==="yes"?{...option,disabled:true,description:reason}:option);
  }
  stageMandatoryDeckReveal(state, pending, instruction, schema);
  const topDeckSelection = schema.fields.find((field) => field.kind==="deck-card");
  if (
    schema.fields.some((field) => field.kind === "deck-order" && field.requestedWindowSize)
    && topDeckSelection
    && topDeckSelection.options.length === 0
  ) {
    const confirmation = schema.fields.find((field) => field.id === "confirmed");
    if (confirmation) confirmation.options = confirmation.options.filter((option) => option.id === "no");
  }
  const emptyTopDeckWindow = schema.fields.some((field) => (
    field.kind === "deck-order"
    && field.requestedWindowSize
    && field.options.length === 0
  ));
  if (emptyTopDeckWindow) {
    entry(state, "game", `${pending.card.name}: there were no cards to inspect, so the clause did nothing.`);
    return skip("No cards in the inspection window");
  }
  const repeatField = stopWhenEmpty
    ? schema.fields.find((field) => field.id === stopWhenEmpty)
    : undefined;
  if (repeatField && repeatField.options.length === 0) return skip("No repeat selections available");
  const selectionCondition = instruction.condition;
  const selectionField = selectionCondition.kind === "selection-made"
    ? schema.fields.find((field) => field.id === selectionCondition.choiceId)
    : undefined;
  if (selectionField && selectionField.options.length === 0) return skip("No selections available for the condition");
  // A replacement-style Sync instruction can contain a non-Sync fallback
  // branch (for example Aquofreeze Beam's base +200 B). If the optional Sync
  // reveal has no legal cards, that means Sync was not used; continue so the
  // instruction's conditional can execute its fallback instead of skipping
  // the whole instruction.
  if (syncField?.minimum === 0 && syncField.options.length === 0) {
    captureResolvedInstructionValues(state, pending, instruction, instructionIndex);
    return "continue";
  }
  if (schema.fields.every((field) => field.maximum === 0 && field.options.length === 0)) return skip("No targets available");
  if (!schemaHasLegalCompletion(schema)) {
    entry(state, "game", `${pending.card.name}: the clause had no legal choice and did nothing.`);
    return skip("Choice has no legal completion");
  }
  const handViewer = schema.fields.find((field) => field.viewerOnly&&field.kind==="hand-cards");
  if (handViewer) {
    const revealedIds = new Set(handViewer.options.map((option) => option.id));
    const revealedCards = state.players.flatMap((owner) => owner.hand)
      .filter((candidate) => revealedIds.has(candidate.id));
    const revealTriggers = emitHandRevealEvents(
      state,
      handViewer.options[0]?.ownerId ?? pending.controllerId,
      revealedCards,
      pending.card,
      `${pending.id}:hand-reveal:${instructionIndex}`,
    );
    if (revealTriggers.length) {
      resolveImmediateRuleObjects(state, revealTriggers);
      if (state.pendingChoice || state.pendingReroll || state.pendingCoinFlip) return "suspend";
    }
  }
  state.pendingChoice = {
    id: uid(),
    kind: "resolution",
    controllerId: pending.controllerId,
    cardId: pending.card.id,
    schema,
    answers: {},
    createdVersion: state.version,
    pendingEffectId: pending.id,
    instructionIndex,
    resumePriority: state.priority,
    resumeDeadline: state.deadline,
    resumeStepLabel: state.stepLabel,
    irreversibleInformation: false,
  };
  state.priority = schema.fields[0]?.chooserId ?? pending.controllerId;
  state.stepLabel = `${pending.card.displayName || pending.card.name} • Resolve clause ${instructionIndex + 1}`;
  state.deadline = Date.now() + 35_000;
  pending.instructionIndex = instructionIndex;
  if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex;
  return "suspend";
}

function effectProgram(pending:PendingEffect) {
 if(isRuleObject(pending)){
   const ability=ruleDefinitionForCard(pending.card).abilities.find(a=>a.id===pending.abilityId && a.kind==="pre-payment");
   if(ability)return {cardId:pending.definitionId,source:pending.effect??pending.card.effect,instructions:ability.instructions};
 }
 const program=compileCardEffect(pending.card,pending.effect??pending.card.effect);
 if(pending.kind==="card"&&(pending.choices.stoke===true||pending.choices.stoke==="yes")&&/\bStoke\s*:/i.test(pending.card.effect)) return {...program,instructions:[...program.instructions,...program.instructions.map(i=>({...i,id:i.id+":stoke",independentChoices:true}))]};
 return program;
}
function resolvePendingEffect(state: MatchState, pending: PendingEffect) {
  if (isRuleObject(pending)) beginRuleObjectResolution(pending);
  // A combatant's printed characteristics are evaluated while it is in play,
  // not executed as a spell when its card resolves.
  if (pending.kind === "card" && pending.card.type === "Geogan") {
    deployTemporaryCombatant(state, pending);
    if (isRuleObject(pending)) completeRuleObject(pending);
    state.batch = state.batch.filter(candidate => candidate.id !== pending.id);
    return true;
  }
  const program = effectProgram(pending);
  let result: ReturnType<typeof executeRuleProgram>;
  try {
    result = executeRuleProgram(program, {
      traceSource: {
        cardId: pending.card.id,
        card: pending.card.displayName || pending.card.name,
        effectId: pending.id,
        abilityId: isRuleObject(pending) ? pending.abilityId : undefined,
      },
      conditionIsActive: (instruction, instructionIndex) => {
        if (isRuleObject(pending)) {
          pending.valueSnapshots = captureRuleConditionValues(state, instruction.condition, "resolve", {
            controllerId: pending.controllerId,
            chosenPlayerId: pending.choices.targetPlayerId,
            choices: pending.choices,
            sourceCardId: pending.sourceId ?? pending.card.id,
            sourceBakuganId: pending.choices.sourceBakuganId,
          }, pending.valueSnapshots ?? {});
        }
        return ruleConditionIsActive(state, pending, instruction, instructionIndex);
      },
      beforeInstruction: (instruction, instructionIndex) => {
        if (hasQueuedEffectDraw(state)) {
          pending.instructionIndex = instructionIndex;
          if (isRuleObject(pending)) pending.cursor.instructionIndex = instructionIndex;
          return "suspend";
        }
        return stageResolutionInstructionChoice(state, pending, instruction, instructionIndex);
      },
      execute: (action, instruction, cursor) => {
        executeTrackedRuleAction(state, pending, instruction, action, cursor.instructionIndex, cursor.effectIndex);
        pending.instructionIndex = cursor.instructionIndex;
      },
      afterInstruction: (instruction, instructionIndex) => {
        const choiceId = instruction.repeatWhileSelected;
        if (!choiceId) return "continue";
        const selected = pending.resolvedChoices?.[String(instructionIndex)]?.[choiceId];
        const madeSelection = Array.isArray(selected) ? selected.length > 0 : Boolean(selected);
        if (!madeSelection) return "continue";
        delete pending.resolvedChoices?.[String(instructionIndex)];
        const readiness = stageResolutionInstructionChoice(
          state,
          pending,
          instruction,
          instructionIndex,
          choiceId,
        );
        return readiness === "suspend" ? "suspend" : "continue";
      },
    }, pending.instructionIndex ?? 0);
  } catch (error) {
    if (error instanceof RerollResolutionSuspended || error instanceof DamageResolutionSuspended || error instanceof CoinFlipResolutionSuspended || error instanceof CardPlayResolutionSuspended) return false;
    throw error;
  }

  if (!result.completed) return false;
  pending.instructionIndex = result.instructionIndex;
  const player = playerById(state, pending.controllerId);
  const cardOwner = playerById(state, pending.cardOwnerId ?? pending.controllerId);
  const choices = {
    ...pending.choices,
    ...Object.values(pending.resolvedChoices ?? {}).reduce<CardChoices>((merged, answer) => ({ ...merged, ...answer }), {}),
  };
  if (pending.kind === "card" && (pending.card.type === "Hero" || pending.card.type === "Flip Hero")
    && !player.heroes.some((card) => card.id === pending.card.id)
    && !player.energyZone.some((card) => card.id === pending.card.id)) {
    player.heroes.push(pending.card);
  } else if (pending.kind === "card" && pending.card.type === "Evo") {
    const target = player.bakugan.find((bakugan) => bakugan.id === (choices.sourceBakuganId ?? choices.targetBakuganId));
    if (target && canonicalEvoTargetAllowed(ruleDefinitionForCard(pending.card), target)) {
      target.evoStack.push(pending.card);
      const wasFaceDown = !target.open && !(target as Bakugan & { characterFaceUp?: boolean }).characterFaceUp;
      (target as Bakugan & { characterFaceUp?: boolean }).characterFaceUp = true;
      if (wasFaceDown) entry(state, "game", `${target.name}'s Character card was turned face up before its Evo entered play.`);
    } else player.discard.push(pending.card);
  } else if (pending.kind === "card" && pending.card.type === "Baku-Gear") {
    const target = findCombatant(player, choices.targetBakuganId);
    if (target) {
      target.bakuGear = [...(target.bakuGear ?? []), pending.card];
      emitGameEvent(state, {
        id: `${pending.id}:gear-attach:${target.id}:${pending.card.id}`,
        type: "gear-attach",
        playerId: pending.controllerId,
        targetBakuganId: target.id,
        sourceCards: [pending.card],
        choices,
      });
      const attached = target.bakuGear ?? [];
      if (attached.length > 1 && !attached.some(isDualWieldGear)) {
        state.pendingChoice = {
          id: uid(),
          kind: "gear-replacement",
          controllerId: pending.controllerId,
          cardId: pending.card.id,
          schema: {
            id: `${state.id}:${state.version}:${pending.card.id}:gear-replacement`,
            sourceId: pending.card.id,
            sourceName: pending.card.displayName || pending.card.name,
            controllerId: pending.controllerId,
            timing: "resolve",
            simultaneous: false,
            fields: [{
              id: "keepBakuGearId",
              kind: "mode",
              label: "Choose the Baku-Gear to keep",
              chooserId: pending.controllerId,
              visibility: "public",
              timing: "resolve",
              minimum: 1,
              maximum: 1,
              required: true,
              options: attached.map((gear) => ({
                id: gear.id,
                label: gear.displayName || gear.name,
                description: gear.id === pending.card.id ? "Newly played Baku-Gear" : "Already attached Baku-Gear",
              })),
            }],
          },
          answers: {},
          createdVersion: state.version,
          pendingEffectId: pending.id,
          resumePriority: state.priority,
          resumeDeadline: state.deadline,
          resumeStepLabel: state.stepLabel,
          gearReplacement: { bakuganId: target.id, gearIds: attached.map((gear) => gear.id) },
        };
        state.priority = pending.controllerId;
        state.stepLabel = `${pending.card.displayName || pending.card.name} • Choose Baku-Gear`;
        state.deadline = Date.now() + 35_000;
      }
    }
    else cardOwner.discard.push(pending.card);
  } else if (pending.kind === "card" && pending.card.type === "Action"
    && !player.hand.some((card) => card.id === pending.card.id)
    && !player.discard.some((card) => card.id === pending.card.id)
    && !player.energyZone.some((card) => card.id === pending.card.id)) {
    if (!cardOwner.deckCards.some((card) => card.id === pending.card.id)) {
      if (actionCardsEnergizeUnchargedForPlayer(state, player.id)) {
        // Redirect the Action's normal post-resolution discard destination.
        // Self-moving Actions that already entered another zone are excluded
        // by the enclosing presence guards.
        applyEnergyEntryVisibility([pending.card], "self");
        player.energyZone.push(pending.card);
        applyEnergizedEntryState(state, player, [pending.card], "uncharged");
        emitEnergizedEvents(state, player, [pending.card], `${pending.id}:action-to-energy`, "self");
      } else cardOwner.discard.push(pending.card);
    }
  } else if (pending.kind === "card" && pending.card.type === "Flip"
    && !player.hand.some((card) => card.id === pending.card.id)
    && !player.discard.some((card) => card.id === pending.card.id)
    && !player.energyZone.some((card) => card.id === pending.card.id)) {
    cardOwner.discard.push(pending.card);
  }
  for (const owner of state.players) {
    if (owner.id === player.id || choices.orderedCardIds?.includes(owner.revealedDeckCardId ?? "")){delete owner.revealedDeckCardId;delete owner.revealedDeckCardIds;}
  }
  if (isRuleObject(pending)) completeRuleObject(pending);
  // Completion and removal are one transaction. Self-moving effects such as
  // Turn to Energy must never leave a terminal rule object stranded in the
  // batch if a caller resumes through a different continuation path.
  state.batch = state.batch.filter((candidate) => candidate.id !== pending.id);
  delete state.coinFlipResults[pending.id];
  if (!pending.alternateWin) stageDragonoidMaximusWinEffect(state);
  const interaction=effectInteraction(state,pending,"resolved");
  if(interaction)entry(state, "game", `${pending.card.name} finished resolving its typed rule program.`, pending.card, "effect", pending.controllerId,interaction);
  else entry(state,"game","Start-of-game effect resolved.");
  traceEngine(() => ({
    kind: "effect",
    label: pending.card.displayName || pending.card.name,
    outcome: "completed",
    detail: { effectId: pending.id, cardId: pending.card.id, controllerId: pending.controllerId },
  }), "effect");
  return true;
}

export function completeCoinFlip(input: MatchState, playerId: string) {
  const state = cloneMatch(input);
  const pending = state.pendingCoinFlip;
  if (!pending) throw new Error("There is no coin flip waiting to finish.");
  if (pending.controllerId !== playerId) throw new Error("Only the resolving card's controller can finish this coin flip.");
  const effect = state.batch.find((candidate) => candidate.id === pending.sourceEffectId);
  state.pendingCoinFlip = undefined;
  state.priority = pending.resumePriority;
  state.deadline = Math.max(pending.resumeDeadline, deadlineFor(state.phase));
  state.stepLabel = pending.resumeStepLabel;
  state.passes = [];
  if (!effect) {
    delete state.coinFlipResults[pending.sourceEffectId];
    return withVersion(state);
  }
  const completed = resolvePendingEffect(state, effect);
  if (completed && !hasQueuedEffectDraw(state)) {
    state.priority = state.startingPlayer;
    state.deadline = deadlineFor(state.phase);
  }
  return withVersion(state);
}

export function resumePendingEffectAfterDamage(state: MatchState) {
  const resume = state.pendingEffectDamageResume;
  if (!resume) return false;
  delete state.pendingEffectDamageResume;
  state.pendingDamage = 0;
  state.pendingLoser = "";
  state.damageOrigin = "";
  state.damageFaction = undefined; state.damageFactions = undefined;
  state.revealedFlip = undefined;
  state.phase = resume.phase;
  state.priority = resume.priority;
  state.deadline = Math.max(resume.deadline, deadlineFor(resume.phase));
  state.stepLabel = resume.stepLabel;
  state.passes = [];

  const effect = state.batch.find((candidate) => candidate.id === resume.sourceEffectId);
  if (effect) {
    const completed = resolvePendingEffect(state, effect);
    if (completed) state.batch = state.batch.filter((candidate) => candidate.id !== effect.id);
    if (!completed || state.pendingChoice || state.pendingReroll || hasQueuedEffectDraw(state)) return true;
  }
  finalizeRerollContinuation(state, resume.sourceEffectId);
  if (!state.pendingChoice && !state.pendingReroll && !hasQueuedEffectDraw(state)
    && ["preRoll", "power", "victor", "postDamage", "endPlay"].includes(state.phase)) {
    state.priority = state.startingPlayer;
    state.deadline = deadlineFor(state.phase);
  }
  return true;
}

export function resumePendingEffectAfterDraw(state: MatchState, sourceEffectId?: string) {
  if (!sourceEffectId) {
    finalizeRerollContinuation(state, state.pendingRerollOpenEvent?.sourceEffectId);
    return;
  }
  const effect = state.batch.find((candidate) => candidate.id === sourceEffectId);
  if (effect) {
    const completed = resolvePendingEffect(state, effect);
    if (completed) state.batch = state.batch.filter((candidate) => candidate.id !== effect.id);
    if (!completed || state.pendingChoice || state.pendingReroll || hasQueuedEffectDraw(state)) return;
  }
  finalizeRerollContinuation(state, sourceEffectId);
  if (!state.pendingChoice && !state.pendingReroll && !hasQueuedEffectDraw(state)
    && ["preRoll", "power", "victor", "postDamage", "endPlay"].includes(state.phase)) {
    state.priority = state.startingPlayer;
    state.deadline = deadlineFor(state.phase);
  }
  // Manual Draw completion bypasses withVersion; finish the Energize Step
  // here too, once the paid Energize trigger and any other Batch effects end.
  if (state.phase === "energize" && state.players.every((player) => player.energizedThisTurn)
    && state.batch.length === 0 && state.triggerOrders.length === 0
    && !state.pendingChoice && !hasQueuedEffectDraw(state)) {
    setPhase(state, "selection", "Roll Phase • Selection Step", state.startingPlayer);
  }
}

const applyEffect = (state: MatchState, pending: PendingEffect) => resolvePendingEffect(state, pending);

/** Start an already-paid effect without mutating and then reconstructing state. */
export const resolveStructuredEffect = (input: MatchState, pending: PendingEffect) => {
  const state = cloneMatch(input);
  if (!state.batch.some((candidate) => candidate.id === pending.id)) state.batch.push(pending);
  // cloneMatch normalizes the existing batch, but callers of this public
  // helper may provide a legacy PendingEffect after that normalization has
  // happened. Normalize again so result snapshots and previous-result values
  // are recorded on a RuleObject just as they are in the production reducer.
  normalizeRuleObjects(state);
  const live = state.batch.find((candidate) => candidate.id === pending.id)!;
  if (resolvePendingEffect(state, live)) state.batch = state.batch.filter((candidate) => candidate.id !== live.id);
  return withVersion(state);
};

const staticModifier = (state: MatchState, bakugan: Bakugan, owner: PlayerState) => {
  const evaluated = evaluateBakuganCharacteristics(state, bakugan, owner);
  return {
    power: evaluated.power,
    damage: evaluated.damage,
    frost: evaluated.frostStrike,
    double: evaluated.doubleStrike,
    shadow: evaluated.shadowStrike,
  };
};

export const totalPower = (state: MatchState, playerId: string) => {
  const bakugan = activeBakugan(state, playerId); const roll = state.rolls[playerId];
  return !bakugan || roll?.result === "miss-closed" ? 0 : staticModifier(state, bakugan, playerById(state, playerId)).power;
};
export const totalDamage = (state: MatchState, playerId: string) => {
  const bakugan = activeBakugan(state, playerId); return bakugan ? staticModifier(state, bakugan, playerById(state, playerId)).damage : 0;
};

const tieBreak = (state: MatchState) => {
  while (true) {
    const cards = state.players.map((player) => ({ player, card: player.deckCards.shift() })); cards.forEach(({ player }) => syncDeck(player));
    if (cards.every(({ card }) => !card)) return "";
    if (!cards[0].card) return cards[1].player.id; if (!cards[1].card) return cards[0].player.id;
    cards.forEach(({ player, card }) => player.discard.push(card!));
    const costs = cards.map(({ card }) => card!.cost === "X" ? 0 : card!.cost); entry(state, "random", `B-Power tie-break flipped costs ${costs[0]} and ${costs[1]}.`);
    if (costs[0] !== costs[1]) return cards[costs[0] > costs[1] ? 0 : 1].player.id;
  }
};

function stageTemporaryVictorDiscard(state: MatchState, winnerId: string, bakugan?: Bakugan) {
  if (!bakugan) return;
  const effect = state.temporaryVictorDiscards[bakugan.id];
  if (!effect) return;
  delete state.temporaryVictorDiscards[bakugan.id];
  const opponent = otherPlayer(state, winnerId);
  const amount = Math.min(effect.amount, opponent.hand.length);
  if (amount <= 0) return;
  const resumePriority = state.priority;
  const resumeDeadline = state.deadline;
  const resumeStepLabel = state.stepLabel;
  state.pendingChoice = {
    id: uid(),
    kind: "forced-discard",
    controllerId: effect.controllerId,
    cardId: `temporary-victor:${bakugan.id}`,
    schema: {
      id: `${state.id}:${state.version}:temporary-victor:${bakugan.id}`,
      sourceId: bakugan.id,
      sourceName: effect.sourceName,
      controllerId: effect.controllerId,
      timing: "resolve",
      simultaneous: false,
      fields: [{
        id: "discardCardIds",
        kind: "hand-cards",
        label: `Choose ${amount} card${amount === 1 ? "" : "s"} to discard`,
        chooserId: opponent.id,
        visibility: "private",
        timing: "resolve",
        minimum: amount,
        maximum: amount,
        required: true,
        options: opponent.hand.map((candidate) => ({
          id: candidate.id,
          label: candidate.displayName || candidate.name,
          ownerId: opponent.id,
        })),
      }],
    },
    answers: {},
    createdVersion: state.version,
    resumePriority,
    resumeDeadline,
    resumeStepLabel,
    irreversibleInformation: true,
  };
  state.priority = opponent.id;
  state.stepLabel = `${effect.sourceName} • Victor discard`;
  state.deadline = Date.now() + 35_000;
}

const declareVictor = (state: MatchState) => {
  const participants = state.players.filter((player) => activeBakugan(state, player.id)?.open);
  if (!participants.length) throw new Error("The Rolling Step must produce an open Bakugan.");
  let winnerId = participants[0].id;
  if (participants.length === 2) {
    const values = participants.map((player) => state.victorByDamage ? totalDamage(state, player.id) : totalPower(state, player.id));
    winnerId = values[0] === values[1] ? tieBreak(state) : participants[values[0] > values[1] ? 0 : 1].id;
    if (!winnerId) { state.phase = "result"; state.resultReason = "Simultaneous empty-deck tie-break"; state.winner = ""; state.completedGames = [...(state.completedGames ?? []), { number: state.gameNumber, outcome: "draw", reason: state.resultReason }]; state.seriesEnd = { outcome: "draw", reason: state.resultReason }; return; }
  }
  state.brawlWinner = winnerId; state.startingPlayer = winnerId; setPhase(state, "victor", "Brawl Phase • Victor Step", winnerId);
  entry(state, "game", `${playerById(state, winnerId).name} was declared Victor by ${state.victorByDamage ? "Damage Rating" : "B-Power"}.`);
  const bakugan = activeBakugan(state, winnerId);
  emitGameEvent(state, { id: `${state.turn}:victor:${winnerId}`, type: "victor", playerId: winnerId, targetBakuganId: bakugan?.id });
  stageTemporaryVictorDiscard(state, winnerId, bakugan);
};

const beginDamage = (state: MatchState) => {
  const winner = playerById(state, state.brawlWinner); const loser = otherPlayer(state, winner.id); const attacking = activeBakugan(state, winner.id)!;
  const openTeam = winner.bakugan.filter((bakugan) => bakugan.open); state.teamAttack = openTeam.length === 3;
  if (state.teamAttack) emitRuleEvent(state, {
    id: `${state.turn}:team-attack-started:${winner.id}`,
    name: "TEAM_ATTACK_STARTED",
    actorId: winner.id,
    controllerId: winner.id,
    targetBakuganId: attacking.id,
    createdAt: Date.now(),
  });
  const loserBakugan = activeBakugan(state, loser.id);
  state.pendingBrawlRetracts = [...new Set([
    ...(loserBakugan ? [loserBakugan.id] : []),
    ...(state.teamAttack ? openTeam.map((bakugan) => bakugan.id) : []),
  ])];
  const damage = prospectiveAttackDamage(state, winner, attacking);
  state.pendingLoser = loser.id; state.pendingDamage = Math.max(0, damage); state.cardsFlippedThisAttack = 0; state.damageOrigin = attacking.id; state.damageFaction = attacking.faction; state.damageFactions = undefined;
  setPhase(state, "damage", `Damage Step • ${damage} incoming`, loser.id); entry(state, "game", `${winner.name} attacks for ${damage}${state.teamAttack ? " as a Team Attack" : ""}.`);
  emitGameEvent(state, { id: `${state.turn}:attack:${attacking.id}`, type: "attack", playerId: winner.id, targetBakuganId: attacking.id });
  if (damage > 0) emitGameEvent(state, { id: `${state.turn}:damage-taken:${loser.id}`, type: "damage-taken", playerId: loser.id });
  else finishDamage(state);
};

export const flipStopsDamage = (state: MatchState, card: GameCard) => {
  const text = card.effect;
  const threshold = text.match(/\bif you have flipped (three|\d+) or more cards this attack\b/i);
  if (threshold && (state.cardsFlippedThisAttack ?? 0) < (threshold[1].toLowerCase() === "three" ? 3 : Number(threshold[1]))) return false;
  const coreTypes = [...text.matchAll(/\[(MS|FF|FT|SD|HE)\]/gi)]
    .map((match) => coreCode[match[1].toUpperCase()])
    .filter((type): type is CoreType => Boolean(type));
  if (/\[Stop\]\s+(?:an?|the)\s+Bakugan\s+(?:is\s+)?holding/i.test(text)) {
    const attacker = state.players.flatMap((player) => combatants(player))
      .find((bakugan) => bakugan.id === state.damageOrigin);
    return Boolean(attacker && coreTypes.some((type) => hasCoreType(state, attacker, type)));
  }
  if (/\bstop the attack\b/i.test(text)) return true;
  if (/\[Stop\]\s+(?:an|any)\s+attack/i.test(text)) return true;
  const attackingBakugan = state.players.flatMap((player) => combatants(player))
    .find((bakugan) => bakugan.id === state.damageOrigin);
  // Fusion is a Bakugan state, not a Faction. Golden Wall stops a non-Fusion
  // attacker even when its Faction is otherwise unrestricted.
  if (/\[Stop\]\s+(?:an?\s+)?non-(?:<Fusion>|\[Fusion\])\s+Bakugan/i.test(text)) {
    return Boolean(attackingBakugan && !attackingBakugan.fused);
  }
  const factions = attackingBakugan
    ? effectiveBakuganFactions(attackingBakugan)
    : state.damageFactions?.length ? state.damageFactions
      : state.damageFaction ? [state.damageFaction] : [];
  // Legacy and hand-built snapshots may omit the attack source. Normal games
  // always carry it; preserve those snapshots rather than rejecting every Flip.
  if (!factions.length) return true;
  const non = text.match(/\[Stop\]\s+non-\s*\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]/i);
  if (non) return !factions.some(faction => faction.toLowerCase() === non[1].toLowerCase());
  const listed = [...text.matchAll(/\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]/gi)]
    .map((match) => match[1] as Faction);
  return /\[Stop\]/i.test(text) && listed.some((faction) => factions.includes(faction));

};

export function revealedFlipCanBePlayed(
  state: MatchState | null | undefined,
  playerId: string | undefined,
  card: GameCard | undefined = state?.revealedFlip,
) {
  if (!state || !playerId || !card) return false;
  if (state.flipPrePayment?.cardId === card.id && !state.flipPrePayment.ready) return false;
  if (state.phase !== "damage" || state.pendingLoser !== playerId || state.revealedFlip?.id !== card.id) return false;
  return !/\[Stop\]/i.test(card.effect) || flipStopsDamage(state, card);
}

function finishDamage(state: MatchState) {
  state.revealedFlip = undefined;
  if (state.teamAttack && state.brawlWinner) emitRuleEvent(state, {
    id: `${state.turn}:team-attack-completed:${state.brawlWinner}`,
    name: "TEAM_ATTACK_COMPLETED",
    actorId: state.brawlWinner,
    controllerId: state.brawlWinner,
    createdAt: Date.now(),
  });
  completeScheduledAttackActions(state);
  if (resumePendingEffectAfterDamage(state)) return;
  setPhase(state, "postDamage", "Damage Step • Post-damage priority", state.startingPlayer);
}

function resolveInstabrawlCleanup(state: MatchState) {
  for (const owner of state.players) {
    const remaining: GameCard[] = [];
    for (const hero of owner.heroes) {
      if (!hero.instabrawl) {
        remaining.push(hero);
        continue;
      }
      if (destroyHeroCard(state, owner, hero, `instabrawl:${hero.id}`)) {
        entry(state, "game", `${hero.displayName || hero.name} was destroyed by InstaBrawl at the end of the turn.`, hero, "effect", owner.id);
      } else {
        // The temporary status is consumed even when a destruction-prevention
        // effect such as Honey Trap keeps the Hero in play.
        delete hero.instabrawl;
        remaining.push(hero);
      }
    }
    owner.heroes = remaining;
  }
}

function beginChargeStep(state: MatchState) {
  emitGameEvent(state, { id: `${state.turn}:end-turn`, type: "end-turn", playerId: state.startingPlayer });
  if (state.batch.length || state.triggerOrders.length) return;
  resolveInstabrawlCleanup(state);
  for (const player of state.players) departTemporaryCombatant(state, player);
  for (const player of state.players) for (const bakugan of player.bakugan) {
    if (state.delayedRetracts.includes(bakugan.id)) retractBakugan(state, bakugan);
  }
  for (const player of state.players) {
    rechargeEnergyCards(state, player.id, undefined, { respectChargeStepLocks: true });
    player.energy = 0;
  }
  setPhase(state, "charge", "End Phase • Charge Step", state.startingPlayer);
  entry(state, "game", state.players.some(player => activeUnchargedEnergyIds(player).length > 0)
    ? "Eligible Energy cards charged; restricted Energy cards remain uncharged."
    : "Both players charged all Energy cards.");
}

function beginResetStep(state: MatchState) {
  const rules = ensureRulesState(state);
  rules.modifiers = rules.modifiers.filter((modifier) => modifier.duration !== "turn");
  rules.replacements = rules.replacements.filter((replacement) => replacement.effect.kind !== "prevention");
  rules.costModifiers = [];
  rules.triggerUsage = {};
  setPhase(state, "reset", "End Phase • Reset Step", state.startingPlayer);
  entry(state, "game", "Turn-duration modifications were reset.");
}

function finishResetStep(state: MatchState) {
  const over = state.players.find((player) => player.hand.length > maximumHandSizeForPlayer(state, player.id));
  if (over) setPhase(state, "handLimit", `End of turn • Discard to ${maximumHandSizeForPlayer(state, over.id)}`, over.id);
  else beginTurn(state);
}

function completeBrawlRetractions(state: MatchState) {
  const pending = [...new Set(state.pendingBrawlRetracts ?? [])];
  state.pendingBrawlRetracts = [];
  if (!pending.length) return;
  const ids = new Set(pending);
  for (const player of state.players) {
    for (const bakugan of player.bakugan) {
      if (ids.has(bakugan.id)) retractBakugan(state, bakugan);
    }
  }
}

const advanceEmptyBatch = (state: MatchState) => {
  if (state.phase === "preRoll") setPhase(state, "target", "Roll Phase • Secret target selection", state.startingPlayer);
  else if (state.phase === "power") declareVictor(state);
  else if (state.phase === "victor") beginDamage(state);
  else if (state.phase === "postDamage") {
    completeBrawlRetractions(state);
    setPhase(state, "endPlay", "End Phase • Play Step", state.startingPlayer);
  } else if (state.phase === "endPlay") beginChargeStep(state);
  else if (state.phase === "reset") finishResetStep(state);
};

export const passPriority = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input);
  if (hasQueuedEffectDraw(state)) throw new Error("Complete every pending Draw action before passing priority.");
  if (state.pendingCoinFlip) throw new Error("Wait for the pending coin flip to finish before passing priority.");
  if (state.pendingChoice) throw new Error("Complete the pending player choice before passing priority.");
  if (state.triggerOrders.some((request) => !request.orderedIds)) throw new Error("Order every simultaneous trigger before passing priority.");
  const startEffectPriority = state.phase === "draw" && state.turn === 1 && state.batch.length > 0;
  const energizeTriggerPriority = state.phase === "energize" && state.batch.length > 0
    && state.players.every((player) => player.energizedThisTurn);
  if ((!startEffectPriority && !energizeTriggerPriority && !["preRoll", "power", "victor", "postDamage", "endPlay", "reset"].includes(state.phase)) || state.priority !== playerId) throw new Error("You do not have priority.");
  state.priorityEpoch += 1;
  state.undoWindow = undefined;
  state.passes.push(playerId); entry(state, "game", `${playerById(state, playerId).name} passed priority.`); const other = otherPlayer(state, playerId);
  if (state.passes.length < 2) { state.priority = other.id; state.deadline = deadlineFor(state.phase); return withVersion(state); }
  state.passes = [];
  if (state.batch.length) {
    const pending = state.batch.at(-1)!;
    const completed = pending.negated || applyEffect(state, pending);
    if (!completed) return withVersion(state);
    state.batch = state.batch.filter((candidate) => candidate.id !== pending.id);
    if (state.phase === "result") return withVersion(state);
    if (!state.pendingReroll && !hasQueuedEffectDraw(state)) {
      state.priority = state.startingPlayer;
      state.deadline = deadlineFor(state.phase);
    }
  } else advanceEmptyBatch(state);
  return withVersion(state);
};

export const discardToHandLimit = (input: MatchState, playerId: string, cardIds: string[]) => {
  const state = cloneMatch(input); const player = playerById(state, playerId);
  const limit = maximumHandSizeForPlayer(state, playerId);
  if (state.phase !== "handLimit" || state.priority !== playerId || cardIds.length !== Math.max(0, player.hand.length - limit)) throw new Error(`Select exactly enough cards to keep ${limit}.`);
  discardFromHand(state, player, cardIds.length, cardIds); const next = state.players.find((candidate) => candidate.hand.length > maximumHandSizeForPlayer(state, candidate.id));
  if (next) {
    state.priority = next.id;
    state.stepLabel = `End of turn • Discard to ${maximumHandSizeForPlayer(state, next.id)}`;
  } else if (state.batch.length || state.triggerOrders.length) setPhase(state, "reset", "End Phase • Reset Step • Resolve discard triggers", state.startingPlayer);
  else beginTurn(state);
  return withVersion(state);
};

export function completeMatch(state: MatchState, winnerId: string, reason: string) {
  if (state.phase === "result") return;
  state.series[winnerId] = (state.series[winnerId] ?? 0) + 1; state.phase = "result"; state.stepLabel = "Game complete";
  state.winner = winnerId; state.resultReason = reason; state.resultAcknowledgedBy = [];
  state.completedGames = [...(state.completedGames ?? []), { number: state.gameNumber, outcome: "winner", winnerId, reason }];
  if (state.series[winnerId] >= (state.format === "bo3" ? 2 : 1)) state.seriesEnd = { outcome: "winner", winnerId, reason }; state.deadline = deadlineFor("result"); entry(state, "system", `${playerById(state, winnerId).name} wins game ${state.gameNumber}: ${reason}.`);
  state.priority = ""; state.passes = []; state.batch = []; state.triggerOrders = [];
  state.pendingChoice = undefined; state.pendingReroll = undefined; state.revealedFlip = undefined;
  state.pendingCoinFlip = undefined; state.startingPlayerCoinFlip = undefined; delete state.openingGameplayReady; state.coinFlipResults = {};
  state.pendingEffectDamageResume = undefined; state.pendingRerollOpenEvent = undefined;
  state.undoWindow = undefined;
}

export const concedeMatch = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input); if (state.phase === "result" || !state.players.some((player) => player.id === playerId)) throw new Error("Concede is not legal now.");
  completeMatch(state, otherPlayer(state, playerId).id, "Opponent conceded"); return withVersion(state);
};

export const nextTurn = (input: MatchState) => {
  const state = cloneMatch(input);
  if (state.phase === "retract" || state.phase === "endPlay") {
    state.batch = [];
    advanceEmptyBatch(state);
    return withVersion(state);
  }
  if (state.phase === "charge") {
    beginResetStep(state);
    return withVersion(state);
  }
  if (state.phase === "reset") {
    if (state.pendingChoice || state.batch.length || state.triggerOrders.length) {
      throw new Error("Resolve every Reset Step trigger before advancing the turn.");
    }
    finishResetStep(state);
    return withVersion(state);
  }
  if (state.phase === "handLimit") {
    if (state.players.some((player) => player.hand.length > maximumHandSizeForPlayer(state, player.id))) throw new Error("Complete every hand-limit discard before advancing the turn.");
    if (state.batch.length || state.triggerOrders.length) setPhase(state, "reset", "End Phase • Reset Step • Resolve discard triggers", state.startingPlayer);
    else beginTurn(state);
    return withVersion(state);
  }
  throw new Error("The turn advances through priority and the End Phase.");
};

/** Clear runtime-only effects when advancing a series. The deck and series
 * score survive, but no game-scoped rules or transient combat state may. */
function resetSeriesGameTransientState(state: MatchState) {
  delete state.openingGameplayReady;
  resetRulesStateForNextGame(state);
  state.coinFlipResults = {};
  state.pendingCoinFlip = undefined;
  state.startingPlayerCoinFlip = undefined;
  state.collectedEventKeys = [];
  state.victorByDamage = false;
  state.pendingEffectPlay = undefined;
  state.pendingChoice = undefined;
  state.revealedFlip = undefined;
  state.passes = [];
  state.triggerOrders = [];
  state.drawPreparedTurn = undefined;
  state.drawReadyAt = undefined;
  state.drawDeadline = undefined;
  state.drawnPlayerIds = undefined;
  state.drawRemainingByPlayer = undefined;
  state.damageFaction = undefined; state.damageFactions = undefined;
  state.resultAcknowledgedBy = [];
  state.undoWindow = undefined;
  state.pendingDamage = 0;
  state.pendingLoser = "";
  state.damageOrigin = "";
  state.teamAttack = false;
  state.pendingBrawlRetracts = [];
  state.delayedRetracts = [];
  state.copyNextAction = {};
  state.brawlWinner = "";
  state.winner = "";
  state.resultReason = "";
}

export const prepareNextSeriesGameLobby = (input: MatchState) => {
  const state = cloneMatch(input);
  const needed = state.format === "bo3" ? 2 : 1;
  const wins = Math.max(0, ...Object.values(state.series));
  if (!["result", "lobby"].includes(state.phase) || wins <= 0 || wins >= needed) {
    throw new Error("There is no next game to prepare.");
  }

  state.gameNumber += 1;
  state.turn = 0;
  state.gameStartEventedGame = 0;
  state.placements = [];
  state.placementTurn = 0;
  state.selected = {};
  state.targets = {};
  state.rolls = {};
  state.batch = [];
  state.passes = [];
  state.triggerOrders = [];
  state.pendingChoice = undefined;
  state.pendingReroll = undefined;
  state.pendingEffectDamageResume = undefined;
  state.pendingRerollOpenEvent = undefined;
  state.pendingEffectPlay = undefined;
  state.revealedFlip = undefined;
  state.rerollOpenedByEffect = {};
  state.rerollTargetByEffect = {};
  state.rerollUsage = {};
  state.rerollSequence = 0;
  state.repeatRollAfterReroll = false;
  state.nextCardCostReduction = {};
  state.nextCardEmpowerReduction = {};
  state.nextCardEmpowerFree = {};
  state.temporaryVictorDiscards = {};
  state.pendingDamage = 0;
  state.pendingLoser = "";
  state.damageOrigin = "";
  state.teamAttack = false;
  state.pendingBrawlRetracts = [];
  state.delayedRetracts = [];
  state.copyNextAction = {};
  state.brawlWinner = "";
  state.winner = "";
  state.resultReason = "";
  state.undoWindow = undefined;
  resetSeriesGameTransientState(state);

  for (const player of state.players) {
    const attachedCards = combatants(player).flatMap((bakugan) => [...bakugan.evoStack, ...(bakugan.bakuGear ?? [])]);
    const all = [...player.deckCards, ...player.hand, ...player.discard, ...player.energyZone, ...player.heroes, ...attachedCards];
    player.deckCards = all.filter((card) => card.type !== "Character");
    shuffle(player.deckCards);
    player.hand = [];
    player.discard = [];
    player.energyZone = [];
    player.heroes = [];
    player.energy = 0;
    player.unchargedEnergyIds = [];
    player.energyRechargeLocks = {};
    delete player.energyChargeStepBlockedTurn;
    player.ready = false;
    player.energizedThisTurn = false;
    player.energizeStepActionsThisTurn = 0;
    player.energizedCardCountThisTurn = 0;
    player.cardsPlayedThisTurn = 0; player.extraCardsDrawnThisTurn = 0; player.turnCardsDrawn = 0; player.stokedCardsThisTurn = 0;
    player.playedCardCostsThisTurn = [];
    player.playedCardTypesThisTurn = [];
    player.playedCardMechanicsThisTurn = [];
    player.factionsPlayedThisTurn = [];
    player.discardedCardIdsThisTurn = [];
    player.bakugan.forEach((bakugan) => {
      bakugan.open = false;
      bakugan.heldCoreCells = [];
      bakugan.evoStack = [];
      bakugan.bakuGear = [];
      bakugan.fused = false;
    });
    drawCards(state, player, 5);
  }

  const lobbyOwner = state.players[0]?.id ?? "";
  state.startingPlayer = lobbyOwner;
  state.initialStartingPlayer = lobbyOwner;
  state.priority = lobbyOwner;
  state.startingPlayerRevealedAt = 0;
  setPhase(state, "lobby", `Game ${state.gameNumber} • Ready check`, lobbyOwner);
  state.informationEpoch += 1;
  entry(state, "system", `Game ${state.gameNumber} is ready for the series lobby. Match settings and series decks remain locked.`);
  return withVersion(state);
};

export const startNextSeriesGame = (input: MatchState) => {
  const state = cloneMatch(input); const needed = state.format === "bo3" ? 2 : 1;
  if (state.phase !== "result" || Math.max(...Object.values(state.series)) >= needed) throw new Error("The match is complete.");
  state.gameNumber += 1; state.turn = 0; state.gameStartEventedGame = 0; state.placements = []; state.placementTurn = 0; state.selected = {}; state.targets = {}; state.rolls = {}; state.batch = [];
  state.pendingReroll = undefined; state.pendingEffectDamageResume = undefined; state.pendingRerollOpenEvent = undefined; state.rerollOpenedByEffect = {}; state.rerollTargetByEffect = {}; state.rerollUsage = {}; state.rerollSequence = 0; state.repeatRollAfterReroll = false; state.nextCardCostReduction = {}; state.nextCardEmpowerReduction = {}; state.nextCardEmpowerFree = {}; state.temporaryVictorDiscards = {};
  state.brawlWinner = ""; state.winner = ""; state.resultReason = "";
  resetSeriesGameTransientState(state);
  const openingResult = state.openingReadinessRequired ? undefined : flipCoin();
  for (const player of state.players) {
    const attachedCards = combatants(player).flatMap((bakugan) => [...bakugan.evoStack, ...(bakugan.bakuGear ?? [])]);
    const all = [...player.deckCards, ...player.hand, ...player.discard, ...player.energyZone, ...player.heroes, ...attachedCards];
    player.deckCards = all.filter((card) => card.type !== "Character");
    shuffle(player.deckCards);
    player.hand = [];
    player.discard = [];
    player.energyZone = [];
    player.heroes = [];
    player.energy = 0;
    player.unchargedEnergyIds = [];
    player.energyRechargeLocks = {};
    delete player.energyChargeStepBlockedTurn;
    player.ready = true;
    player.energizedThisTurn = false;
    player.energizeStepActionsThisTurn = 0;
    player.energizedCardCountThisTurn = 0;
    player.cardsPlayedThisTurn = 0; player.extraCardsDrawnThisTurn = 0; player.turnCardsDrawn = 0; player.stokedCardsThisTurn = 0;
    player.playedCardCostsThisTurn = [];
    player.playedCardTypesThisTurn = [];
    player.playedCardMechanicsThisTurn = [];
    player.factionsPlayedThisTurn = [];
    player.discardedCardIdsThisTurn = [];
    player.bakugan.forEach((bakugan) => {
      bakugan.open = false;
      bakugan.heldCoreCells = [];
      bakugan.evoStack = [];
      bakugan.bakuGear = [];
      bakugan.fused = false;
    });
    drawCards(state, player, 5);
  }
  prepareOpeningCoinFlip(state, openingResult);
  entry(state, "system", `Game ${state.gameNumber} begins with cryptographically shuffled decks and a fresh Hide Matrix.`);
  return withVersion(state);
};

export const redactForPlayer = (input: MatchState, playerId: string) => {
  const state = cloneMatch(input);
  if (state.undoWindow) delete state.undoWindow.snapshot;
  if (state.pendingChoice) {
    delete state.pendingChoice.beforeState;
    for (const chooserId of Object.keys(state.pendingChoice.answers)) if (chooserId !== playerId) delete state.pendingChoice.answers[chooserId];
    state.pendingChoice.schema.fields = state.pendingChoice.schema.fields.map((field) => (
      field.visibility !== "public" && field.chooserId !== playerId
        ? { ...field, options: [] }
        : field
    ));
    const prep=state.flipPrePayment;
    if(prep && !prep.ready && prep.controllerId!==playerId && prep.objectIds.includes(state.pendingChoice.pendingEffectId??"")){
      // The presence/absence of a reaction, and a disabled Scrounge reward,
      // both reveal information about the privately inspected top card.
      state.pendingChoice.schema.fields=[{id:"confirmed",kind:"confirm",label:"Resolve pre-payment effect",chooserId:prep.controllerId,visibility:"private",timing:"resolve",minimum:1,maximum:1,required:true,options:[]}];
      state.pendingChoice.instructionIndex=undefined;
      state.stepLabel="Damage Step • Resolve pre-payment effect";
    }
  }
  if (state.phase === "target" || state.phase === "reroll") for (const id of Object.keys(state.targets)) if (id !== playerId) delete state.targets[id];
  if (state.phase === "reroll" && state.pendingReroll?.playerId !== playerId && state.pendingReroll) delete state.pendingReroll.targetCell;
  const hiddenCard = (id: string): GameCard => ({
    id, catalogId: "hidden", number: 0, name: "Hidden card", displayName: "Hidden card",
    faction: "Aquos", factions: [], type: "Action", cost: 0, rarity: "",
    effect: "", mechanics: [], bPower: null, damage: null, coreTypes: [], evolvesFrom: null,
    art: "/assets/cards/card-missing.svg",
  });
  const hiddenCharacter = (id: string): GameCard => ({
    ...hiddenCard(id),
    name: "Face-down Character",
    displayName: "Face-down Character",
    type: "Character",
  });
  const startTriggerIds = new Set([
    ...state.batch,
    ...state.triggerOrders.flatMap((request) => request.triggers),
  ].filter((effect) => effect.createdByEventId?.startsWith("game-start:")).map((effect) => effect.id));
  const startTriggerCardIds = new Set([
    ...state.batch,
    ...state.triggerOrders.flatMap((request) => request.triggers),
  ].filter((effect) => effect.createdByEventId?.startsWith("game-start:")).map((effect) => effect.card.id));
  const pendingStartTrigger = state.pendingChoice && (
    (state.pendingChoice.pendingEffectId && startTriggerIds.has(state.pendingChoice.pendingEffectId))
    || startTriggerCardIds.has(state.pendingChoice.cardId)
  );
  if (pendingStartTrigger && state.pendingChoice && state.pendingChoice.controllerId !== playerId) {
    state.pendingChoice.cardId = "hidden-start-of-game";
    state.pendingChoice.schema.sourceId = "hidden-start-of-game";
    state.pendingChoice.schema.sourceName = "Hidden start-of-game effect";
  }
  if (pendingStartTrigger && state.pendingChoice?.controllerId !== playerId) {
    state.stepLabel = "Start-of-game effect resolving";
  }
  for (const placement of state.placements) {
    if (!placement.attachedTo && !placement.revealed && placement.playerId !== playerId) {
      const type = placement.core.type;
      const backs: Record<CoreType, string> = {
        Fist: "/assets/bakucores/backs/full/fist.png", "Flaming Fist": "/assets/bakucores/backs/full/flaming-fist.png",
        Shield: "/assets/bakucores/backs/full/shield.png", "Magic Shield": "/assets/bakucores/backs/full/magic-shield.png", Helix: "/assets/bakucores/backs/full/helix.png",
      };
      placement.core = {
        id: `hidden-core-${placement.cell}`,
        catalogId: "hidden",
        number: 0,
        name: "Face-down BakuCore",
        type,
        bonus: 0,
        damageBonus: 0,
        art: backs[type],
      };
    }
  }
  for (const player of state.players) {
    player.deckCards = [];
    if (player.id !== playerId) {
      player.hand = player.hand.map((card, index) => syncRevealIsActive(card) ? card : hiddenCard(`hidden-hand-${index}`));
      // Match the board identity to legal Energy targets already exposed by the choice schema.
      // Keep all card faces and non-targetable opponent Energy identities concealed.
      const targetableEnergyIds = new Set(state.pendingChoice?.schema.fields
        .filter((field) => field.kind === "energy" && field.chooserId === playerId)
        .flatMap((field) => field.options.filter((option) => !option.disabled && option.ownerId === player.id).map((option) => option.id)) ?? []);
      player.energyZone = player.energyZone.map((card, index) => hiddenCard(
        targetableEnergyIds.has(card.id) ? card.id : `hidden-energy-${index}`,
      ));
      if (state.batch.length || state.triggerOrders.length) {
        for (const bakugan of player.bakugan) {
          if (bakugan.open) continue;
          bakugan.character = hiddenCharacter(`hidden-character-${player.id}-${bakugan.id}`);
          bakugan.fusionCharacter = bakugan.fusionCharacter ? hiddenCharacter(`hidden-fusion-character-${player.id}-${bakugan.id}`) : undefined;
          bakugan.evoStack = [];
          bakugan.name = "Face-down Bakugan";
          bakugan.faction = "Aquos";
          bakugan.bPower = 0;
          bakugan.damage = 0;
          bakugan.art = "/assets/cards/card-missing.svg";
        }
      }
    }
  }
  const redactStartTrigger = (effect: PendingEffect) => (
    effect.createdByEventId?.startsWith("game-start:") && effect.controllerId !== playerId
      ? { ...effect, card: hiddenCard(`hidden-start-effect-${effect.id}`), effect: "Start-of-game effect", sourceId: undefined, previewTargets: undefined }
      : effect
  );
  state.batch = state.batch.map(redactStartTrigger).map(effect=>{
    if(effect.controllerId===playerId || !effect.createdByEventId?.includes(":flip-pre-payment:"))return effect;
    return {...effect,choices:{},resolvedChoices:undefined,instructionIndex:undefined,
      ...(isRuleObject(effect)?{cursor:{instructionIndex:0,effectIndex:0},actionResults:{}}:{})};
  });
  state.triggerOrders = state.triggerOrders.map((request) => ({
    ...request,
    triggers: request.triggers.map(redactStartTrigger),
  }));
  return state;
};
