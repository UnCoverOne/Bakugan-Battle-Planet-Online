import { isolatedDefinitionForCard } from "./isolated-definitions";
import { CONTROLLED_CATALOGUE, textFingerprint } from "../content/catalogue";
import { CARD_CATALOGUE_VERSION, RULES_PROFILE_VERSION } from "../content/versions";
import { BASE_CARD_BY_ID } from "../data";
import type { GameCard } from "../game";
import type {
  AbilityDefinition,
  CardPlayDefinition,
  ChoiceSpec,
  RuleAction,
  RuleDefinition,
  RuleProgram,
} from "./model";
import { provenanceForDefinition, validateDefinitionProvenance } from "./provenance";
import { ruleCardId } from "./catalogue-primitives";
import { abilityDefinitionsForCard, playDefinitionForCard } from "./catalogue-structure";
import {
  enhanceDeckInspectionAbilities,
  enhanceDeckInspectionPlayDefinition,
} from "./deck-inspection";

const FACTIONS: readonly GameCard["faction"][] = [
  "Aquos",
  "Aurelus",
  "Darkus",
  "Haos",
  "Pyrus",
  "Ventus",
];
const SINGULAR_NON_FACTION_BAKUGAN = /\b(?:a|an|one)\s+non-\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+Bakugan\b/i;

const RULES_TEXT_NORMALIZATIONS: Partial<Record<string, string>> = {
  // SV-247a omits "hand" in the physical printing; Sync reveals from hand.
  "sv-247a": "[Victor], Sync: You may reveal a card in your hand that costs 2 [Energy] to <Fusion>",
  // The Battle Brawlers source row flattened Titan Nillious's visually
  // separated Core-condition and open-trigger lines into one sentence. Keep
  // the locked catalogue text intact, but compile the reviewed timing and
  // condition boundaries that are printed on the card.
  "bb-257": "[MS]: +200 [B]. When this opens, you may attach an additional BakuCore from the Field to Haos Titan Nillious. [FF]: +4 [Damage Rating].",
  // The Shields of Vestroia source row lost the punctuation after Victor.
  // Preserve the locked catalogue text, but compile the reviewed printed ability.
  "sv-100": 'You may play this for free on the first turn of the game. +1 [Damage] to your Bakugan attacks. Your Bakugan have, "Victor: If this attacks for 10 [Damage] or more, you may [Draw] 1."',
};

function cardForRules(card: GameCard): GameCard {
  const effect = RULES_TEXT_NORMALIZATIONS[ruleCardId(card)];
  return effect ? { ...card, effect } : card;
}

function nonFactionChoiceTiming(text: string): ChoiceSpec["timing"] {
  return /when you play this|when this opens|\bmay\b|\bSacrifice\b|\bBattle Mastery\b|\bVictor\s*[-:]|\bUnderdog\s*:|at (?:the )?end of (?:your |the )?turn/i.test(text)
    ? "resolve"
    : "announce";
}

function nonFactionTargetChoice(
  excludedFaction: GameCard["faction"],
  timing: ChoiceSpec["timing"],
): ChoiceSpec {
  return {
    id: "targetBakuganId",
    timing,
    selector: "chosen-bakugan",
    label: `Choose a non-${excludedFaction} Bakugan`,
    minimum: 1,
    maximum: 1,
    optional: false,
    chooser: "controller",
    visibility: "public",
    factions: FACTIONS.filter((faction) => faction !== excludedFaction),
    targetOwner: "any",
  };
}

function withChoice(choices: readonly ChoiceSpec[], selected: ChoiceSpec) {
  return choices.some((choice) => choice.id === selected.id && choice.timing === selected.timing)
    ? [...choices]
    : [...choices, selected];
}

function retargetSingularNonFactionActions(actions: readonly RuleAction[]): RuleAction[] {
  return actions.map((action) => {
    if (action.kind === "modify-stat" && action.scope === "all-bakugan") {
      return { ...action, scope: "target" };
    }
    if (action.kind === "conditional") {
      return {
        ...action,
        whenTrue: retargetSingularNonFactionActions(action.whenTrue),
        whenFalse: action.whenFalse
          ? retargetSingularNonFactionActions(action.whenFalse)
          : undefined,
      };
    }
    if (action.kind === "replacement") {
      return {
        ...action,
        replaceWith: retargetSingularNonFactionActions(action.replaceWith),
      };
    }
    if (action.kind === "sequence") {
      return {
        ...action,
        effects: retargetSingularNonFactionActions(action.effects),
      };
    }
    return action;
  });
}

