import { combatants } from "../combatants";
import { cardTypeMatches } from "../card-types";
import { traceEngine } from "../engine/execution-trace";
import type { Bakugan, GameCard, MatchState, PlayerState } from "../game";
import { ruleDefinitionForCard } from "./catalogue";
import type { ContinuousModifier, RuleAction, RuleCondition, RulesCardId } from "./model";
import { ensureRulesState } from "./state";
import { evaluateBooleanValue, evaluateNumberValue } from "./values";
import type { CardChoices } from "../game";
import { bakuganHasFaction, effectiveBakucoreCells } from "./derived-characteristics";

export type AppliedModifier = {
  id: string;
  stat: "power" | "damage" | "frost" | "shadow" | "double";
  amount: number;
  layer: ContinuousModifier["layer"];
  sourceCategory: NonNullable<ContinuousModifier["sourceCategory"]>;
  sourceId: string;
  source: ContinuousModifier["source"];
  duration: ContinuousModifier["duration"];
  controllerId: string;
};

export type EvaluatedBakuganCharacteristics = {
  power: number;
  damage: number;
  frostStrike: number;
  shadowStrike: boolean;
  doubleStrike: boolean;
  applied: AppliedModifier[];
  prevented: AppliedModifier[];
};

const LAYER_ORDER: Record<ContinuousModifier["layer"], number> = {
  base: 0,
  set: 1,
  core: 2,
  continuous: 3,
  temporary: 4,
  protection: 5,
  final: 6,
};

const DRAGONOID_MAXIMUS_REQUIRED_HEROES = [
  "bb-207",
  "bb-215",
  "bb-202",
] as const satisfies readonly RulesCardId[];

