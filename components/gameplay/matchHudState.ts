import {combatants} from "../../lib/combatants";
import {
  alternateWinEffectPending,
  cardChoiceSpec,
  effectPlayCardIsLegal,
  cardRerollTimingLegal,
  geoganPlayTimingLegal,
  playerCanActivateIntrinsicReroll,
  type CardChoices,
  type GameCard,
  type MatchState,
  type PlayerState,
} from "../../lib/game";
import { fusionActivationRequirements } from "../../lib/game";
import { cardEnergyPaymentState } from "../../lib/cardPayment";
import { ruleDefinitionForCard } from "../../lib/rules/catalogue";
import { maximumHandSizeForPlayer } from "../../lib/rules/hand-limit";
import { buildChoiceSchemaFromSpecs, schemaHasLegalCompletion } from "../../lib/rules/choices";
import { cardPaymentModes } from "../../lib/rules/costs";
import { hasPendingDraws } from "../../lib/drawQueue";
import {damageView} from "./damagePresentationState";
import {tieBreakCanFlip} from "./tieBreakPresentationState";
import {independentHandField} from "./decisionSessionState";
import { legalEvoTargets } from "../../lib/evo";
import {
  playerCanDrawTurnCard,
} from "../../lib/turnStart";

export type HandActionMode = "play" | "energize" | "discard" | null;
export type MatchHudActionKey =
  | "exit"
  | "draw-card"
  | "flip-damage"
  | "flip-tie-break"
  | "activate-reroll"
  | "fuse"
  | "discard"
  | "play-card"
  | "energize-card"
  | "skip-energize"
  | "pass-turn"
  | "play-flip"
  | "skip-flip"
  | "select";

export const PRIORITY_WINDOW_PHASES = [
  "preRoll",
  "power",
  "victor",
  "postDamage",
  "endPlay",
] as const;

export type HudPlayerPair = {
  player: PlayerState | null;
  opponent: PlayerState | null;
};

export type MatchHudActions = Record<MatchHudActionKey, boolean>;
export type CompactMatchHudSlots = readonly [MatchHudActionKey | null, MatchHudActionKey | null];

export type HandDiscardRequirement = {
  minimum: number;
  maximum: number;
  optionIds: readonly string[];
  source: "choice" | "hand-limit" | "energize-choice";
};

/** Label shared hand selection according to the actual pending effect. */
export function handChoiceActionLabel(requirement: HandDiscardRequirement | null, selectedCount: number) {
  const verb = requirement?.source === "energize-choice" ? "Energize" : "Discard";
  return requirement ? `${verb} ${selectedCount}/${requirement.maximum}` : verb;
}

/**
 * Describes every discard that is currently owned by the local player's hand.
 * Resolution/payment/forced discards share the typed choice schema; the hand
 * limit is represented explicitly because it predates the generic queue.
 */
export function handDiscardRequirement(
  match: MatchState | null | undefined,
  playerId?: string,
): HandDiscardRequirement | null {
  const { player } = resolveHudPlayers(match, playerId);
  if (!match || !player) return null;
  const field=independentHandField(match,player.id);
  if(field)return {minimum:field.minimum,maximum:field.maximum,optionIds:field.options.filter(o=>!o.disabled).map(o=>o.id),source:field.id==="handCardIds"?"energize-choice":"choice"};
  if(match.pendingChoice||match.triggerOrders?.some(r=>!r.orderedIds))return null;
  const limit = maximumHandSizeForPlayer(match, player.id);
  if (match.phase === "handLimit" && match.priority === player.id && player.hand.length > limit) {
    const amount = player.hand.length - limit;
    return {
      minimum: amount,
      maximum: amount,
      optionIds: player.hand.map((card) => card.id),
      source: "hand-limit",
    };
  }
  return null;
}