function normalizeSingularNonFactionTargets(
  card: GameCard,
  play: CardPlayDefinition,
  abilities: AbilityDefinition[],
) {
  const cardMatch = card.effect.match(SINGULAR_NON_FACTION_BAKUGAN);
  let normalizedPlay = play;
  if (cardMatch) {
    const excludedFaction = cardMatch[1] as GameCard["faction"];
    const timing = nonFactionChoiceTiming(card.effect);
    if (timing === "announce") {
      normalizedPlay = {
        ...play,
        choices: withChoice(play.choices, nonFactionTargetChoice(excludedFaction, timing)),
      };
    }
  }

  const normalizedAbilities = abilities.map((ability) => ({
    ...ability,
    instructions: ability.instructions.map((instruction) => {
      const match = instruction.sourceText.match(SINGULAR_NON_FACTION_BAKUGAN);
      if (!match) return instruction;
      const excludedFaction = match[1] as GameCard["faction"];
      const timing = nonFactionChoiceTiming(instruction.sourceText);
      const actions = retargetSingularNonFactionActions(instruction.actions);
      return {
        ...instruction,
        effects: actions,
        actions,
        choices: withChoice(
          instruction.choices,
          nonFactionTargetChoice(excludedFaction, timing),
        ),
      };
    }),
  }));

  return { play: normalizedPlay, abilities: normalizedAbilities };
}

function revealedOpponentHandViewer(): ChoiceSpec {
  return {
    id: "orderedCardIds",
    timing: "resolve",
    selector: "hand-card",
    label: "Revealed opponent hand",
    minimum: 0,
    maximum: 0,
    optional: true,
    chooser: "controller",
    visibility: "private",
    owner: "opponent",
    targetOwner: "opponent",
    viewerOnly: true,
  };
}

/** Reconnect hand-reveal prose to its linked typed selection and operation. */
function normalizeRevealedHandWorkflows(abilities: AbilityDefinition[]) {
  return abilities.map((ability) => {
    const instructions = [...ability.instructions];
    for (let index = 0; index < instructions.length; index += 1) {
      const current = instructions[index];
      if (!/^Choose a color:\s*\[Aquos\].*\[Ventus\]/i.test(current.sourceText)) continue;
      const factionChoice: ChoiceSpec = {
        id: "mode",
        timing: "resolve",
        selector: "mode",
        label: "Choose a faction",
        minimum: 1,
        maximum: 1,
        optional: false,
        chooser: "controller",
        visibility: "public",
        options: ["Aquos", "Darkus", "Haos", "Pyrus", "Ventus"].map((faction) => ({ id: faction, label: faction })),
      };
      const noOp: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
      instructions[index] = { ...current, effects: [noOp], actions: [noOp], choices: [...current.choices, factionChoice] };
    }
    for (let index = 0; index < instructions.length; index += 1) {
      const current = instructions[index];
      if (!/opponent reveals (?:their|his or her) hand/i.test(current.sourceText)) continue;
      const next = instructions[index + 1];
      if (/discards? all cards of the chosen faction/i.test(current.sourceText)) {
        const effects = current.effects.filter((effect) => effect.kind !== "sequence");
        instructions[index] = {
          ...current,
          effects,
          actions: effects,
          choices: [revealedOpponentHandViewer(), ...current.choices],
        };
        continue;
      }
      const mindControl = next && /play an Action card from it for free/i.test(next.sourceText);
      const darkusBlitz = /choose an Action card/i.test(current.sourceText)
        && Boolean(next && /(?:they|your opponent) must discard it/i.test(next.sourceText));
      if (!mindControl && !darkusBlitz) continue;

      if (mindControl) {
        const selection = next.choices.find((choice) => choice.id === "handCardIds");
        if (selection) {
          selection.minimum = 0;
          selection.maximum = 1;
          selection.optional = true;
        }
        const effects = next.effects.filter((effect) => effect.kind !== "trigger");
        instructions.splice(index, 2, {
          ...current,
          sourceText: `${current.sourceText} ${next.sourceText}`,
          effects,
          actions: effects,
          choices: [revealedOpponentHandViewer(), ...next.choices.filter((choice) => choice.id !== "confirmed")],
        });
      } else {
        const selection: ChoiceSpec = {
          id: "handCardIds",
          timing: "resolve",
          selector: "hand-card",
          label: "Choose an Action card to discard",
          minimum: 1,
          maximum: 1,
          optional: false,
          chooser: "controller",
          visibility: "private",
          cardType: "Action",
          owner: "opponent",
          targetOwner: "opponent",
        };
        const effects: RuleAction[] = [{ kind: "discard", amount: 1, minimum: 1, maximum: 1, playerScope: "opponent" }];
        instructions.splice(index, 2, {
          ...current,
          sourceText: `${current.sourceText} ${next!.sourceText}`,
          effects,
          actions: effects,
          choices: [revealedOpponentHandViewer(), selection],
        });
      }
    }
    return { ...ability, instructions };
  });
}