const PRINTED_COUNT_WORDS: Record<string, number> = {
  no: 0,
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function printedCount(value: string) {
  return PRINTED_COUNT_WORDS[value.toLowerCase()] ?? Math.max(0, Number(value) || 0);
}

function opponentOf(state: MatchState, player: PlayerState) {
  return state.players.find((candidate) => candidate.id !== player.id);
}

export function ruleConditionActive(
  state: MatchState,
  player: PlayerState,
  condition: RuleCondition | undefined,
  bakugan?: Bakugan,
  choices: CardChoices = {},
  sourceCard?: GameCard,
) {
  if (!condition || condition.kind === "always") return true;
  const opponent = opponentOf(state, player);
  const conditionValue = (value: import("./values").NumberValue) => evaluateNumberValue(state, value, {
    controllerId: player.id,
    chosenPlayerId: choices.targetPlayerId,
    choices,
    sourceBakuganId: choices.sourceBakuganId ?? bakugan?.id,
    moment: "resolve",
    characteristics: (candidate, owner) => evaluateBakuganCharacteristics(state, candidate, owner),
  });
  switch (condition.kind) {
    case "cards-flipped-this-attack": return state.pendingLoser === player.id && (state.cardsFlippedThisAttack ?? 0) >= condition.minimum;
    case "extra-draw": return (player.extraCardsDrawnThisTurn??0)>=condition.minimum;
    case "stoked-this-turn": return (player.stokedCardsThisTurn??0)>0;
    case "faction-any": return Boolean(bakugan&&condition.factions.some(f=>bakuganHasFaction(bakugan,f)));
    case "deck-top-matches": { const c=player.deckCards[0]; return Boolean(c&&(!condition.faction||c.factions.includes(condition.faction))&&(!condition.excludedType||c.type!==condition.excludedType)&&(condition.minimumCost==null||(c.cost==="X"?0:c.cost)>=condition.minimumCost)); }
    case "inspection-reaction": return Boolean(player.deckCards[0]&&/If a \[Scan\] or Scrounge effect allows you to look at this card/i.test(player.deckCards[0].effect));
    case "previous-card-faction": return false;
    case "first-turn": return state.turn === 1;
    case "played-for-free-this-turn": return sourceCard?.playedForFreeTurn === state.turn;
    case "team-attack": return state.teamAttack;
    case "not-team-attack": return !state.teamAttack;
    case "armor-damage-reduced": {
      if (condition.subject !== "opponent") return false;
      const rules = ensureRulesState(state);
      return state.players.some((candidate) => candidate.id !== player.id
        && (rules.armorDamageReducedThisTurn?.[candidate.id] ?? 0) > 0);
    }
    case "bakugan-stat-threshold": {
      const target = choices.targetBakuganId
        ? state.players.flatMap(candidate => combatants(candidate)).find(candidate => candidate.id === choices.targetBakuganId)
        : bakugan;
      const owner = target && state.players.find(candidate => combatants(candidate).some(member => member.id === target.id));
      return Boolean(target && owner && evaluateBakuganCharacteristics(state, target, owner)[condition.stat] >= condition.minimum);
    }
    case "same-faction-team": {
      const team = (condition.owner === "opponent" ? opponent : player)?.bakugan ?? [];
      return team.length > 0 && (["Aquos", "Pyrus", "Darkus", "Haos", "Ventus", "Aurelus"] as const)
        .some(faction => team.every(candidate => bakuganHasFaction(candidate, faction)));
    }
    case "fury": return player.hand.length === 0;
    case "flow": return player.cardsPlayedThisTurn > 1;
    case "underdog": {
      if (!bakugan || !opponent) return false;
      const opposing = combatants(opponent).find((candidate) => candidate.id === state.selected[opponent.id])
        ?? combatants(opponent).find((candidate) => candidate.open);
      if (!opposing || !bakugan.open || !opposing.open) return false;
      const ownPower = evaluateBakuganCharacteristics(state, bakugan, player).power;
      const opposingPower = evaluateBakuganCharacteristics(state, opposing, opponent).power;
      return ownPower < opposingPower;
    }
    case "turbo": return Boolean(opponent && player.energyZone.length > opponent.energyZone.length);
    case "domination": return Boolean(opponent && player.bakugan.reduce((sum, bakugan) => sum + bakugan.heldCoreCells.length, 0)
      > opponent.bakugan.reduce((sum, bakugan) => sum + bakugan.heldCoreCells.length, 0));
    case "victor": return state.brawlWinner === player.id;
    case "attack-damage": return Boolean(bakugan && prospectiveAttackDamage(state, player, bakugan) >= conditionValue(condition.amount));
    case "fusion": return Boolean(bakugan?.fused);
    case "faction": return condition.subject === "target"
      ? Boolean(bakugan && bakuganHasFaction(bakugan, condition.faction))
      : player.bakugan.some((candidate) => bakuganHasFaction(candidate, condition.faction));
    case "cards-played": return condition.comparison === "at-least"
      ? player.cardsPlayedThisTurn >= conditionValue(condition.amount)
      : player.cardsPlayedThisTurn > conditionValue(condition.amount);
    case "factions-played": return new Set(player.factionsPlayedThisTurn ?? []).size >= conditionValue(condition.amount);
    case "hero-count": return player.heroes.length >= conditionValue(condition.amount);
    case "controls-named-cards": {
      const normalize = (value: string) => value
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      const requiredNames = condition.names.map(normalize);
      const isDragonoidMaximusCondition = requiredNames.length === 3
        && ["dan", "wynton", "lia"].every((name) => requiredNames.includes(name));
      if (isDragonoidMaximusCondition) {
        const controlledHeroIds = new Set(player.heroes.map((hero) => hero.catalogId));
        return DRAGONOID_MAXIMUS_REQUIRED_HEROES.every((catalogId) => controlledHeroIds.has(catalogId));
      }
      const controlled = [
        ...player.heroes,
        ...player.bakugan.flatMap((candidate) => [candidate.character, ...candidate.evoStack]),
      ].map((card) => normalize(card.displayName || card.name));
      return requiredNames.every((required) => (
        controlled.some((name) => name === required || name.startsWith(`${required} `))
      ));
    }
    case "discard-count": return player.discard.length >= conditionValue(condition.amount);
    case "played-card-cost": return Math.max(0, ...(player.playedCardCostsThisTurn ?? [])) >= conditionValue(condition.amount);
    case "card-type-played": {
      const tracked = condition.owner === "controller" ? player : opponent;
      return Boolean(tracked?.playedCardTypesThisTurn?.some(type => cardTypeMatches(type, condition.cardType)));
    }
    case "card-count": return player.heroes.filter((hero) => hero.catalogId === condition.catalogId).length >= conditionValue(condition.amount);
    case "core-count": {
      const held = player.bakugan.reduce((sum, bakugan) => sum + bakugan.heldCoreCells.length, 0);
      if (condition.relationship === "at-least") return held >= conditionValue(condition.amount ?? 0);
      const opposing = opponent?.bakugan.reduce((sum, bakugan) => sum + bakugan.heldCoreCells.length, 0) ?? 0;
      return held > opposing;
    }
    case "held-core-type": {
      const hasRequiredCore = (candidate?: Bakugan, candidateOwner: PlayerState = player) => Boolean(candidate && effectiveBakucoreCells(state, candidate, candidateOwner).some((cell) => {
        const core = state.placements.find((placement) => placement.cell === cell)?.core;
        return Boolean(core && condition.coreTypes.includes(core.type));
      }));
      if (condition.subject === "controller-team") return player.bakugan.some((candidate) => hasRequiredCore(candidate));
      if (condition.subject === "opponent-active") {
        const opposing = opponent?.bakugan.find((candidate) => candidate.id === state.selected[opponent.id])
?? opponent?.bakugan.find((candidate) => candidate.open);
        return hasRequiredCore(opposing, opponent ?? player);
      }
      if (condition.subject === "attacker") {
        const attacker = state.players.flatMap((candidate) => combatants(candidate))
.find((candidate) => candidate.id === state.damageOrigin);
        const attackerOwner = state.players.find((candidate) => combatants(candidate).some((item) => item.id === attacker?.id)) ?? player;
        return hasRequiredCore(attacker, attackerOwner);
      }
      return hasRequiredCore(bakugan);
    }
    case "source-only-open-bakugan": return Boolean(bakugan?.open && player.bakugan.filter((candidate) => candidate.open).length === 1);
    case "open-bakugan-count": {
      const open = player.bakugan.filter((bakugan) => bakugan.open).length;
      if (condition.comparison === "exactly") return open === conditionValue(condition.amount);
      if (condition.comparison === "at-least") return open >= conditionValue(condition.amount);
      if (condition.comparison === "at-most") return open <= conditionValue(condition.amount);
      if (condition.comparison === "more-than") return open > conditionValue(condition.amount);
      return open < conditionValue(condition.amount);
    }
    case "selection-made": return true;
    // Requires a prior instruction's answer from the resolving Batch object.
    case "previous-optional-accepted": return false;
    case "mode-selected": return false;
    case "empower-selected": return false;
    case "reroll-opened": return false;
    // Coin results are resolution-local and are evaluated by the game kernel.
    case "coin-result": return false;
    case "expression": return evaluateBooleanValue(state, condition.expression, {
      controllerId: player.id,
      chosenPlayerId: choices.targetPlayerId,
      choices,
      sourceBakuganId: choices.sourceBakuganId ?? bakugan?.id,
      moment: "resolve",
      characteristics: (candidate, owner) => evaluateBakuganCharacteristics(state, candidate, owner),
    });
    case "printed": return false;
  }
}

function targetMatches(state: MatchState, modifier: ContinuousModifier, bakugan: Bakugan, player: PlayerState) {
  if (modifier.targetBakuganId) return modifier.targetBakuganId === bakugan.id;
  if (modifier.targetFaction && !bakuganHasFaction(bakugan, modifier.targetFaction)) return false;
  if (modifier.targetFactions?.length && !modifier.targetFactions.some((faction) => bakuganHasFaction(bakugan, faction))) return false;
  if (modifier.excludedTargetFaction && bakuganHasFaction(bakugan, modifier.excludedTargetFaction)) return false;
  if (modifier.target === "all-bakugan") return true;
  if (modifier.controllerId === player.id) return ["active-friendly", "chosen-bakugan", "all-friendly", "self"].includes(modifier.target);
  return ["active-enemy", "all-enemy"].includes(modifier.target);
}

function printedTarget(sourceText: string, action: Extract<RuleAction, { kind: "modify-stat" | "modify-attack-damage" | "grant-keyword" }>) {
  if (action.kind === "modify-attack-damage") return "all-friendly" as const;
  if (action.kind === "modify-stat" && action.scope) {
    return action.scope === "target" ? "chosen-bakugan" as const : action.scope;
  }
  if (/non-\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+Bakugan/i.test(sourceText)) return "all-bakugan" as const;
  if (/opposing Bakugan/i.test(sourceText)) return "all-enemy" as const;
  if (/your (?:\[[^\]]+\]\s+)?Bakugan|to your attacks|your attacks have/i.test(sourceText)) return "all-friendly" as const;
  return "chosen-bakugan" as const;
}