export function resolveHudPlayers(
  match: MatchState | null | undefined,
  playerId?: string,
): HudPlayerPair {
  if (!match?.players.length) return { player: null, opponent: null };
  const player = match.players.find((candidate) => candidate.id === playerId)
    ?? match.players[0]
    ?? null;
  const opponent = match.players.find((candidate) => candidate.id !== player?.id)
    ?? null;
  return { player, opponent };
}

export function matchRoundTarget(match: Pick<MatchState, "format"> | null | undefined) {
  return match?.format === "bo3" ? 2 : 1;
}

export function isPriorityWindow(match: Pick<MatchState, "phase"> | null | undefined) {
  return Boolean(match && PRIORITY_WINDOW_PHASES.includes(
    match.phase as (typeof PRIORITY_WINDOW_PHASES)[number],
  ));
}

export function cardIsAffordable(card: GameCard, player: PlayerState) {
  return card.cost === "X" || card.cost <= player.energy;
}

export function playableHandCards(
  match: MatchState | null | undefined,
  playerId?: string,
): readonly GameCard[] {
  const { player } = resolveHudPlayers(match, playerId);
  if (!match || !player || match.pendingChoice || match.triggerOrders?.some(r=>!r.orderedIds) || hasPendingDraws(match) || alternateWinEffectPending(match)) return [];
  if (match.pendingEffectPlay?.controllerId === player.id) {
    return player.hand.filter((card) => effectPlayCardIsLegal(match, player.id, card));
  }
  if (!isPriorityWindow(match) || match.priority !== player.id) return [];
  // Affordability is deliberately not a selection filter. Players may inspect
  // and select any otherwise legal card; the authoritative payment action then
  // spends generated Energy, auto-taps the shortfall, or reports insufficiency.
  return player.hand.filter((card) => (
    card.type !== "Flip" && card.type !== "Flip Hero"
    && card.type !== "Character"
    && cardRerollTimingLegal(match, player.id, card)
    && (card.type !== "Geogan" || geoganPlayTimingLegal(match,player.id))
    && (card.type !== "Evo" || legalEvoTargets(match, player.id, card).length > 0)
  ));
}

export function playableDiscardCards(match:MatchState|null|undefined,playerId?:string):readonly GameCard[]{
  const {player}=resolveHudPlayers(match,playerId);
  if(!match||!player||match.pendingChoice||match.pendingEffectPlay||match.pendingReroll||match.pendingCoinFlip||match.triggerOrders?.some(r=>!r.orderedIds)||hasPendingDraws(match)||alternateWinEffectPending(match)||!isPriorityWindow(match)||match.priority!==player.id)return [];
  return player.discard.filter(card=>ruleDefinitionForCard(card).play.sourceZones.includes("discard")&&card.type!=="Character"&&card.type!=="Flip"&&card.type!=="Flip Hero"&&cardRerollTimingLegal(match,player.id,card)&&(card.type!=="Evo"||legalEvoTargets(match,player.id,card).length>0)&&cardPaymentModes(match,player.id,card).some(mode=>mode.legal));
}

export function canEnergizeCard(
  match: MatchState | null | undefined,
  playerId?: string,
) {
  const { player } = resolveHudPlayers(match, playerId);
  return Boolean(
    match
    && player
    && !hasPendingDraws(match)
    && match.phase === "energize"
    && !player.energizedThisTurn
    && player.hand.length,
  );
}

export function canSkipEnergizing(
  match: MatchState | null | undefined,
  playerId?: string,
) {
  const { player } = resolveHudPlayers(match, playerId);
  return Boolean(
    match
    && player
    && !hasPendingDraws(match)
    && match.phase === "energize"
    && !player.energizedThisTurn,
  );
}

/**
 * Native Hand selection is active before the Action HUD is pressed.
 * During priority the player selects a legal card first and Play Card is the
 * single confirmation click, matching the already-direct Energize flow.
 */