/**
 * High-confidence coverage guard for actions whose printed consequences
 * must never compile into an empty nested sequence. Intentional empty entry
 * instructions and passive characteristics remain legal.
 */
function ruleActionMatches(action: RuleAction, predicate: (action: RuleAction) => boolean): boolean {
  if (predicate(action)) return true;
  if (action.kind === "sequence" || action.kind === "schedule") {
    return action.effects.some((nested) => ruleActionMatches(nested, predicate));
  }
  if (action.kind === "conditional") {
    return action.whenTrue.some((nested) => ruleActionMatches(nested, predicate))
      || Boolean(action.whenFalse?.some((nested) => ruleActionMatches(nested, predicate)));
  }
  if (action.kind === "replacement") return action.replaceWith.some((nested) => ruleActionMatches(nested, predicate));
  return false;
}

function assertActionableRuleCoverage(card: GameCard, abilities: AbilityDefinition[]) {
  const instructions = abilities.flatMap((ability) => ability.instructions);
  for (const instruction of instructions) {
    const source = instruction.sourceText.replace(/\s+/g, " ");
    const expectedAttack = /\bmakes?\s+an?\s+(?:\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s*)+attack\s+(?:for\s+\d+\s+\[Damage|equal to the\s+\[Damage(?: Rating)?\]\s+of one of your Bakugan)/i.test(source);
    // Only validate standalone mandatory destruction. Conditional, replacement,
    // and granted effects may legitimately compile through different primitives.
    const expectedEnergyDestruction = /^(?:(?:your opponent|they|you)\s+must\s+)?destroy\s+(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:enemy\s+)?energy\s+cards?\b/i.test(source);
    const has = (predicate: (action: RuleAction) => boolean) => instruction.actions.some((action) => ruleActionMatches(action, predicate));
    if (expectedAttack && !has((action) => action.kind === "attack")) {
      throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", card.name + ": attack text has no executable typed attack.");
    }
    if (expectedEnergyDestruction && !has((action) => (
      action.kind === "move" && action.verb === "destroy" && action.object === "energy"
    ))) {
      throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", card.name + ": mandatory Energy destruction was not compiled.");
    }
    if (has((action) => action.kind === "unsupported")) {
      throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", card.name + ": unsupported nested rule action.");
    }
  }
  if (/\byour opponent may have this make\b[\s\S]*\bif not,\s*they must\b/i.test(card.effect)) {
    const hasDecision = instructions.some((instruction) => (
      instruction.choices.some((choice) => choice.id === "mode" && choice.chooser === "opponent"
        && choice.options?.some((option) => option.id === "accept-attack")
        && choice.options?.some((option) => option.id === "destroy-energy"))
    ));
    const hasBothBranches = ["accept-attack", "destroy-energy"].every((mode) => (
      instructions.some((instruction) => instruction.condition.kind === "mode-selected" && instruction.condition.mode === mode)
    ));
    if (!hasDecision || !hasBothBranches) {
      throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", card.name + ": opponent alternatives are not mutually exclusive and mandatory.");
    }
  }
}

function definitionForCard(card: GameCard, useReviewedNormalizations = true): RuleDefinition {
  const rulesCard = useReviewedNormalizations ? cardForRules(card) : card;
  const rawAbilities = normalizeRevealedHandWorkflows(enhanceDeckInspectionAbilities(rulesCard, abilityDefinitionsForCard(rulesCard)));
  const rawPlay = enhanceDeckInspectionPlayDefinition(rulesCard, playDefinitionForCard(rulesCard));
  const normalized = normalizeSingularNonFactionTargets(rulesCard, rawPlay, rawAbilities);
  // Titan Haos Nillious's extra attachment is an opening trigger, but the
  // printed [MS] requirement gates that trigger as well as its +200 B bonus.
  // The reviewed punctuation normalization preserves timing; restore the
  // Magic Shield condition on the trigger itself.
  if (useReviewedNormalizations && ruleCardId(card) === "bb-257") {
    normalized.abilities = normalized.abilities.map((ability) => (
      ability.trigger?.event === "BAKUGAN_OPENED"
        && ability.instructions.some((instruction) => /attach an additional BakuCore/i.test(instruction.sourceText))
        ? {
          ...ability,
          trigger: {
            ...ability.trigger,
            interveningCondition: {
              kind: "held-core-type" as const,
              coreTypes: ["Magic Shield" as const],
              subject: "target" as const,
            },
          },
        }
        : ability
    ));
  }
  // Mc Q, Fusion Brawler explicitly grants each friendly Bakugan the
  // following conditional Victor ability. Record that scope in the reviewed
  // rule definition so consumers never infer it from a generic Hero trigger.
  if(useReviewedNormalizations&&ruleCardId(card)==="sv-100"){
    normalized.abilities=normalized.abilities.map(ability=>ability.trigger?.event==="VICTOR_DECLARED"?{
      ...ability,presentationGrant:{subject:"controller-bakugan" as const,text:"[Victor]: If this attacks for 10 [Damage Rating] or more, you may [DrawCard] 1."}
    }:ability);
  }
  if (useReviewedNormalizations) assertActionableRuleCoverage(card, normalized.abilities);
  return {
    cardId: ruleCardId(card),
    printingId: ruleCardId(card),
    sourceText: card.effect,
    sourceTextFingerprint: textFingerprint(card.effect),
    cardName: card.displayName || card.name,
    cardType: card.type,
    faction: card.faction,
    factions: card.factions,
    implementationStatus: "complete",
    rulesVersion: RULES_PROFILE_VERSION,
    contentVersion: CARD_CATALOGUE_VERSION,
    play: normalized.play,
    abilities: normalized.abilities,
    provenance: provenanceForDefinition(card, normalized.abilities),
    goldenTestIds: [`card-golden:${ruleCardId(card)}`],
  };
}

/** Authoring reference is compiled from the locked printing, not mutable database overrides. */
export function reviewedRuleDefinitionForAuthoring(catalogId:string):RuleDefinition {
  const record=CONTROLLED_CATALOGUE.find(card=>card.id===catalogId);
  if(!record)throw new Error("Unknown canonical printing: "+catalogId);
  return definitionForCard({...structuredClone(record),catalogId,id:catalogId});
}

export function authorRuleDefinitionForCard(
  card: GameCard,
): RuleDefinition & { implementationStatus: "draft" } {
  // The editor must compile exactly the draft text being authored. Reviewed
  // production normalizations apply only to the locked runtime catalogue.
  const definition = definitionForCard(card, false);
  return {
    ...definition,
    implementationStatus: "draft",
    provenance: {
      authorityOrder: [...definition.provenance.authorityOrder],
      citations: definition.provenance.citations.map((citation) => ({ ...citation })),
      reviewed: false,
    },
    goldenTestIds: [],
  };
}

// Worker startup must not compile the entire card catalogue. Definitions are
// deterministic and immutable; cache each canonical printing on first use.
const BY_ID = new Map<string, RuleDefinition>();
let DEFINITIONS: readonly RuleDefinition[] | undefined;

export class UnsupportedCardTextError extends Error {
  constructor(public readonly code: "UNKNOWN_CARD_DEFINITION" | "CARD_TEXT_MISMATCH" | "UNSUPPORTED_RULE_NODE", message: string) {
    super(message);
    this.name = "UnsupportedCardTextError";
  }
}

export function allRuleDefinitions(): readonly RuleDefinition[] {
  // Full compilation remains available for catalogue validation and tooling,
  // but happens only when those callers explicitly request it.
  return DEFINITIONS ??= Object.freeze(Array.from(BASE_CARD_BY_ID.values(), (card) => ruleDefinitionForCard(card)));
}

export function ruleDefinitionForCard(card: GameCard): RuleDefinition {
  const isolated = isolatedDefinitionForCard(card);
  if (isolated) return isolated;
  if (card.testingDraft) throw new UnsupportedCardTextError("UNKNOWN_CARD_DEFINITION", "The draft printing is outside its testing session.");
  const cardId = ruleCardId(card);
  if (card.publication) {
    const {revision, definition} = card.publication;
    if (!Number.isSafeInteger(revision) || revision < 1 || definition.cardId !== cardId || definition.printingId !== cardId || definition.sourceText !== card.effect || definition.sourceTextFingerprint !== textFingerprint(card.effect) || definition.implementationStatus !== "complete" || !definition.provenance.reviewed) {
      throw new UnsupportedCardTextError("CARD_TEXT_MISMATCH", "Invalid published card snapshot for " + cardId);
    }
    return definition;
  }
  const canonical = BASE_CARD_BY_ID.get(cardId);
  if (!canonical) throw new UnsupportedCardTextError("UNKNOWN_CARD_DEFINITION", `No typed rule definition exists for ${card.catalogId || card.name}.`);
  // Reject altered printings before caching anything. Compiling the canonical
  // card also prevents mutable caller-provided fields from changing the rules.
  if (canonical.effect !== card.effect) throw new UnsupportedCardTextError("CARD_TEXT_MISMATCH", `${card.name} does not match the reviewed rules text for ${cardId}.`);
  let definition = BY_ID.get(cardId);
  if (!definition) {
    definition = definitionForCard(canonical);
    BY_ID.set(cardId, definition);
  }
  return definition;
}

export function validateCardAgainstRules(card: GameCard) {
  const definition = ruleDefinitionForCard(card);
  if (definition.implementationStatus !== "complete") throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", `${card.name} is not a reviewed production definition.`);
  if (definition.sourceTextFingerprint !== textFingerprint(card.effect)) throw new UnsupportedCardTextError("CARD_TEXT_MISMATCH", `${card.name} has an invalid text fingerprint.`);
  const provenanceErrors = validateDefinitionProvenance(definition);
  if (provenanceErrors.length) throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", provenanceErrors.join(" "));
  for (const ability of definition.abilities) for (const instruction of ability.instructions) {
    if (!instruction.effects.length) throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", `${card.name} has an empty typed instruction.`);
    if (instruction.effects.some((effect) => effect.kind === "unsupported")) throw new UnsupportedCardTextError("UNSUPPORTED_RULE_NODE", `${card.name} contains an unsupported rule node.`);
  }
  return true;
}

export function programForCard(card: GameCard, source = card.effect): RuleProgram {
  const definition = ruleDefinitionForCard(card);
  // The card-entry batch object for a trigger-only card deliberately carries
  // an empty effect; do not fall back to the card's printed self-trigger.
  if (!source.trim()) return { cardId: definition.cardId, source, instructions: [] };
  const instructions = definition.abilities.filter(ability => ability.kind !== "pre-payment").flatMap((ability) => ability.instructions);
  const selected = source === card.effect
    ? instructions
    : instructions.filter((instruction) => instruction.sourceText === source || source.includes(instruction.sourceText));
  if (!selected.length && source.trim()) {
    throw new UnsupportedCardTextError("CARD_TEXT_MISMATCH", `${card.name} attempted to execute unreviewed derived text.`);
  }
  return { cardId: definition.cardId, source, instructions: selected.length ? selected : instructions };
}