function printedTargetFactions(sourceText: string): Bakugan["faction"][] {
  const group = sourceText.match(
    /your\s+((?:\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\](?:\s*(?:&|and|or|,)\s*)?)+)\s+Bakugan/i,
  )?.[1];
  if (!group) return [];
  return [...group.matchAll(/\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]/gi)]
    .map((match) => `${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()}` as Bakugan["faction"])
    .filter((faction, index, values) => values.indexOf(faction) === index);
}

function printedActionModifier(
  action: RuleAction,
  sourceId: string,
  catalogId: RulesCardId,
  state: MatchState,
  player: PlayerState,
  bakugan: Bakugan,
  actionId: string,
  condition: RuleCondition,
  sourceText: string,
  intrinsicCharacteristic: boolean,
): ContinuousModifier | undefined {
  if (action.kind !== "modify-stat" && action.kind !== "modify-attack-damage" && action.kind !== "grant-keyword") return undefined;
  // Vestroyer's unconditional keywords stay active while its Gear is attached.
  const vestroyerStatic = catalogId === "di-5" && (
    (action.kind === "modify-stat" && action.stat === "frost")
    || (action.kind === "grant-keyword" && action.keyword === "ShadowStrike")
  );
  if (!intrinsicCharacteristic && action.duration !== "while-source-active" && !vestroyerStatic) return undefined;
  const target = printedTarget(sourceText, action);
  const targetFactions = printedTargetFactions(sourceText);
  const faction = targetFactions.length === 1 ? targetFactions[0] : undefined;
  const excludedFaction = sourceText.match(/non-\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+Bakugan/i)?.[1] as Bakugan["faction"] | undefined;
  const copies = sourceText.match(/if you have (no|a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) of this in play/i);
  const activeCondition: RuleCondition = copies
    ? { kind: "card-count", catalogId, comparison: "at-least", amount: printedCount(copies[1]) }
    : condition;
  const base = {
    id: `${sourceId}:printed:${actionId}`,
    source: { kind: "card" as const, instanceId: sourceId, catalogId },
    controllerId: player.id,
    target,
    targetBakuganId: target === "chosen-bakugan" ? bakugan.id : undefined,
    targetFaction: faction,
    targetFactions: targetFactions.length > 1 ? targetFactions : undefined,
    excludedTargetFaction: excludedFaction,
    amount: action.kind === "grant-keyword" ? action.value ?? 1 : action.amount,
    choices: { targetBakuganId: bakugan.id },
    layer: "continuous" as const,
    duration: "while-source-active" as const,
    condition: activeCondition,
    createdTurn: state.turn,
    sourceCategory: "continuous" as const,
  };
  if (action.kind === "modify-attack-damage") return { ...base, attackDamage: true };
  if (action.kind === "modify-stat") {
    if (action.stat === "frost") return { ...base, keyword: "FrostStrike" };
    return { ...base, stat: action.stat };
  }
  if (["DoubleStrike", "ShadowStrike", "FrostStrike"].includes(action.keyword)) {
    return { ...base, keyword: action.keyword as "DoubleStrike" | "ShadowStrike" | "FrostStrike" };
  }
  return undefined;
}