export function resolvedHandActionMode(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  requestedMode: HandActionMode,
): HandActionMode {
  const { player } = resolveHudPlayers(match, playerId);
  if (handDiscardRequirement(match, playerId)) return "discard";
  if(match?.pendingChoice||match?.triggerOrders?.some(r=>!r.orderedIds))return null;
  if (match?.phase === "energize" && player && !player.energizedThisTurn && !hasPendingDraws(match)) {
    return "energize";
  }
  if (match && player && playableHandCards(match, player.id).length > 0) {
    return "play";
  }
  return requestedMode;
}

export function handCardIsActionable(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  card: GameCard,
  mode: HandActionMode,
) {
  const { player } = resolveHudPlayers(match, playerId);
  if (!match || !player || !mode) return false;
  if (mode === "discard") {
    return handDiscardRequirement(match, player.id)?.optionIds.includes(card.id) ?? false;
  }
  if (mode === "energize") return canEnergizeCard(match, player.id);
  return playableHandCards(match, player.id).some((candidate) => candidate.id === card.id);
}

export function cardRequiresSelection(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  cardId: string,
) {
  const { player } = resolveHudPlayers(match, playerId);
  const card = player?.hand.find((candidate) => candidate.id === cardId);
  if (!match || !player || !card) return false;

  // Alternative payment routes are declared through the staged card-play
  // flow rather than the card's printed target choices. Treat them as a
  // required pre-play decision so "may play this for free" and Sacrifice-style
  // payments reach the payment-mode chooser instead of defaulting to normal
  // Energy payment.
  return cardChoiceSpec(match, player.id, card).length > 0
    || cardPaymentModes(match, player.id, card).length > 1;
}

export function cardPlayDispatchAction(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  cardId: string,
): "prepare-play" | "play" {
  return cardRequiresSelection(match, playerId, cardId) ? "prepare-play" : "play";
}

export function visibleMatchHudActions({
  match,
  playerId,
  mode,
  selectedCardId,
  selectedCharacterId,
  selectionPending,
  now = Date.now(),
}: {
  match: MatchState | null | undefined;
  playerId?: string;
  mode: HandActionMode;
  selectedCardId: string;
  selectedCharacterId?: string;
  selectionPending: boolean;
  now?: number;
}): MatchHudActions {
  const { player } = resolveHudPlayers(match, playerId);
  const playCards = playableHandCards(match, player?.id);
  const canPlay = Boolean(playCards.length);
  const resetResolutionWindow = Boolean(match?.phase === "reset" && match.batch.length);
  const startEffectResolutionWindow = Boolean(
    match?.phase === "draw" && match.turn === 1 && match.batch.length > 0,
  );
  const canPass = Boolean(
    match
    && player
    && !hasPendingDraws(match)
    && (isPriorityWindow(match) || resetResolutionWindow || startEffectResolutionWindow)
    && match.priority === player.id,
  );
  const selectedPlayable = playCards.some((card) => card.id === selectedCardId);
  const fusion = Boolean(
    match && player && selectedCharacterId
    && isPriorityWindow(match)
    && match.priority === player.id
    && !match.pendingChoice
    && !match.pendingCoinFlip
    && !match.pendingReroll
    && !match.triggerOrders.some((request) => !request.orderedIds)
    && fusionActivationRequirements(match, player.id, selectedCharacterId).some((requirement) => requirement.legal),
  );
  const damage=damageView(match,player?.id);
  const discard = handDiscardRequirement(match, player?.id);
  const completed = match?.phase === "result";
  const effectPlay = match && player && match.pendingEffectPlay?.controllerId === player.id
    ? match.pendingEffectPlay
    : undefined;
  if (!completed && (match?.pendingChoice || match?.triggerOrders.some(r=>!r.orderedIds))) {
    return {exit:false,"draw-card":false,"flip-damage":false,"flip-tie-break":false,"activate-reroll":false,fuse:false,discard:Boolean(discard),"play-card":false,"energize-card":false,"skip-energize":discard?.source==="energize-choice","pass-turn":false,"play-flip":false,"skip-flip":false,select:false};
  }
  if (!completed && effectPlay) {
    return {
      exit: false,
      "draw-card": false,
      "flip-damage": false,
      "flip-tie-break": false,
      "activate-reroll": false,
      fuse: false,
      discard: false,
      "play-card": canPlay,
      "energize-card": false,
      "skip-energize": false,
      "pass-turn": effectPlay.optional,
      "play-flip": false,
      "skip-flip": false,
      select: false,
    };
  }
  return {
    exit: Boolean(completed),
    "draw-card": !completed && playerCanDrawTurnCard(match, player?.id, now),
    "flip-damage": Boolean(damage?.canFlip),
    "flip-tie-break": !completed && tieBreakCanFlip(match, player?.id),
    "activate-reroll": !completed && playerCanActivateIntrinsicReroll(match, player?.id),
    fuse: !completed && fusion,
    discard: !completed && Boolean(discard),
    "play-card": !completed && canPlay,
    "energize-card": !completed && canEnergizeCard(match, player?.id),
    "skip-energize": !completed && canSkipEnergizing(match, player?.id),
    "pass-turn": !completed && canPass,
    "play-flip": Boolean(damage?.canPlay),
    "skip-flip": Boolean(damage?.decision),
    select: Boolean(
      !completed
      && selectionPending
      && mode === "play"
      && selectedPlayable
      && cardRequiresSelection(match, player?.id, selectedCardId),
    ),
  };
}

/** Secondary left, primary right. Intrinsic rerolls are board abilities. */
export function compactMatchHudSlots(actions: MatchHudActions): CompactMatchHudSlots {
  if (actions.exit) return [null, "exit"];
  if (actions["flip-damage"]) return [null,"flip-damage"];
  if (actions["flip-tie-break"]) return [null, "flip-tie-break"];
  if (actions["play-flip"] || actions["skip-flip"]) return [actions["skip-flip"] ? "skip-flip" : null, actions.discard ? "discard" : actions["play-flip"] ? "play-flip" : null];
  const primary = actions.select ? "select" : actions.fuse ? "fuse" : actions.discard ? "discard" : actions["draw-card"] ? "draw-card" : actions["energize-card"] ? "energize-card" : actions["play-card"] ? "play-card" : null;
  const secondary = actions["pass-turn"] ? "pass-turn" : actions["skip-energize"] ? "skip-energize" : null;
  return [secondary, primary];
}

function cardHasLegalPriorityPlay(
  match: MatchState,
  player: PlayerState,
  card: GameCard,
) {
  if (!playableHandCards(match, player.id).some((candidate) => candidate.id === card.id)) return false;

  const choices = defaultCardChoices(match, player.id, card);
  const definition = ruleDefinitionForCard(card);
  const announce = buildChoiceSchemaFromSpecs(
    match,
    player.id,
    card,
    definition.play.choices,
    "announce",
    choices,
  );
  const pay = buildChoiceSchemaFromSpecs(
    match,
    player.id,
    card,
    definition.play.choices,
    "pay",
    choices,
  );
  const choiceSchema = {
    ...announce,
    fields: [...announce.fields, ...pay.fields],
    simultaneous: announce.simultaneous || pay.simultaneous,
  };
  if (!schemaHasLegalCompletion(choiceSchema)) return false;

  return cardPaymentModes(match, player.id, card, choices).some((mode) => mode.legal);
}

export function playerHasLegalPriorityAction(
  match: MatchState | null | undefined,
  playerId?: string,
) {
  const { player } = resolveHudPlayers(match, playerId);
  if (!match || !player || match.priority !== player.id) return false;
  if (match.pendingEffectPlay?.controllerId === player.id) return true;

  // Automatic passing must never race a decision that the rules engine is
  // already waiting to resolve, including reset/start-of-game resolution
  // windows that can legally expose Pass outside the ordinary priority phases.
  if (
    match.pendingChoice
    || match.pendingCoinFlip
    || match.pendingReroll
    || match.triggerOrders.some((request) => !request.orderedIds)
  ) return true;

  if (!isPriorityWindow(match)) return false;

  if (playerCanActivateIntrinsicReroll(match, player.id)) return true;

  if (player.bakugan.some((bakugan) => (
    fusionActivationRequirements(match, player.id, bakugan.id)
      .some((requirement) => requirement.legal)
  ))) return true;

  return player.hand.some((card) => cardHasLegalPriorityPlay(match, player, card));
}