function activePrintedModifiers(state: MatchState, player: PlayerState, bakugan: Bakugan): ContinuousModifier[] {
  const top = bakugan.evoStack.at(-1) ?? (bakugan.fused ? bakugan.fusionCharacter : undefined) ?? bakugan.character;
  const sources = [top, ...(bakugan.bakuGear ?? []), ...player.heroes];
  return sources.flatMap((source) => {
    const definition = ruleDefinitionForCard(source);
    return definition.abilities.flatMap((ability) => {
      if (ability.kind === "triggered") return [];
      return ability.instructions.flatMap((instruction) => instruction.effects
        .map((action, index) => printedActionModifier(
          action,
          source.id,
          definition.cardId,
          state,
          player,
          bakugan,
          `${instruction.id}:${index}`,
          instruction.condition,
          instruction.sourceText,
          source === top && ["Character", "Evo", "Geogan"].includes(source.type),
        ))
        .filter((modifier): modifier is ContinuousModifier => Boolean(modifier)));
    });
  });
}

function sourceId(modifier: ContinuousModifier) {
  if ("instanceId" in modifier.source) return modifier.source.instanceId;
  return modifier.source.id;
}

export function evaluateBakuganCharacteristics(
  state: MatchState,
  bakugan: Bakugan,
  owner: PlayerState,
): EvaluatedBakuganCharacteristics {
  const top = bakugan.evoStack.at(-1) ?? (bakugan.fused ? bakugan.fusionCharacter : undefined) ?? bakugan.character;
  const basePower = top.bPower ?? bakugan.bPower;
  const baseDamage = top.damage ?? bakugan.damage;
  let power = basePower;
  let damage = baseDamage;
  let frostStrike = 0;
  let shadowStrike = false;
  let doubleStrike = false;
  const applied: AppliedModifier[] = [];
  const prevented: AppliedModifier[] = [];

  const coreModifiers: ContinuousModifier[] = effectiveBakucoreCells(state, bakugan, owner).flatMap((cell) => {
    const core = state.placements.find((placement) => placement.cell === cell)?.core;
    if (!core) return [];
    const factionActive = !core.conditionalFactions?.length || core.conditionalFactions.some((faction) => bakuganHasFaction(bakugan, faction));
    const source = { kind: "bakucore" as const, id: core.id, coreType: core.type };
    const result: ContinuousModifier[] = [
      { id: `${core.id}:power`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "power", amount: core.bonus + (factionActive ? core.conditionalBonus ?? 0 : 0), layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" },
      { id: `${core.id}:damage`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "damage", amount: core.damageBonus + (factionActive ? core.conditionalDamage ?? 0 : 0), layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" },
    ];
    if (bakugan.fused && core.fusionBonus) result.push({ id: `${core.id}:fusion-power`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "power", amount: core.fusionBonus, layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" });
    if (bakugan.fused && core.fusionDamageBonus) result.push({ id: `${core.id}:fusion-damage`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "damage", amount: core.fusionDamageBonus, layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" });
    if (core.frostStrike) result.push({ id: `${core.id}:frost`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, keyword: "FrostStrike", amount: core.frostStrike, layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" });
    if (bakugan.fused && core.fusionFrostStrike) result.push({ id: `${core.id}:fusion-frost`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, keyword: "FrostStrike", amount: core.fusionFrostStrike, layer: "core", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" });
    if (core.shadowStrike) result.push({ id: `${core.id}:shadow`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, keyword: "ShadowStrike", amount: 1, layer: "protection", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "bakucore" });
    return result;
  });
  const gearModifiers: ContinuousModifier[] = (bakugan.bakuGear ?? []).flatMap((gear) => {
    const source = { kind: "card" as const, instanceId: gear.id, catalogId: gear.catalogId as RulesCardId };
    const result: ContinuousModifier[] = [];
    if (gear.bPower) result.push({ id: `${gear.id}:gear-power`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "power", amount: gear.bPower, layer: "continuous", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "card" });
    if (gear.damage) result.push({ id: `${gear.id}:gear-damage`, source, controllerId: owner.id, target: "chosen-bakugan", targetBakuganId: bakugan.id, stat: "damage", amount: gear.damage, layer: "continuous", duration: "while-source-active", createdTurn: state.turn, sourceCategory: "card" });
    return result;
  });

  const storedModifiers = ensureRulesState(state).modifiers.filter((modifier) => {
    if(modifier.duration==="while-source-active"&&modifier.source.kind==="card")return false;
    return true;
  });
  const liveModifierAmount = (modifier: ContinuousModifier) => evaluateNumberValue(state, modifier.amount, {
    controllerId: modifier.controllerId,
    chosenPlayerId: owner.id,
    choices: { ...(modifier.choices ?? {}), targetBakuganId: bakugan.id },
    sourceBakuganId: modifier.source.kind === "bakugan" ? modifier.source.id : modifier.choices?.sourceBakuganId,
    sourceCardId: "instanceId" in modifier.source ? modifier.source.instanceId : undefined,
    moment: "continuous",
    capturedValues: modifier.valueSnapshots,
  });
  const modifiers = [...coreModifiers, ...gearModifiers, ...activePrintedModifiers(state, owner, bakugan), ...storedModifiers]
    .filter((modifier) => !modifier.attackDamage && targetMatches(state, modifier, bakugan, owner) && ruleConditionActive(state, owner, modifier.condition, bakugan))
    .map((modifier) => {let amount=liveModifierAmount(modifier);if(amount<0&&modifier.duration==="while-source-active"&&modifier.stat&&(modifier.stat==="power"||modifier.stat==="damage"))for(const p of state.players.filter(p=>p.id!==owner.id))for(const hero of p.heroes)if(/when an effect would reduce an enemy's \[B\] or \[Damage\], it is reduced by double that amount/i.test(hero.effect.replace(/\s+/g," ")))amount*=2;return {...modifier,amount};})
    .sort((left, right) => LAYER_ORDER[left.layer] - LAYER_ORDER[right.layer] || left.id.localeCompare(right.id));

  // Protection is established before reductions are applied, even when the
  // protection modifier appears in a later rules layer.
  shadowStrike ||= modifiers.some((modifier) => modifier.keyword === "ShadowStrike" && modifier.amount > 0);
  doubleStrike ||= modifiers.some((modifier) => modifier.keyword === "DoubleStrike" && modifier.amount > 0);

  for (const modifier of modifiers) {
    const category = modifier.sourceCategory ?? "continuous";
    const record: AppliedModifier = {
      id: modifier.id,
      stat: modifier.keyword === "FrostStrike" ? "frost" : modifier.keyword === "ShadowStrike" ? "shadow" : modifier.keyword === "DoubleStrike" ? "double" : modifier.stat ?? "power",
      amount: modifier.amount,
      layer: modifier.layer,
      sourceCategory: category,
      sourceId: sourceId(modifier),
      source: modifier.source,
      duration: modifier.duration,
      controllerId: modifier.controllerId,
    };
    if (shadowStrike && modifier.amount < 0 && (modifier.stat === "power" || modifier.stat === "damage")
      && ["card", "bakucore", "temporary", "continuous"].includes(category)) {
      prevented.push(record);
      continue;
    }
    if (modifier.keyword === "FrostStrike") frostStrike += modifier.amount;
    else if (modifier.keyword === "ShadowStrike") shadowStrike ||= modifier.amount > 0;
    else if (modifier.keyword === "DoubleStrike") doubleStrike ||= modifier.amount > 0;
    else if (modifier.stat === "power") power += modifier.amount;
    else if (modifier.stat === "damage") damage += modifier.amount;
    applied.push(record);
  }

  const result = {
    power: Math.max(0, power),
    damage: Math.max(0, damage),
    frostStrike: Math.max(0, frostStrike),
    shadowStrike,
    doubleStrike,
    applied,
    prevented,
  };
  traceEngine(() => ({
    kind: "modifier", label: bakugan.name,
    detail: { bakuganId: bakugan.id, controllerId: owner.id, basePower, baseDamage, ...result },
  }));
  return result;
}

/** Attack-level bonuses, evaluated once for the attacking Bakugan, not its teammates. */
export function activeAttackDamageModifiers(state: MatchState, player: PlayerState, attacking: Bakugan) {
  const stored = ensureRulesState(state).modifiers.filter((modifier) => (
    modifier.duration !== "while-source-active" || modifier.source.kind !== "card"
  ));
  return [...activePrintedModifiers(state, player, attacking), ...stored]
    .filter((modifier) => modifier.attackDamage
      && targetMatches(state, modifier, attacking, player)
      && ruleConditionActive(state, player, modifier.condition, attacking))
    .map((modifier) => ({
      ...modifier,
      amount: evaluateNumberValue(state, modifier.amount, {
        controllerId: modifier.controllerId,
        chosenPlayerId: player.id,
        choices: { ...(modifier.choices ?? {}), targetBakuganId: attacking.id },
        sourceBakuganId: modifier.source.kind === "bakugan" ? modifier.source.id : modifier.choices?.sourceBakuganId,
        sourceCardId: "instanceId" in modifier.source ? modifier.source.instanceId : undefined,
        moment: "continuous",
        capturedValues: modifier.valueSnapshots,
      }),
    }));
}

/** Continuous incoming damage limits are derived from live defending Heroes. */
export function incomingBakuganAttackDamageCap(state: MatchState, defenderId: string): number {
  const defender = state.players.find(player => player.id === defenderId);
  let cap = Infinity;
  for (const hero of defender?.heroes ?? []) {
    for (const ability of ruleDefinitionForCard(hero).abilities) {
      if (ability.kind === "triggered") continue;
      for (const instruction of ability.instructions) {
        for (const action of instruction.effects) {
          if (action.kind === "incoming-attack-damage-cap" && action.attackSource === "bakugan") {
            cap = Math.min(cap, action.maximum);
          }
        }
      }
    }
  }
  return cap;
}

/** Effective damage the active Bakugan is about to attack for, including Team Attack and DoubleStrike. */
export function prospectiveAttackDamage(state: MatchState, player: PlayerState, attacking: Bakugan, options: { ignoreIncomingCap?: boolean } = {}) {
  const stats = evaluateBakuganCharacteristics(state, attacking, player);
  const openTeam = player.bakugan.filter((bakugan) => bakugan.open);
  let damage = openTeam.length === 3
    ? openTeam.reduce((sum, bakugan) => sum + evaluateBakuganCharacteristics(state, bakugan, player).damage, 0)
    : stats.damage;
  if (stats.doubleStrike) damage *= 2;
  // DoubleStrike doubles damage based on Damage Rating; attack bonuses are separate.
  damage += activeAttackDamageModifiers(state, player, attacking).reduce((sum, modifier) => sum + modifier.amount, 0);
  const defender = state.players.find(candidate => candidate.id !== player.id);
  return Math.max(0, Math.min(damage, defender && !options.ignoreIncomingCap ? incomingBakuganAttackDamageCap(state, defender.id) : Infinity));
}

export function activeFrostStrike(state: MatchState, sourceId: string) {
  for (const player of state.players) {
    const bakugan = combatants(player).find((candidate) => candidate.id === sourceId);
    if (bakugan) return evaluateBakuganCharacteristics(state, bakugan, player).frostStrike;
  }
  return 0;
}