export function shouldAutomaticallyPass(
  match: MatchState | null | undefined,
  playerId?: string,
) {
  if (match?.phase === "victor" || match?.phase === "postDamage") return false;
  const actions = visibleMatchHudActions({
    match,
    playerId,
    mode: null,
    selectedCardId: "",
    selectionPending: false,
  });
  return actions["pass-turn"] && !playerHasLegalPriorityAction(match, playerId);
}

function activeBakuganId(match: MatchState, player: PlayerState) {
  return match.selected[player.id]
    ?? combatants(player).find((bakugan) => bakugan.open)?.id
    ?? player.bakugan[0]?.id;
}

export function defaultCardChoices(
  match: MatchState,
  playerId: string,
  card: GameCard,
): CardChoices {
  const { player, opponent } = resolveHudPlayers(match, playerId);
  if (!player || !opponent) return {};
  const specs = new Set(cardChoiceSpec(match, player.id, card));
  const lower = card.effect.toLowerCase();
  const enemyTarget = /enemy|opposing|non-\[[a-z]+\]/i.test(lower);
  const targetOwner = enemyTarget ? opponent : player;
  const choices: CardChoices = {};

  if (specs.has("targetBakugan")) {
    choices.targetBakuganId = card.type === "Evo"
      ? legalEvoTargets(match, player.id, card)[0]?.id
      : activeBakuganId(match, targetOwner);
  }
  if (specs.has("targetPlayer")) {
    choices.targetPlayerId = /choose yourself|you may choose yourself/i.test(lower)
      ? player.id
      : opponent.id;
  }
  if (specs.has("targetHero")) {
    choices.targetHeroId = opponent.heroes[0]?.id ?? player.heroes[0]?.id;
  }
  if (specs.has("targetEvo")) {
    choices.targetEvoId = opponent.bakugan.flatMap((bakugan) => bakugan.evoStack)[0]?.id
      ?? player.bakugan.flatMap((bakugan) => bakugan.evoStack)[0]?.id;
  }
  if (specs.has("targetEnergy")) {
    choices.targetEnergyId = opponent.energyZone[0]?.id ?? player.energyZone[0]?.id;
  }
  if (specs.has("core")) {
    const targetBakugan = [...player.bakugan, ...opponent.bakugan]
      .find((bakugan) => bakugan.id === choices.targetBakuganId);
    choices.coreCell = /remove an enemy bakugan's bakucore/i.test(lower)
      ? targetBakugan?.heldCoreCells[0]
      : match.placements.find((placement) => !placement.attachedTo)?.cell;
  }
  if (specs.has("discard")) {
    const amount = /discard two/i.test(lower) ? 2 : 1;
    choices.discardCardIds = player.hand
      .filter((candidate) => candidate.id !== card.id)
      .slice(0, amount)
      .map((candidate) => candidate.id);
  }
  if (specs.has("multiHand")) {
    choices.handCardIds = player.hand
      .filter((candidate) => candidate.id !== card.id)
      .slice(0, 1)
      .map((candidate) => candidate.id);
  }
  if (specs.has("xValue")) {
    const payment = cardEnergyPaymentState(match, player.id, card, choices);
    choices.xValue = Math.min(payment?.totalEnergy ?? player.energy, 1);
  }
  if (specs.has("mode")) choices.mode = /damage/i.test(lower) ? "damage" : "power";

  return choices;
}

// Delay only when the rules engine confirms no legal response exists. Retain a
// short visual handoff instead of a full 1.5-second idle wait each priority.
export const AUTOMATIC_PASS_DELAY_MS = 650;
