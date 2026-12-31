import { evoCharacterTargets } from "../evo-relationships";
import type { CardChoices, CoreType, GameCard } from "../game";
import type { AbilityDefinition, CardPlayDefinition, ChoiceSpec, CostEffect, RuleAction, RuleCondition, RuleInstruction, RulesCardId } from "./model";
import { conditionFor, durationFor, numberValue, parseAtomicEffects, ruleCardId } from "./catalogue-primitives";

const CORE_TYPE_BY_SYMBOL: Record<string, CoreType> = {
  FT: "Fist",
  FF: "Flaming Fist",
  SD: "Shield",
  MS: "Magic Shield",
  HE: "Helix",
  FIST: "Fist",
  "FLAMING FIST": "Flaming Fist",
  SHIELD: "Shield",
  "MAGIC SHIELD": "Magic Shield",
  HELIX: "Helix",
};

function singleAttachedCoreTypes(text: string): CoreType[] {
  const symbols = text.match(
    /\battach\s+(?:an?\s+)?(?:additional\s+|another\s+)?(\[(?:FT|FF|SD|MS|HE|Fist|Flaming Fist|Shield|Magic Shield|Helix)\](?:\s*(?:or|and)\s*\[(?:FT|FF|SD|MS|HE|Fist|Flaming Fist|Shield|Magic Shield|Helix)\])*)/i,
  )?.[1];
  if (!symbols) return [];
  return [...symbols.matchAll(/\[(FT|FF|SD|MS|HE|Fist|Flaming Fist|Shield|Magic Shield|Helix)\]/gi)]
    .map((match) => CORE_TYPE_BY_SYMBOL[match[1].toUpperCase()])
    .filter((coreType, index, values) => values.indexOf(coreType) === index);
}

function expandMultiCoreAttachment(clause: string) {
  const match = clause.match(
    /^(.*?)\bAttach\s+up to\s+(two|three|\d+)\s+(\[(?:FT|FF|SD|MS|HE)\])\s+from the Field to (.+?)\.?$/i,
  );
  if (!match) return null;
  const amount = match[2].toLowerCase() === "two" ? 2 : match[2].toLowerCase() === "three" ? 3 : Number(match[2]);
  if (!Number.isFinite(amount) || amount < 1 || amount > 10) return null;
  const prefix = match[1].trim();
  const symbol = match[3];
  const target = match[4].trim().replace(/\.$/, "");
  return Array.from({ length: amount }, (_, index) => (
    index === 0
      ? `${prefix}${prefix ? " " : ""}You may attach a ${symbol} from the Field to ${target}.`
      : `Then you may attach a ${symbol} from the Field to ${target}.`
  ));
}

type BattleMasteryBranch = { id: string; label: string; text: string };

function battleMasteryBranches(text: string): BattleMasteryBranch[] | null {
  const normalized = text.replace(/\s+/g, " ").trim();
  const match = normalized.match(
    /\bBattle Mastery:\s*(?:When you play this,\s*)?Choose one(?: of the following)?\s*[:,]?\s*(.+?)\s+or\s+(.+?)\.?$/i,
  );
  if (!match) return null;
  const clean = (value: string) => {
    const trimmed = value.trim().replace(/\.$/, "");
    return /^[a-z]/.test(trimmed) ? trimmed[0].toUpperCase() + trimmed.slice(1) : trimmed;
  };
  return [match[1], match[2]].map((value, index) => ({
    id: `battle-mastery-${index + 1}`,
    label: clean(value),
    text: clean(value),
  }));
}

function chooseOneBranches(text: string): BattleMasteryBranch[] | null {
  const normalized = text.replace(/\s+/g, " ").trim();
  const match = normalized.match(/\bChoose one\s*:\s*(.+?)\s*,?\s+or\s+(.+?)\.?$/i);
  if (!match) return null;
  const clean = (value: string) => {
    const trimmed = value.trim().replace(/^Victor\s*:\s*/i, "").replace(/\.$/, "");
    return /^[a-z]/.test(trimmed) ? trimmed[0].toUpperCase() + trimmed.slice(1) : trimmed;
  };
  return [match[1], match[2]].map((value, index) => ({
    id: `choose-one-${index + 1}`,
    label: clean(value),
    text: clean(value),
  }));
}

function splitInstructions(card: GameCard, source: string): RuleInstruction[] {
  // Printed "may ... If not, they must ..." is a mandatory choice between
  // consequences, not an optional effect that can resolve without either.
  // Compile the semantic grammar into three serializable typed instructions.
  const opponentAttackAlternative = source.replace(/\s+/g, " ").trim().match(
    /^Your opponent may have this make an? ((?:\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s*)+)attack for (\d+) \[Damage(?: Rating)?\] against them\.\s*If not,\s*they must destroy (one|two|three|four|five|six|seven|eight|nine|ten|\d+) Energy cards?\.$/i,
  );
  if (opponentAttackAlternative) {
    const [, factionSymbols, damageText, energyText] = opponentAttackAlternative;
    const damage = Number(damageText);
    const energyAmount = numberValue(energyText);
    const attackText = "This makes a " + factionSymbols.trim()
      + " attack for " + damage + " [Damage] against your opponent.";
    const destroyText = "Your opponent must destroy " + energyAmount + " Energy cards.";
    const attackEffects = parseAtomicEffects(card, attackText);
    const destructionEffects = parseAtomicEffects(card, destroyText).map((effect): RuleAction => (
      effect.kind === "move" && effect.verb === "destroy" && effect.object === "energy"
        ? { ...effect, playerScope: "opponent" }
        : effect
    ));
    const decisionAction: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
    const mode: ChoiceSpec = {
      id: "mode",
      timing: "resolve",
      selector: "mode",
      label: "Accept the attack, or destroy Energy instead?",
      chooser: "opponent",
      visibility: "public",
      minimum: 1,
      maximum: 1,
      optional: false,
      options: [
        { id: "accept-attack", label: "Accept the " + damage + "-Damage attack" },
        { id: "destroy-energy", label: "Destroy " + energyAmount + " Energy cards" },
      ],
    };
    const destroyChoices = choicesForText(card, destroyText, "resolve")
      .filter((choice) => choice.id === "targetEnergyIds")
      .map((choice) => ({ ...choice, chooser: "opponent" as const, owner: "opponent" as const, targetOwner: "opponent" as const }));
    return [
      {
        id: ruleCardId(card) + ":attack-or-energy-choice",
        condition: { kind: "always" },
        effects: [decisionAction],
        actions: [decisionAction],
        choices: [mode],
        sourceText: "Opponent chooses an attack or Energy destruction.",
      },
      {
        id: ruleCardId(card) + ":accept-attack",
        condition: { kind: "mode-selected", mode: "accept-attack" },
        effects: attackEffects,
        actions: attackEffects,
        choices: [],
        sourceText: attackText,
      },
      {
        id: ruleCardId(card) + ":destroy-energy",
        condition: { kind: "mode-selected", mode: "destroy-energy" },
        effects: destructionEffects,
        actions: destructionEffects,
        choices: destroyChoices,
        sourceText: destroyText,
      },
    ];
  }
  const normalized = source.replace(/\n\s*(?=\[(?:FT|FF|SD|MS|HE)\]\s*:|If that Bakugan is|If you have a [^,]+, Team Strike in play|When this(?: Bakugan)? opens)/gi,". ").replace(/(\[(?:B|Damage(?: Rating)?|FrostStrike)\])\s*\n\s*(?=If (?:your opponent|the opposing player|you) plays? an? (?:Action|Hero|Evo|Baku-Gear|Flip) card this turn)/gi, "$1. ").replace(
    // Whole-hand replacement must finish shuffling before "that many" is read.
    // The coordinated "and draw" printing has the same order as "then draw".
    /(shuffle your (?:entire )?hand into your deck)\s+and\s+(draw that many cards?)/gi,
    "$1, then $2",
  ).replace(
    /(\[(?:B|Damage(?: Rating)?)\])\s*\n\s*(?=Shuffle your (?:entire )?hand into your deck)/gi,
    "$1. ",
  ).replace(
    // Keep a comparative payoff attached to the reveal that supplies both costs.
    /(each (?:Bakugan|player) reveals the top card of\s+their deck)\.\s*(?=If\s+yours\s+costs\s+(?:more|the\s+most)\s*,)/gi,
    "$1; ",
  ).replace(
    /(\[Damage(?: Rating)?\])\s*\n\s*(?=Each player reveals the top card)/gi,
    "$1. ",
  ).replace(
    // Some printed Actions omit a period between their combat modifier and
    // a distinct self-Energize trigger. Respect the source line break before
    // the generic whitespace normalizer flattens it.
    /(\[(?:B|Damage(?: Rating)?)\])\s*\n\s*(If you Energize this from your hand\b)/gi,
    "$1. $2",
  ).replace(
    /\s*Instabrawl\s*:\s*For\s+\d+\s+\[Energy\]\s*\([^)]*\)\.?/gi,
    "",
  ).replace(
    /\s*\n\s*(?=(?:(?:\d+)\s+\[Energy\]|\[(?:FT|FF|SD|MS|HE)\](?:\s*(?:or|and)\s*\[(?:FT|FF|SD|MS|HE)\])*)\s*:\s*<Fusion>)/gi,
    ". ",
  ).replace(
    /(\[(?:B|Damage(?: Rating)?|FrostStrike)\])\s+(?=If you play this on a\s+<Fusion>\s+Bakugan\b)/gi,
    "$1. ",
  ).replace(/\s*\n\s*/g, " ").replace(
    // Some Draw printings omit a period or use "&" before the next
    // instruction. Create the boundary before scheduling resolution choices.
    /(\[Draw\]\s*\d+)\s*(?:&\s*|\s+)(Choose a player to discard\b)/gi,
    "$1. $2",
  ).replace(
    // A number of card scans put Draw and the next optional Energize on
    // separate lines without punctuation. Preserve their ordering boundary
    // before normalizing whitespace and asking for resolution choices.
    /(\[Draw\]\s*\d+)\s+(You may Energize\b)/gi,
    "$1. $2",
  ).trim().replace(
    /(\bNegate (?:a|an) [^.]+ card\.)\s+(Its controller Energizes it uncharged\.)/gi,
    "$1 $2",
  ).replace(
    /(\bNegate an Action card\.)\s+(You may copy its effect(?: and make your own selections for it)?\.)/gi,
    "$1 $2",
  ).replace(
    /(Uncharge\s+(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+Energy cards?[^.]*\.)\s+(They do not recharge at the end of the turn\.)/gi,
    "$1 $2",
  );
  // Preserve the base modifier before a faction-team conditional, including
  // printings that use a line break rather than sentence punctuation.
  const separated = normalized.replace(/(\[B\]|\[Damage(?: Rating)?\])\s+(?=If all (?:enemy|opposing|your) Bakugan are the same faction\b)/gi, "$1. ");
  const clauses = separated
    ? separated.split(/(?<=\.)\s+(?!(?:They do not recharge at the end of the turn\.|Its controller Energizes it uncharged\.|Its controller must Energize it\.|Your opponent must Energize them uncharged\.|You may copy its effect(?: and make your own selections for it)?\.))/i).map((clause) => clause.trim()).filter(Boolean)
      .flatMap((clause) => {
        // "Attach up to N" is modelled as N optional sequential selections.
        // This preserves the printed 0..N choice without requiring one giant
        // multi-select answer and lets each chosen core leave the Field before
        // the next legal-choice set is calculated.
        const multiCoreAttachment = expandMultiCoreAttachment(clause);
        if (multiCoreAttachment) return multiCoreAttachment;
        // Preserve the Reroll-success condition on every dependent clause.
        // This must run before the generic "and you may Reroll" splitter so
        // cards such as Rip Tide do not turn their optional draw unconditional.
        const rerollConditional = clause.match(/^(If (?:you open|that Bakugan opens) on the Reroll,\s*)(.*?)(?:,?\s+and\s+)(you may\s+.*)$/i);
        if (rerollConditional && rerollConditional[2].trim()) {
          return [
            `${rerollConditional[1]}${rerollConditional[2].trim().replace(/[,;:]$/, "")}.`,
            `${rerollConditional[1]}${rerollConditional[3].trim()}`,
          ];
        }
        const reroll = clause.match(/^(.*?)(?:,?\s+and\s+)(you may Reroll\b.*)$/i);
        if (reroll && reroll[1].trim()) {
          return [reroll[1].trim().replace(/[,;:]$/, "") + ".", reroll[2].trim()];
        }
        // A resolving Action that moves itself to the bottom of its owner's
        // deck must finish its earlier effects first. Treat the comma before
        // that self-movement as the same ordering boundary as printed “then”.
        const selfRecycle = clause.match(
          /^(.*?),\s*((?:return|put|place)\s+this\s+(?:to|on)\s+the\s+bottom\s+of\s+(?:your|its owner['’]s)\s+deck)\.?$/i,
        );
        if (selfRecycle?.[1].trim() && selfRecycle[2].trim()) {
          return [
            `${selfRecycle[1].trim().replace(/[,;:]$/, "")}.`,
            `Then ${selfRecycle[2].trim()}.`,
          ];
        }
        // “If another card causes you to reveal this from your hand” is a
        // separate triggered ability even when the printing omits a period
        // before the clause (for example, “+5 Damage If another card ...”).
        const handRevealTrigger = clause.match(
          /^(?!If another card causes you to reveal this(?: card)? from your hand)(.+?)\s+(If another card causes you to reveal this(?: card)? from your hand,\s*.+)$/i,
        );
        if (handRevealTrigger?.[1].trim() && handRevealTrigger[2].trim()) {
          return [
            `${handRevealTrigger[1].trim().replace(/[,;:]$/, "")}.`,
            handRevealTrigger[2].trim(),
          ];
        }
        // Sync is a reveal-from-hand gate. Keep the base effect separate so
        // selecting a legal card controls only the Sync bonus or replacement.
        // Trigger prefixes such as Victor and When this opens must stay on the
        // Sync instruction so their event timing is preserved.
        const sync = clause.match(/^(.*?)\s+Sync:\s*(.+)$/i);
        if (sync?.[2].trim()) {
          const prefix = sync[1].trim().replace(/[,;:]$/, "");
          const triggerPrefix = /^(?:\[?Victor\]?|when this opens|when you play this(?: card)?)$/i.test(prefix);
          return triggerPrefix
            ? [`${prefix}, Sync: ${sync[2].trim()}`]
            : [
              ...(prefix ? [`${prefix}.`] : []),
              `Sync: ${sync[2].trim()}`,
            ];
        }
        // Trifecta is a keyword boundary. Keep its condition and payoff in a
        // separate instruction so the shared condition evaluator controls
        // the bonus, replacement, draw, return, or free-play effect.
        const trifecta = clause.match(/^(.*?)\s+Trifecta:\s*(.+)$/i);
        if (trifecta?.[2].trim()) {
          const prefix = trifecta[1].trim().replace(/[,;:]$/, "");
          return [
            ...(prefix ? [`${prefix}.`] : []),
            `Trifecta: ${trifecta[2].trim()}`,
          ];
        }
        // Empower is a payment-time choice. Keep its payoff separate from
        // the base effect so the resolver can gate it on the announced
        // payment decision. The replacement pass below handles explicit
        // printed "instead" wording.
        const empower = clause.match(/^(.*?)\s+Empower:\s*(.+)$/i);
        if (empower?.[2].trim()) {
          const prefix = empower[1].trim().replace(/[,;:]$/, "");
          return [
            ...(prefix ? [`${prefix}.`] : []),
            `Empower: ${empower[2].trim()}`,
          ];
        }
        // Boost is a keyword boundary, not part of the preceding effect.
        // Some printings place it after a base effect without a period (for
        // example “+4 Damage Boost: ...”), so split it before compiling the
        // two independently gated clauses. The replacement pass below then
        // turns a trailing “instead” into a single conditional branch.
        const boost = clause.match(/^(.*?)\s+Boost:\s*(.+)$/i);
        if (boost?.[1].trim() && boost[2].trim()) {
          if (/^(?:\[?Victor\]?)[\s]*[-,:]?$/i.test(boost[1].trim())) {
            return [`${boost[1].trim().replace(/[,;:]$/, "")}, Boost: ${boost[2].trim()}`];
          }
          return [
            `${boost[1].trim().replace(/[,;:]$/, "")}.`,
            `Boost: ${boost[2].trim()}`,
          ];
        }
        // A conditional Gear bonus is a separate effect from the base bonus
        // printed before it (for example “+400 B. If that Bakugan has a
        // Baku-Gear attached to it, +3 FrostStrike”).
        const gearConditional = clause.match(
          /^(?!When you play this\b)(.+?)\s+(If (?:that Bakugan|this Bakugan) has [^.]*Baku-Gear[^.]*),\s*(.+)$/i,
        );
        if (gearConditional?.[1].trim() && gearConditional[3].trim()) {
          return [
            `${gearConditional[1].trim().replace(/[,;:]$/, "")}.`,
            `${gearConditional[2].trim()}, ${gearConditional[3].trim()}`,
          ];
        }
        // Both players draw before choosing whether to Energize the cards
        // in their *new* hands. A coordinated "and may" sentence has the
        // same ordering semantics as a printed "then".
        const everyoneDrawThenEnergize = clause.match(
          /^(Each player draws? (?:a|an|one|two|three|four|five|\d+) cards?)\s+and\s+(may Energize\b.+)$/i,
        );
        if (everyoneDrawThenEnergize) {
          return [
            `${everyoneDrawThenEnergize[1].trim()}.`,
            `Then each player ${everyoneDrawThenEnergize[2].trim()}`,
          ];
        }
        // A printed "then" is an ordering boundary. Keeping both halves in
        // one instruction requests all choices before either action runs,
        // which reverses effects such as "Draw two cards, then discard two
        // cards." Splitting here lets the resolver finish (and, for manual
        // draws, suspend for) the first action before it builds the second
        // action's choice schema.
        const sequential = clause.match(/^(.*?)(?:,\s*|\s+)then\s+(.+)$/i);
        if (sequential?.[1].trim() && sequential[2].trim()) {
          const first = sequential[1].trim().replace(/[,;:]$/, "");
          const second = sequential[2].trim();
          const pluralSubject = first.match(/^(all players|each player|both players)\b/i)?.[1];
          const inheritsSubject = pluralSubject
            && (/\bthat many\b/i.test(second) || /^(?:draws?|may draw)\b/i.test(second))
            && !/^(?:all|both|each) players\b/i.test(second);
          return [
            `${first}.`,
            `Then ${inheritsSubject ? `${pluralSubject} ` : ""}${second}`,
          ];
        }
        // Team Attack replacement text is sometimes printed on a new line
        // without a period after the base bonus (for example, Bakubooted!).
        // Preserve it as a separate conditional instruction so the modifier
        // can remain live until the attack type is known.
        const teamAttackReplacement = clause.match(
          /^(.*?)\s+(If this is a Team Attack,\s*.+)$/i,
        );
        if (teamAttackReplacement?.[1].trim() && teamAttackReplacement[2].trim()) {
          return [
            `${teamAttackReplacement[1].trim().replace(/[,;:]$/, "")}.`,
            teamAttackReplacement[2].trim(),
          ];
        }
        return [clause];
      })
      // Coordinated clauses can change grammatical subject. Parsing the full
      // sentence at once previously let “opponent” retarget an earlier “you
      // draw” action. Split only at an explicit you/opponent handoff.
      .flatMap((clause) => {
        const subjectHandoff = clause.match(/^(You\s+.+?)\s+and\s+(your opponent\s+.+)$/i);
        if (!subjectHandoff?.[1].trim() || !subjectHandoff[2].trim()) return [clause];
        const opponentClause = subjectHandoff[2].trim().replace(
          /^your opponent\s+discards\b/i,
          "Your opponent must discard",
        );
        return [
          `${subjectHandoff[1].trim().replace(/[,;:.]$/, "")}.`,
          `${opponentClause.replace(/[,;:.]$/, "")}.`,
        ];
      })
      // Other clause boundaries (such as a conditional Gear modifier
      // following a base B-Power boost) can expose a nested "then" after
      // the first split. Its discard still belongs to the printed Gear
      // condition and must be chosen only after the conditional Draw.
      .flatMap((clause) => {
        const gatedDrawThenDiscard = clause.match(
          /^(If (?:that|this) Bakugan has a Baku-Gear attached to it),\s*(.*?\[Draw\]\s*\d+),\s+then\s+(discard\b.+)$/i,
        );
        if (gatedDrawThenDiscard) return [
          `${gatedDrawThenDiscard[1]}, ${gatedDrawThenDiscard[2]}.`,
          `Then ${gatedDrawThenDiscard[1]}, ${gatedDrawThenDiscard[3]}`,
        ];
        // A Sync or Empower prefix is decomposed before the generic "then"
        // splitter. Preserve its delayed Draw -> choice ordering as well:
        // Nocturnal Shift and Righteous Defenses must not ask for a discard
        // target or free hand play before the player has drawn.
        const keywordDrawThen = clause.match(
          /^((?:Sync|Empower):.*?\[Draw\]\s*\d+),\s+then\s+(.+)$/i,
        );
        return keywordDrawThen
          ? [`${keywordDrawThen[1]}.`, `Then ${keywordDrawThen[2]}`]
          : [clause];
      })
    : [""];
  const instructions = clauses.map<RuleInstruction>((clause, index) => {
    const condition = conditionFor(clause);
    const effectText = clause.replace(
      /^Trifecta:\s*If your Bakugan have three or more BakuCores? (?:attached|attaced) to them\s*[,;:]\s*/i,
      "",
    );
    let effects = parseAtomicEffects(card, effectText);
    const attachedCoreTypes = singleAttachedCoreTypes(clause);
    if (attachedCoreTypes.length && !effects.some((effect) => effect.kind === "move" && effect.verb === "attach" && effect.object === "bakucore")) {
      effects = [...effects.filter((effect) => effect.kind !== "sequence"), { kind: "move", verb: "attach", object: "bakucore", amount: 1 }];
    }
    // Alternative play costs are represented in CardPlayDefinition rather than
    // erased or recognized by a printing-specific exception here.
    if (!effects.length) effects = [{ kind: "sequence", effects: [] }];
    return {
      id: `${ruleCardId(card)}:instruction:${index}`,
      condition,
      effects,
      actions: effects,
      choices: choicesForText(card, clause, "resolve"),
      sourceText: clause,
    };
  });

  // A conditional turn promise can be satisfied by an event that happens
  // after this Action leaves the Batch. Install a one-shot listener as its own
  // always-on instruction; the payoff clause still handles an event that
  // already occurred earlier in the same turn.
  for (let index = 0; index < instructions.length; index += 1) {
    const payoff = instructions[index];
    if (payoff.condition.kind !== "card-type-played") continue;
    const watch: RuleAction = {
      kind: "watch-turn-event",
      definition: { event: "CARD_PLAYED", relationship: payoff.condition.owner, cardType: payoff.condition.cardType },
      effectText: payoff.sourceText,
    };
    instructions.splice(index, 0, {
      id: `${ruleCardId(card)}:watch-turn-card:${index}`,
      condition: { kind: "always" },
      effects: [watch],
      actions: [watch],
      choices: [],
      sourceText: `Watch this turn for: ${payoff.sourceText}`,
    });
    index += 1;
  }

  // "You may Draw, then discard" is one optional operation: declining
  // the Draw must also decline its dependent discard. Keep the decision
  // across the manual Draw suspension instead of prompting to discard.
  for (let index = 1; index < instructions.length; index += 1) {
    const prior = instructions[index - 1];
    const next = instructions[index];
    if (/^You may\s+(?:\[Draw\]|draw\b)/i.test(prior.sourceText)
      && prior.choices.some((choice) => choice.id === "confirmed")
      && /^Then\s+discard\b/i.test(next.sourceText)) {
      next.condition = { kind: "previous-optional-accepted" };
    }
  }

  // The next instruction in a printed Sync/Empower "Draw, then ..."
  // depends on the same optional gate, even though its choice is deliberately
  // staged only after the Draw queue has completed.
  for (let index = 1; index < instructions.length; index += 1) {
    const prior = instructions[index - 1];
    const current = instructions[index];
    if (!/^Then\b/i.test(current.sourceText)) continue;
    if (prior.condition.kind === "empower-selected"
      || (prior.condition.kind === "selection-made" && prior.condition.choiceId === "syncCardId")) {
      current.condition = prior.condition;
    }
  }

  // Bind “If you do” to the optional discard that immediately precedes it.
  // This keeps payment and payoff in one instruction, so the benefit cannot
  // resolve when the player declines or has no legal card to discard.
  for (let index = 0; index < instructions.length - 1; index += 1) {
    const payment = instructions[index];
    const payoff = instructions[index + 1];
    const discard = payment.effects.find((effect) => effect.kind === "discard");
    if (!discard || !/\bmay discard\b/i.test(payment.sourceText) || !/^If you do\b/i.test(payoff.sourceText)) continue;
    const triggers = payment.effects.filter((effect) => effect.kind === "trigger");
    const effects = [
      discard,
      ...payment.effects.filter((effect) => effect !== discard && effect.kind !== "trigger"),
      ...payoff.effects,
      ...triggers,
    ];
    instructions.splice(index, 2, {
      ...payment,
      condition: { kind: "selection-made", choiceId: "discardCardIds" },
      effects,
      actions: effects,
      sourceText: `${payment.sourceText} ${payoff.sourceText}`.trim(),
    });
  }

  // Optional discard-for-benefit clauses pay before applying their payoff.
  // Some cards put the payment and payoff in one sentence (for example,
  // "may discard ... to give ..."); bind those clauses to the discard choice
  // here instead of relying on the card's unrelated Victor/Fury condition.
  for (const instruction of instructions) {
    const paidDiscardBenefit = /\bmay discard\b[^.]*?(?:\bfor\s+\+|\bto give\b[^.]*?\+)/i.test(instruction.sourceText);
    if (paidDiscardBenefit && instruction.effects.some((effect) => effect.kind === "discard")) {
      instruction.condition = { kind: "selection-made", choiceId: "discardCardIds" };
    }
    if (instruction.condition.kind !== "selection-made") continue;
    const discard = instruction.effects.find((effect) => effect.kind === "discard");
    if (!discard || instruction.effects[0] === discard || /\bSync:/i.test(instruction.sourceText)) continue;
    instruction.effects = [discard, ...instruction.effects.filter((effect) => effect !== discard)];
    instruction.actions = instruction.effects;
  }

  // Empower payment is selected during card play. Any printed "If you do"
  // continuation belongs to that same selected Empower branch rather than
  // becoming an unconditional follow-up instruction.
  for (let index = 1; index < instructions.length; index += 1) {
    if (!/^If you do\b/i.test(instructions[index].sourceText.trim())) continue;
    if (instructions[index - 1].condition.kind === "empower-selected") {
      instructions[index].condition = { kind: "empower-selected" };
    }
  }

  // The controller first chooses a player, then that chosen player privately
  // chooses the cards they must discard. Splitting the printed sentence lets
  // the second choice resolve its chooser and zone owner from targetPlayerId.
  for (let index = 0; index < instructions.length; index += 1) {
    const current = instructions[index];
    const chosenPlayerDiscard = current.sourceText.match(
      /^Choose a player to discard a card for each \[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\] Bakugan on your team\.?$/i,
    );
    if (!chosenPlayerDiscard) continue;
    const faction = `${chosenPlayerDiscard[1][0].toUpperCase()}${chosenPlayerDiscard[1].slice(1).toLowerCase()}` as GameCard["faction"];
    const amount = { kind: "count", source: "bakugan", owner: "controller", faction } as const;
    const playerChoice = current.choices.find((candidate) => candidate.id === "targetPlayerId");
    if (!playerChoice) continue;
    const chooserAction: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
    const discardChoice = choice("discardCardIds", "resolve", "hand-card", "Choose cards to discard", false, "chosen-player", "private");
    discardChoice.owner = "chosen-player";
    discardChoice.targetOwner = "chosen-player";
    discardChoice.minimum = amount;
    discardChoice.maximum = amount;
    const discardAction: RuleAction = {
      kind: "discard",
      amount,
      minimum: amount,
      maximum: amount,
      repeated: false,
      playerScope: "chosen-player",
    };
    instructions.splice(index, 1,
      {
        ...current,
        id: `${ruleCardId(card)}:choose-discard-player`,
        effects: [chooserAction],
        actions: [chooserAction],
        choices: [playerChoice],
      },
      {
        id: `${ruleCardId(card)}:chosen-player-discard`,
        condition: { kind: "always" },
        effects: [discardAction],
        actions: [discardAction],
        choices: [discardChoice],
        sourceText: `That player discards a card for each [${faction}] Bakugan on your team.`,
      },
    );
    index += 1;
  }

  // Generic printed choose-one clauses use the same modal primitive as Battle
  // Mastery, without granting Magnus's additional Both option.
  for (let index = 0; index < instructions.length; index += 1) {
    const current = instructions[index];
    const branches = chooseOneBranches(current.sourceText);
    if (!branches) continue;
    const modeChoice = current.choices.find((candidate) => candidate.id === "mode");
    if (!modeChoice) continue;
    const noOp: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
    const triggerEffects = current.effects.filter((effect) => effect.kind === "trigger");
    const chooserEffects = [...triggerEffects, noOp];
    const chooser: RuleInstruction = {
      ...current,
      id: `${ruleCardId(card)}:choose-one-choice`,
      condition: current.condition,
      effects: chooserEffects,
      actions: chooserEffects,
      choices: [{ ...modeChoice, options: branches.map((branch) => ({ id: branch.id, label: branch.label })) }],
    };
    const branchInstructions = branches.map((branch): RuleInstruction => {
      const effects = parseAtomicEffects(card, branch.text).filter((effect) => effect.kind !== "trigger");
      const actions = effects.length ? effects : [{ kind: "sequence", effects: [] } as RuleAction];
      return {
        id: `${ruleCardId(card)}:${branch.id}`,
        condition: { kind: "mode-selected", mode: branch.id },
        effects: actions,
        actions,
        choices: choicesForText(card, branch.text, "resolve").filter((candidate) => candidate.id !== "mode"),
        sourceText: branch.text,
      };
    });
    instructions.splice(index, 1, chooser, ...branchInstructions);
    index += branchInstructions.length;
  }

  // X-cost two-stat cards choose one scaling branch; paying X does not grant
  // both bonuses. The selected X is captured by the existing pay-time choice.
  for (let index = 0; index < instructions.length; index += 1) {
    const current = instructions[index];
    if (!/For each \[Energy\] used, give a Bakugan \+\d+ \[B\] or \+\d+ \[Damage Rating\]/i.test(current.sourceText)) continue;
    const power = Number(current.sourceText.match(/\+(\d+) \[B\]/i)?.[1] ?? 0);
    const damage = Number(current.sourceText.match(/\+(\d+) \[Damage Rating\]/i)?.[1] ?? 0);
    const mode = current.choices.find((choice) => choice.id === "mode");
    if (!mode) continue;
    const target = current.choices.find((choice) => choice.id === "targetBakuganId");
    const xValue = { kind: "choice-value", choiceId: "xValue" as const } as const;
    const makeBranch = (id: string, stat: "power" | "damage", base: number): RuleInstruction => {
      const effects: RuleAction[] = [{ kind: "modify-stat", stat, amount: { kind: "product", factors: [base, xValue] }, duration: "instant", scope: "target" }];
      return { id: `${ruleCardId(card)}:${id}`, condition: { kind: "mode-selected", mode: id }, effects, actions: effects, choices: target ? [target] : [], sourceText: stat === "power" ? `+${power} [B] for each Energy used` : `+${damage} [Damage Rating] for each Energy used` };
    };
    const noOp: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
    instructions.splice(index, 1,
      { ...current, id: `${ruleCardId(card)}:x-mode`, effects: [noOp], actions: [noOp], choices: [{ ...mode, options: [{ id: "x-power", label: `+${power} [B] per Energy` }, { id: "x-damage", label: `+${damage} [Damage Rating] per Energy` }] }] },
      makeBranch("x-power", "power", power),
      makeBranch("x-damage", "damage", damage),
    );
    index += 2;
  }

  // “Use this any number of times” repeats the immediately preceding paid
  // clause, not the whole card. Keep the payment and benefit together so each
  // iteration obtains a fresh legal hand selection and resolves independently.
  for (let index = 1; index < instructions.length; index += 1) {
    const repeatClause = instructions[index];
    if (!/^You may use this any number of times\.?$/i.test(repeatClause.sourceText.trim())) continue;
    const repeated = instructions[index - 1];
    if (!repeated.effects.some((effect) => effect.kind === "discard")) continue;
    repeated.repeatWhileSelected = "discardCardIds";
    repeated.sourceText = `${repeated.sourceText} ${repeatClause.sourceText}`.trim();
    const discardFirst = repeated.effects.find((effect) => effect.kind === "discard");
    if (discardFirst) {
      repeated.effects = [discardFirst, ...repeated.effects.filter((effect) => effect !== discardFirst)];
      repeated.actions = repeated.effects;
    }
    instructions.splice(index, 1);
    index -= 1;
  }

  for (const instruction of instructions) {
    if (!/\bSacrifice\b[\s\S]*\bmay discard\b[\s\S]*\bto Reroll\b/i.test(instruction.sourceText)) continue;
    instruction.condition = { kind: "always" };
    let sacrifice = instruction.choices.find((candidate) => candidate.id === "discardCardIds");
    if (!sacrifice) {
      sacrifice = choice("discardCardIds", "resolve", "hand-card", "Choose cards to sacrifice", true, "controller", "private");
      sacrifice.owner = "controller";
      instruction.choices.push(sacrifice);
    }
    sacrifice.minimum = 0;
    sacrifice.maximum = 1;
  }

  // Battle Mastery presents one printed choice before either branch resolves.
  // Compile the choice as an always-on no-op instruction, then gate each
  // branch on the selected mode. Earlier instruction choices are deliberately
  // merged forward by the resolver, so Magnus can make both branch conditions true.
  for (let index = 0; index < instructions.length; index += 1) {
    const current = instructions[index];
    const branches = battleMasteryBranches(current.sourceText);
    if (!branches) continue;
    const modeChoice = current.choices.find((candidate) => candidate.id === "mode");
    if (!modeChoice) continue;
    const noOp: RuleAction = { kind: "cost", amount: 0, operation: "reduce", duration: "instant" };
    const triggerEffects = current.effects.filter((effect) => effect.kind === "trigger");
    const chooserEffects: RuleAction[] = triggerEffects.length ? [...triggerEffects, noOp] : [noOp];
    const chooser: RuleInstruction = {
      ...current,
      id: `${ruleCardId(card)}:battle-mastery-choice`,
      condition: { kind: "always" },
      effects: chooserEffects,
      actions: chooserEffects,
      choices: [{
        ...modeChoice,
        options: branches.map((branch) => ({ id: branch.id, label: branch.label })),
      }],
    };
    const branchInstructions: RuleInstruction[] = branches.map((branch) => {
      const effects = parseAtomicEffects(card, branch.text);
      const actions: RuleAction[] = effects.length ? effects : [{ kind: "sequence", effects: [] }];
      return {
        id: `${ruleCardId(card)}:${branch.id}`,
        condition: { kind: "mode-selected", mode: branch.id },
        effects: actions,
        actions,
        choices: choicesForText(card, branch.text, "resolve").filter((candidate) => candidate.id !== "mode"),
        sourceText: branch.text,
      };
    });
    instructions.splice(index, 1, chooser, ...branchInstructions);
    index += branchInstructions.length;
  }

  // A later “play that card” clause reuses a selection made in the previous
  // sentence. Carry the selected hidden-zone owner forward without encoding a
  // printing ID in the executor.
  for (let index = 1; index < instructions.length; index += 1) {
    const current = instructions[index];
    if (!/play that card for free/i.test(current.sourceText)) continue;
    const selected = instructions[index - 1].choices.find((candidate) => candidate.id === "handCardIds");
    if (!selected) continue;
    current.effects = current.effects.map((effect) => (
      effect.kind === "play" ? { ...effect, sourceOwner: selected.owner ?? selected.targetOwner ?? "controller" } : effect
    ));
    current.actions = current.effects;
  }

  // A sentence-ending "instead" clause replaces the immediately preceding
  // effect. Detect that grammar directly so every set receives the same rules
  // treatment and prose such as "instead of [B]" is left alone.
  for (let index = 1; index < instructions.length; index += 1) {
    const current = instructions[index];
    if (current.condition.kind === "always" || !/\binstead\s*\.?\s*$/i.test(current.sourceText)) continue;
    const previous = instructions[index - 1];
    const replacementText = current.sourceText.replace(/\s*\binstead\s*\.?\s*$/i, "").replace(/^If all (?:enemy|opposing|your) Bakugan are the same faction\s*,\s*/i, "").replace(/^If you play this on a\s+<Fusion>\s+Bakugan\s*,\s*/i, "");
    const triggerEffects = previous.effects.filter((effect) => effect.kind === "trigger");
    const baseEffects = previous.effects.filter((effect) => effect.kind !== "trigger");
    let effects: RuleAction[] = [...triggerEffects, {
      kind: "conditional",
      condition: current.condition,
      whenTrue: parseAtomicEffects(card, replacementText.replace(
        /^Trifecta:\s*If your Bakugan have three or more BakuCores? (?:attached|attaced) to them\s*[,;:]\s*/i,
        "",
      )),
      whenFalse: baseEffects,
      replacement: true,
    }];
    if (current.condition.kind === "team-attack") {
      const replacementEffects = parseAtomicEffects(card, replacementText.replace(
        /^Trifecta:\s*If your Bakugan have three or more BakuCores? (?:attached|attaced) to them\s*[,;:]\s*/i,
        "",
      ));
      effects = [
        ...triggerEffects,
        ...baseEffects.map((effect) => effect.kind === "modify-stat"
          ? { ...effect, condition: { kind: "not-team-attack" as const } }
          : effect),
        ...replacementEffects.map((effect) => effect.kind === "modify-stat"
          ? { ...effect, condition: current.condition }
          : effect),
      ];
    }
    const sourceText = `${previous.sourceText} ${current.sourceText}`;
    instructions.splice(index - 1, 2, {
      ...previous,
      condition: { kind: "always" },
      effects,
      actions: effects,
      choices: choicesForText(card, sourceText, "resolve"),
      sourceText,
    });
    index -= 1;
  }
  return instructions;
}

function choice(
  id: keyof CardChoices,
  timing: ChoiceSpec["timing"],
  selector: ChoiceSpec["selector"],
  label: string,
  optional = false,
  chooser: ChoiceSpec["chooser"] = "controller",
  visibility: ChoiceSpec["visibility"] = "public",
): ChoiceSpec {
  return { id, timing, selector, label, optional, chooser, visibility, minimum: optional ? 0 : 1, maximum: 1 };
}

function optionalEffectLabel(text: string) {
  const normalized = text.replace(/\s+/g, " ").trim().replace(/[.]$/, "");
  const effect = normalized
    .replace(/^(?:when|after)\s+[^,]+,\s*/i, "")
    .replace(/^you may\s+/i, "")
    .replace(/\[Draw\]/gi, "Draw")
    .trim();
  if (!effect) return "Use this optional effect?";
  return `${effect.charAt(0).toUpperCase()}${effect.slice(1)}?`;
}

function syncChoiceForText(text: string, timing: ChoiceSpec["timing"]): ChoiceSpec | undefined {
  if (timing !== "resolve") return undefined;
  const sync = text.match(/\bSync:\s*(.+)$/i)?.[1];
  if (!sync) return undefined;
  const optional = /\bmay\b/i.test(sync);
  const selected = choice("syncCardId", timing, "hand-card", "Choose a card to reveal for Sync", optional, "controller", "private");
  const cardType = sync.match(/reveal\s+(?:a|an)\s+(Action|Flip Hero|Flip|Hero|Evo|Character|Baku-Gear)\b/i)?.[1] as GameCard["type"] | undefined;
  if (cardType) selected.cardType = cardType;
  const exactCost = sync.match(/costs?\s+(\d+)\s+\[Energy\](?!\s+or\s+more)/i)?.[1];
  const minimumCost = sync.match(/costs?\s+(\d+)\s+\[Energy\]\s+or\s+more/i)?.[1];
  if (minimumCost) selected.minimumCost = Number(minimumCost);
  else if (exactCost) {
    selected.minimumCost = Number(exactCost);
    selected.maximumCost = Number(exactCost);
  }
  if (/same name as the card you played/i.test(sync)) selected.sameNameAsEvent = true;
  return selected;
}

function choicesForText(card: GameCard, text: string, defaultTiming: ChoiceSpec["timing"]): ChoiceSpec[] {
  const result: ChoiceSpec[] = [];
  const syncChoice = syncChoiceForText(text, defaultTiming);
  if (syncChoice) result.push(syncChoice);
  const cardId = ruleCardId(card);
  const timing = /when you play this|\bmay\b|\bSacrifice\b/i.test(text) ? "resolve" : defaultTiming;
  const targetTiming = /\bif (?:you open|that Bakugan opens) on the Reroll\b|may attach\s+(?:an?\s+)?(?:additional\s+|another\s+)?BakuCore|\bBattle Mastery\b|when this opens|\bVictor\s*[-:]|\bUnderdog\s*:|at (?:the )?end of (?:your |the )?turn/i.test(text)
    ? "resolve"
    : defaultTiming;
  const discardPaysPlayCost = /\bdiscard\s+(?:a|an|one|two|three|\d+)\s+cards?\s+to play this for free\b/i.test(text);
  const takeControlHero = /take control of a hero/i.test(text);
  const targetingText = text.replace(/\bif all (?:enemy|opposing|your) Bakugan are the same faction\s*,\s*/gi, "");
  const targetOwner = takeControlHero || /enemy|opposing|\bopponent\b/i.test(targetingText)
    ? "opponent" as const
    : /(?:one of )?your (?:open )?(?:Bakugan|Hero|Evo|Energy)/i.test(text)
      ? "controller" as const
      : "any" as const;
  const maximumCost = Number(text.match(/costs? (\d+) \[Energy\] or less/i)?.[1] ?? Number.NaN);
  const printedMaximum = Number.isFinite(maximumCost) ? maximumCost : undefined;
  const attachedCoreTypes = singleAttachedCoreTypes(text);
  const attachesCore = /\battach\s+(?:an?\s+)?(?:additional\s+|another\s+)?bakucore/i.test(text) || attachedCoreTypes.length > 0;
  const coreAttachmentTarget = attachesCore
    && /\bto\s+(?:one of\s+)?(?:your\s+)?(?:an?\s+)?(?:open\s+)?Bakugan\b/i.test(text);
  const explicitBakuganTarget = /choose (?:a|an|one|another)(?:(?!\bplayer\b)[^.;])*?Bakugan|target .*Bakugan|retract (?:(?:one of|another) )?(?:your )?(?:open )?Bakugan|give (?:a|an|one|another)(?: \[[^\]]+\])? Bakugan|(?:a|an|one|another)(?: \[[^\]]+\])? Bakugan gets?|to (?:a|an|one) \[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\] Bakugan|attach (?:this|(?:an?|one) (?:opposing )?Baku-Gear) (?:to|on) [^.;]*Bakugan/i.test(text)
    || coreAttachmentTarget;
  const fusionTarget = /<Fusion>\s+(?:a|an|one|another)\s+Bakugan|turn\s+(?:one of your|a|an|one of the)\s+<Fusion>\s+Bakugan\s+face down/i.test(text);
  const fusionTrigger = /^When you\s+<Fusion>[^,]+,\s*<Fusion>\s+this\b/i.test(text);
  const separateEvoEffectTarget = card.type === "Evo"
    && defaultTiming === "announce"
    && /when you play this/i.test(text)
    && explicitBakuganTarget
    && cardId !== "aa-99";

  if (card.type === "Evo" && defaultTiming === "announce") {
    const selected = choice(
      separateEvoEffectTarget ? "sourceBakuganId" : "targetBakuganId",
      "announce",
      "chosen-bakugan",
      "Choose the matching Character",
    );
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    result.push(selected);
  }

  const negateMatch = text.match(/negate (?:a|an) (Hero or Action|Action|Hero|Baku-Gear)(?: card)?/i);
  if (negateMatch) {
    const selected = choice("targetEffectId", defaultTiming, "batch-object", "Choose the card effect to negate");
    selected.cardTypes = /Hero or Action/i.test(negateMatch[1])
      ? ["Hero", "Action"]
      : [negateMatch[1] as GameCard["type"]];
    selected.objectKinds = ["card"];
    selected.owner = "opponent";
    selected.targetOwner = selected.owner;
    selected.maximumCost = printedMaximum;
    result.push(selected);
  }
  if (/attach one of your Baku-Gear in play to this/i.test(text)) {
    const selected = choice("targetCardId", "resolve", "card-in-play", "Choose one of your Baku-Gear to move", true);
    selected.cardTypes = ["Baku-Gear"];
    selected.owner = selected.targetOwner = "controller";
    result.push(selected);
  }
  const discardGearRecovery = /\breturn\s+a\s+Baku-Gear\s+from\s+(?:your\s+|the\s+)?discard\s+pile\s+to\s+your\s+hand\b/i.test(text);
  if (!discardGearRecovery && !negateMatch && !/destroy all/i.test(text) && !/Baku-Gear and\/or Hero/i.test(text) && /(?:destroy|return|choose|take control)[^.;]*Baku-Gear/i.test(text)) {
    const selected = choice("targetCardId", targetTiming, "card-in-play", "Choose a Baku-Gear");
    selected.cardTypes = ["Baku-Gear"];
    selected.owner = /your Baku-Gear/i.test(text) ? "controller" : targetOwner;
    selected.targetOwner = selected.owner;
    result.push(selected);
  }

  if (/copy the effect of an Action card that was discarded this turn/i.test(text)) {
  const selected = choice("targetCardId", targetTiming, "discarded-card-this-turn", "Choose an Action discarded this turn");
  selected.cardTypes = ["Action"];
  selected.owner = "any";
  selected.targetOwner = selected.owner;
  result.push(selected);
} else if (!negateMatch && /copy (?:the effect of )?an? Action card|copy an? Action card(?:'s|’s) effect/i.test(text)) {
  const selected = choice("targetEffectId", targetTiming, "batch-object", "Choose an Action effect to copy");
  selected.cardTypes = ["Action"];
  selected.objectKinds = ["card", "copy"];
  selected.owner = "any";
  selected.targetOwner = selected.owner;
  result.push(selected);
}

  if (/\bmakes?\s+an?\s+\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+attack\s+equal to the\s+\[Damage(?: Rating)?\]\s+of one of your Bakugan\b/i.test(text)) {
    const selected = choice("targetBakuganId", targetTiming, "chosen-bakugan", "Choose one of your Bakugan for the attack");
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    result.push(selected);
  } else if (cardId === "aa-50") {
    const enemy = choice("targetBakuganId", "announce", "chosen-bakugan", "Choose the enemy Bakugan");
    enemy.owner = "opponent";
    enemy.targetOwner = enemy.owner;
    const friendly = choice("secondaryTargetBakuganId", "announce", "chosen-bakugan", "Choose one of your Bakugan");
    friendly.owner = "controller";
    friendly.targetOwner = friendly.owner;
    result.push(enemy, friendly);
  } else if ((explicitBakuganTarget || fusionTarget) && !fusionTrigger && (cardId !== "aa-99" || defaultTiming === "resolve")) {
    const poisonStingEmpower = cardId === "sv-61" && /^\s*Empower\s*:/i.test(text);
    const selected = choice(
      poisonStingEmpower || (card.type === "Baku-Gear" && coreAttachmentTarget)
        ? "secondaryTargetBakuganId"
        : "targetBakuganId",
      targetTiming,
      "chosen-bakugan",
      "Choose a Bakugan",
    );
    selected.owner = /^Choose a Bakugan\. Your opponent chooses if it gets/i.test(text)
      ? "any"
      : /^At the start of the game,\s+a Bakugan gets/i.test(text)
      ? "controller"
      : /attach (?:this|(?:an?|one) (?:opposing )?Baku-Gear) (?:to|on) [^.;]*\bone of your\s+Bakugan/i.test(text)
      ? "controller"
      : targetOwner;
    selected.targetOwner = selected.owner;
    if (/^At the start of the game,\s+a Bakugan gets/i.test(text)) selected.visibility = "private";
    // Baku-Gear can be attached to a closed Bakugan. Only effects that
    // explicitly require an open Bakugan should narrow this target pool.
    if (/open Bakugan/i.test(text) || attachesCore || /attach .*Baku-Gear/i.test(text)) selected.openState = "open";
    if (/didn['’]?t open this turn|did not open this turn/i.test(text)) selected.notOpenedThisTurn = true;
    if (/another open Bakugan/i.test(text)) selected.excludeSourceBakugan = true;
    if (fusionTarget) {
      selected.fusionState = /turn\s+/i.test(text) ? "fused" : "unfused";
      selected.excludeSourceBakugan = selected.excludeSourceBakugan || /another Bakugan/i.test(text);
    }
    const faction = text.match(/(?:choose|give|to|target)\s+(?:a|an|one|another)?\s*\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+Bakugan/i)?.[1]
      ?? text.match(/\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+Bakugan\s+gets?/i)?.[1];
    if (faction) selected.factions = [faction as GameCard["faction"]];
    result.push(selected);
  }
  // An opposing Hero and/or Baku-Gear can be selected together, at most one of each.
  if (/choose an opponent['’]s Baku-Gear and\/or Hero/i.test(text)) {
    const selected = choice("targetCardIds", "resolve", "card-in-play", "Choose opposing Baku-Gear and/or Hero to Energize", false, "controller", "public");
    selected.owner = "opponent";
    selected.targetOwner = "opponent";
    selected.cardTypes = ["Baku-Gear", "Hero"];
    selected.minimum = 1;
    selected.maximum = 2;
    selected.maxPerCardType = 1;
    result.push(selected);
  }
  if (/choose a player/i.test(text)) result.push(choice("targetPlayerId", timing, "player", "Choose a player"));
  if (!/destroy all/i.test(text) && /destroy a hero|choose a hero|take control of a hero/i.test(text)) {
    const selected = choice("targetHeroId", targetTiming, "hero", "Choose a Hero");
    selected.owner = takeControlHero ? "opponent" : targetOwner;
    selected.targetOwner = selected.owner;
    selected.maximumCost = printedMaximum;
    result.push(selected);
  }
  if (!/destroy all/i.test(text) && /destroy an evo|choose an evo/i.test(text)) {
    const selected = choice("targetEvoId", targetTiming, "evo", "Choose an Evo");
    selected.owner = targetOwner;
    selected.targetOwner = selected.owner;
    selected.notPlayedThisTurn = /not played this turn/i.test(text);
    result.push(selected);
  }
  const energyDestruction = text.match(/\bdestroy\s+(an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:enemy\s+)?energy\b/i);
  if (!/destroy all/i.test(text) && (energyDestruction || /choose an energy/i.test(text))) {
    const selected = choice("targetEnergyIds", targetTiming, "energy-card", "Choose Energy");
    selected.owner = targetOwner;
    selected.targetOwner = selected.owner;
    const amount = numberValue(energyDestruction?.[1]);
    selected.minimum = cardId === "bb-97" ? 1 : amount;
    selected.maximum = cardId === "bb-97" ? 2 : amount;
    result.push(selected);
  }
  const unchargeChoice = text.match(/\buncharge\s+(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+Energy cards?\b/i);
  if (unchargeChoice) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const amount = words[unchargeChoice[1].toLowerCase()] ?? Math.max(1, Number(unchargeChoice[1]) || 1);
    const selected = choice("targetEnergyIds", "resolve", "energy-card", `Choose ${amount} charged Energy cards`);
    selected.owner = targetOwner;
    selected.targetOwner = selected.owner;
    selected.energyState = "charged";
    selected.minimum = amount;
    selected.maximum = amount;
    result.push(selected);
  }
  const rechargeChoice = text.match(/\brecharge\s+up to\s+(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+Energy cards?\b/i);
  if (rechargeChoice) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const amount = words[rechargeChoice[1].toLowerCase()] ?? Math.max(1, Number(rechargeChoice[1]) || 1);
    const selected = choice("targetEnergyIds", "resolve", "energy-card", `Choose up to ${amount} uncharged Energy cards`, true);
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    selected.energyState = "uncharged";
    selected.minimum = 0;
    selected.maximum = amount;
    result.push(selected);
  }

const swapsBakucore = /\bswap\b[^.]*BakuCores?/i.test(text) && /opposing Bakugan/i.test(text);
if (swapsBakucore) {
  const left = choice("coreCell", timing, "bakucore", "Choose a BakuCore to swap");
  left.owner = "controller";
  left.targetOwner = left.owner;
  left.attachmentState = "attached";
  left.attachedToBakugan = /this Bakugan(?:['’]s)?/i.test(text) ? "source-bakugan" : "controller-active";
  const right = choice("secondaryCoreCell", timing, "bakucore", "Choose the opposing BakuCore to swap");
  right.owner = "opponent";
  right.targetOwner = right.owner;
  right.attachmentState = "attached";
  right.attachedToBakugan = "opponent-active";
  result.push(left, right);
}
  if (!/\ball BakuCores?\b|remove all BakuCores?/i.test(text)
    && (attachesCore || /remove .*bakucore|choose a bakucore|turn a bakucore/i.test(text))) {
    const selected = choice(
      cardId === "sv-61" && /^\s*Empower\s*:/i.test(text) ? "secondaryCoreCell" : "coreCell",
      targetTiming,
      "bakucore",
      "Choose a BakuCore",
    );
    // Cores on the Field are shared game objects; words such as "your" in an
    // attachment effect qualify the Bakugan target, not ownership of the Core.
    selected.owner = attachesCore ? "any" : targetOwner;
    selected.targetOwner = selected.owner;
    selected.attachmentState = attachesCore || /turn .*face up/i.test(text)
      ? "unattached"
      : /remove|return .*field face down/i.test(text) ? "attached" : undefined;
    if (attachedCoreTypes.length) selected.coreTypes = attachedCoreTypes;
    result.push(selected);
  }
  if (/\bdestroy\s+any\s+card\s+in\s+play\b/i.test(text)) {
    const selected = choice("targetCardId", "resolve", "card-in-play", "Choose a card in play to destroy", /\bmay\b/i.test(text));
    selected.owner = "any";
    selected.targetOwner = "any";
    selected.includeEnergy = true;
    result.push(selected);
  }
  if (/choose a non-energy card in play/i.test(text)) {
    const selected = choice("targetCardId", targetTiming, "card-in-play", "Choose a non-Energy card in play");
    selected.owner = targetOwner;
    selected.targetOwner = selected.owner;
    result.push(selected);
  }
  if (/shuffle any number of cards from your hand into your deck/i.test(text)) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose cards to shuffle into your deck", true, "controller", "private");
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    selected.minimum = 0;
    selected.maximum = 99;
    result.push(selected);
  }
  if (/\bsacrifice\b|\bdiscards?\s+(?:a|an|one|two|three|any|up to|\d+)(?:\s+(?:Action|Evo|Flip|Hero|Character))?\s+cards?\b|\bdiscards?\s+cards?\s+from your hand\b/i.test(text)
    && !discardPaysPlayCost
    && !/choose a player to discard/i.test(text)
    && !(/if (?:you open|that Bakugan opens) on the Reroll/i.test(text) && /\bVictor\s*:/i.test(text))) {
    const optional = /up to|any number|may discard/i.test(text);
    const eachPlayerChooses = /\beach player\b|\ball players\b|\bboth players\b/i.test(text);
    const opponentOwnsZone = /opponent(?:'s|’s)\s+hand|opponent\s+(?:(?:may|must)\s+)?discards?/i.test(text);
    const opponentChooses = /(?:your\s+)?opponent\s+(?:(?:may|must)\s+)?discards?/i.test(text);
    const selected = choice(
      "discardCardIds",
      "resolve",
      "hand-card",
      /sacrifice/i.test(text) ? "Choose cards to sacrifice" : "Choose cards to discard",
      optional,
      eachPlayerChooses ? "each-player" : opponentChooses ? "opponent" : "controller",
      "private",
    );
    selected.owner = eachPlayerChooses ? "chooser" : opponentOwnsZone ? "opponent" : "controller";
    selected.targetOwner = selected.owner;
    const typedDiscard = text.match(/\bdiscards?\s+(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(Action|Evo|Flip|Hero|Character)\s+cards?/i);
    if (typedDiscard) {
      const normalizedType = `${typedDiscard[1][0].toUpperCase()}${typedDiscard[1].slice(1).toLowerCase()}` as GameCard["type"];
      selected.cardTypes = [normalizedType];
    }
    const printedAmount = text.match(/\bdiscards?\s+(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)(?:\s+(?:Action|Evo|Flip|Hero|Character))?\s+cards?/i)?.[1];
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const amount = printedAmount ? words[printedAmount.toLowerCase()] ?? Number(printedAmount) : 1;
    selected.minimum = optional ? 0 : amount;
    selected.maximum = /any number/i.test(text) ? 99 : Math.max(1, amount);
    result.push(selected);
  }
  const shuffleFromDiscard=text.match(/\bshuffle\s+(a|an|one|two|three|\d+)\s+cards?\s+from your discard pile into your deck/i);
  if(shuffleFromDiscard){const amount=({a:1,an:1,one:1,two:2,three:3} as Record<string,number>)[shuffleFromDiscard[1].toLowerCase()]??Number(shuffleFromDiscard[1]);result.push({...choice("discardCardIds","resolve","discard-card","Choose cards to shuffle into deck",false,"controller","private"),owner:"controller",minimum:amount,maximum:amount});}
  if (discardGearRecovery) {
    const selected = choice("discardCardIds", "resolve", "discard-card", "Choose a Baku-Gear to return", /\bmay\b/i.test(text), "controller", "private");
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.cardType = "Baku-Gear";
    result.push(selected);
  }
  const energizeFromDiscard = text.match(/\benergize\s+(?:(a|an|one|two|three|\d+)\s+)?cards?\s+(?:in|from)\s+(?:your|their)\s+discard\s+pile\b/i);
  if (energizeFromDiscard) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const printed = energizeFromDiscard[1]?.toLowerCase();
    const amount = printed ? words[printed] ?? Math.max(1, Number(printed) || 1) : 1;
    const selected = choice("discardCardIds", "resolve", "discard-card", `Choose ${amount} discard-pile card${amount === 1 ? "" : "s"} to Energize`, false, "controller", "private");
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.minimum = amount;
    selected.maximum = amount;
    result.push(selected);
  }
  const optionalSelfHand = text.match(/\bEnergize this and up to (one|two|three|\d+) cards? in your hand\b/i);
  if (optionalSelfHand) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3 };
    const maximum = words[optionalSelfHand[1].toLowerCase()] ?? Number(optionalSelfHand[1]);
    const selected = choice("handCardIds", "resolve", "hand-card", `Choose up to ${maximum} hand card${maximum === 1 ? "" : "s"} to Energize`, true, "controller", "private");
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.minimum = 0;
    selected.maximum = maximum;
    result.push(selected);
  }
  const energizeFromHand = text.match(/\benergize\s+(?:(a|an|one|two|three|\d+)\s+)?cards?\s+(?:(?:uncharged|charged)\s+)?(?:in|from)\s+(?:your|their)\s+hand\b/i);
  let directOptionalSelection = false;
  if (energizeFromHand) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const printed = energizeFromHand[1]?.toLowerCase();
    const amount = printed ? words[printed] ?? Math.max(1, Number(printed) || 1) : 1;
    const opponentChooses = /\byour opponent may Energize\b/i.test(text);
    const eachPlayerChooses = /\beach player may Energize\b/i.test(text);
    // Sequential "Then you may..." and "Then each player may..." already
    // provide a zero-or-one selection. Other optional Energize cards retain
    // their established yes/no confirmation.
    directOptionalSelection = /^Then\s+(?:you|each player)\s+may\s+Energize\b/i.test(text.trim()) || cardId === "ff-33";
    const selected = choice(
      "handCardIds",
      "resolve",
      "hand-card",
      `Choose ${amount === 1 ? "a card" : `${amount} cards`} to Energize`,
      directOptionalSelection,
      opponentChooses ? "opponent" : eachPlayerChooses ? "each-player" : "controller",
      "private",
    );
    selected.owner = eachPlayerChooses ? "chooser" : "controller";
    selected.targetOwner = selected.owner;
    selected.minimum = directOptionalSelection ? 0 : amount;
    selected.maximum = amount;
    result.push(selected);
  }
  if (/Energize any number of cards in your hand/i.test(text)) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose any number of cards to Energize", true, "controller", "private");
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.minimum = 0;
    selected.maximum = 99;
    result.push(selected);
  }
  const keepEnergy = text.match(/both players must destroy all but (one|two|three|four|five|\d+) Energy cards they have/i);
  if (keepEnergy) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const amount = words[keepEnergy[1].toLowerCase()] ?? Number(keepEnergy[1]);
    const selected = choice("targetEnergyIds", "resolve", "energy-card", `Choose ${amount} Energy cards to keep`, false, "each-player", "secret-until-reveal");
    selected.owner = "chooser";
    selected.targetOwner = "chooser";
    selected.minimum = amount;
    selected.maximum = amount;
    selected.onlyIfAvailableMoreThan = amount;
    result.push(selected);
  }
  if (/search your deck/i.test(text)) result.push(choice("deckCardId", timing, "deck-card", "Choose a card from your deck", false, "controller", "private"));
  if (/top .*cards?.*any order/i.test(text)) result.push(choice("orderedCardIds", timing, "deck-card", "Order the revealed cards", false, "controller", "private"));
  const persistentFreePermission = /for the rest of the turn,\s*both players may play Evo cards from their hand for free/i.test(text);
  if (/play a \[Dual\] Baku-Gear for free/i.test(text)) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose a Dual Wield Baku-Gear to play", false, "controller", "private");
    selected.cardType = "Baku-Gear";
    selected.cardMechanic = "Dual Wield";
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.playForFree = true;
    result.push(selected);
  }
  const freeFactionPlay = text.match(/play\s+an?\s+\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s+card(?:\s+(?:with cost|that costs?)\s+(\d+)\s+\[Energy\]\s+or less)?\s+for free/i);
  if (freeFactionPlay) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose a card to play", false, "controller", "private");
    selected.factions = [freeFactionPlay[1] as GameCard["faction"]];
    if (freeFactionPlay[2]) selected.maximumCost = Number(freeFactionPlay[2]);
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    selected.playForFree = true;
    result.push(selected);
  }
  const namedFreePlay = !freeFactionPlay
    ? text.match(/play\s+\[([A-Za-z]+)\]\s+([A-Za-z][A-Za-z0-9'’ -]*?)\s+for free/i)
    : null;
  if (namedFreePlay) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose the named card to play", false, "controller", "private");
    selected.cardName = `${namedFreePlay[1]} ${namedFreePlay[2].trim()}`;
    selected.owner = "controller";
    selected.targetOwner = selected.owner;
    selected.playForFree = true;
    result.push(selected);
  }
  if (/play a Rapid Fire in your discard pile for free/i.test(text)) {
    const selected = choice("discardCardIds", "resolve", "discard-card", "Choose a Rapid Fire card from your discard pile", false, "controller", "private");
    selected.cardMechanic = "Rapid Fire";
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.playForFree = true;
    result.push(selected);
  }
  const chosenOpponentAction = /look at your opponent(?:'s|’s) hand and choose an Action card/i.test(text);
  if (chosenOpponentAction) {
    const selected = choice("handCardIds", "resolve", "hand-card", "Choose an Action card from your opponent's hand", false, "controller", "private");
    selected.cardType = "Action";
    selected.owner = "opponent";
    selected.targetOwner = selected.owner;
    result.push(selected);
  }
  const freeHandPlay = text.match(/play\s+(?:an?|the|any|another)?\s*(Action|Hero|Evo|non-Flip|card)(?:\s+cards?)?(?:\s+from\s+(?:your\s+)?hand|\s+from\s+it|\s+revealed this way)?(?:\s+(?:that costs?|with cost)\s+(\d+)\s+\[Energy\]\s+or less)?\s+for free|play that Bakugan(?:'s|’s) Evo card for free/i);
  if (freeHandPlay && !persistentFreePermission && !freeFactionPlay && !namedFreePlay) {
    const revealed = /revealed this way/i.test(text);
    const selected = choice(revealed ? "deckCardId" : "handCardIds", "resolve", revealed ? "deck-card" : "hand-card", "Choose a card to play", false, "controller", "private");
    if (/that Bakugan(?:'s|’s) Evo/i.test(text)) selected.cardType = "Evo";
    else if (freeHandPlay[1] && !/^(?:card|non-Flip)$/i.test(freeHandPlay[1])) selected.cardType = freeHandPlay[1] as GameCard["type"];
    if (freeHandPlay[2]) selected.maximumCost = Number(freeHandPlay[2]);
    if (/^non-Flip$/i.test(freeHandPlay[1] ?? "")) selected.excludedCardTypes = ["Flip", "Flip Hero"];
    if (revealed) selected.revealedOnly = true;
    selected.owner = /from it|opponent(?:'s|’s) hand|opponent(?:'s|’s) discard pile/i.test(text) ? "opponent" : "controller";
    selected.targetOwner = selected.owner;
    selected.playForFree = true;
    result.push(selected);
  }
  const paidHandPlay = text.match(/play\s+an?\s+(Action|Hero|Evo)\s+card\s+that costs?\s+(\d+)\s+\[Energy\]\s+or less(?!\s+for free)/i);
  if (paidHandPlay) {
    const selected = choice("handCardIds", "resolve", "hand-card", `Choose a ${paidHandPlay[1]} card to play`, true, "controller", "private");
    selected.cardType = paidHandPlay[1] as GameCard["type"];
    selected.maximumCost = Number(paidHandPlay[2]);
    selected.owner = "controller";
    selected.targetOwner = "controller";
    selected.minimum = 0;
    selected.maximum = 1;
    result.push(selected);
  }
  if (/your opponent chooses if it gets/i.test(text)) result.push(choice("mode", "resolve", "mode", "Choose a bonus", false, "opponent"));
  else if (/Battle Mastery:.*Choose one|choose one of the following/i.test(text)) result.push(choice("mode", timing, "mode", "Choose a Battle Mastery mode"));
  else if (/\bChoose one\s*:/i.test(text)) result.push(choice("mode", targetTiming, "mode", "Choose one effect"));
  else if (/For each \[Energy\] used, give a Bakugan \+\d+ \[B\] or \+\d+ \[Damage Rating\]/i.test(text)) result.push(choice("mode", "resolve", "mode", "Choose a scaling bonus"));
  if (card.cost === "X" || /choose (?:a value for )?x/i.test(text)) result.push(choice("xValue", "pay", "number", "Choose X"));
  if ((/\bmay\b/i.test(text) || /\byou can play\b/i.test(text))
    && !/you may Empower the next card you play(?: this turn)? for free/i.test(text)
    && !persistentFreePermission
    && !/for the rest of this turn, you may play Baku-Gear cards for free/i.test(text)
    // The ongoing extra Energize allowance is a static Hero permission, not an
    // optional enter-play effect requesting a yes/no confirmation.
    && !/\bmay Energize an additional card from your hand each turn\b/i.test(text)
    && !/may discard|may recharge up to/i.test(text)
    // Optional selection of a card to Energize already offers a zero-card skip.
    // Do not add a second required confirmation to the same resolution prompt.
    && !(energizeFromHand && directOptionalSelection)
    && !discardGearRecovery
    && !/\bSync:/i.test(text)
    && !/^Empower\s*:/i.test(text)
    && !syncChoice) {
    const optionalChooser = /\beach player may\b/i.test(text)
      ? "each-player" as const
      : /\byour opponent may\b/i.test(text) ? "opponent" as const : "controller" as const;
    const paidAmount = Number(text.match(/\bpay\s+(\d+)\s+\[Energy\]/i)?.[1] ?? Number.NaN);
    const confirmation = choice(
      "confirmed",
      "resolve",
      "mode",
      Number.isFinite(paidAmount) ? `Pay ${paidAmount} Energy?` : optionalEffectLabel(text),
      false,
      optionalChooser,
    );
    if (Number.isFinite(paidAmount)) {
      confirmation.options = [
        { id: "yes", label: `Pay ${paidAmount} Energy` },
        { id: "no", label: "Skip" },
      ];
    }
    result.push(confirmation);
  }
  if (defaultTiming === "announce" && /\bEmpower\s*:/i.test(card.effect)) {
    const empower = choice("empower", "pay", "mode", "Use Empower?", false, "controller", "public");
    empower.options = [
      { id: "yes", label: "Empower (pay the additional Energy cost)" },
      { id: "no", label: "Do not Empower" },
    ];
    result.push(empower);
  }
  return result.filter((item, index, values) => values.findIndex((candidate) => candidate.id === item.id && candidate.timing === item.timing) === index);
}

function reductionAmountFor(text: string, amount: number): import("./values").NumberValue {
  if (/for each card you (?:have )?played this turn/i.test(text)) return { kind: "product", factors: [amount, { kind: "count", source: "cards-played", owner: "controller" }] };
  if (/for each BakuCore that your Bakugan hold/i.test(text)) return { kind: "product", factors: [amount, { kind: "count", source: "held-bakucore", owner: "controller" }] };
  if (/for each Baku-Gear attached to\s+(?:this|your)/i.test(text)) return {
    kind: "product",
    factors: [amount, {
      kind: "property",
      subject: { kind: "bakugan", selector: "source" },
      property: "baku-gear-count",
    }],
  };
  return amount;
}

function costModifiersFor(card: GameCard): CostEffect[] {
  const result: CostEffect[] = [];
  const text = card.effect;
  const selfPlayCostDuration = /\bTrifecta:/i.test(text) ? "instant" as const : durationFor(text);
  const discardForFree = text.match(/(?:Sacrifice\s*[-:]\s*)?You may discard (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) cards? to play this for free/i);
  if (discardForFree) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const amount = words[discardForFree[1].toLowerCase()] ?? Math.max(1, Number(discardForFree[1]) || 1);
    result.push({
      kind: "cost-alternative",
      id: `${ruleCardId(card)}:discard-for-free`,
      label: `Sacrifice — discard ${amount} card${amount === 1 ? "" : "s"}`,
      setsBaseFree: true,
      components: [{ kind: "cost-discard", amount, choiceId: "discardCardIds" }],
    });
  }

  // A card's own play-cost adjustment must explicitly name "this". Static
  // reducers such as Shun, Lightning, and Strata target cards played later and
  // are evaluated from their active Hero source by the cost calculator.
  for (const match of text.matchAll(/\bthis\s+costs?\s+(\d+)\s+\[Energy\]\s+less(?:\s+to\s+(?:play|use))?(?:\s+for\s+each\s+[^.]+)?/gi)) {
    result.push({
      kind: "cost-reduce",
      amount: reductionAmountFor(match[0], Number(match[1])),
      duration: "instant",
      condition: conditionFor(text),
      appliesTo: "self",
    });
  }

  const controlledCardReduction = text.match(/\b(?:your\s+)?(Action|Hero|Flip)\s+cards?\s+cost(?:\s+you)?\s+(\d+)\s+\[Energy\]\s+less\b/i);
  if (controlledCardReduction) {
    result.push({
      kind: "cost-reduce",
      amount: Number(controlledCardReduction[2]),
      duration: "while-source-active",
      cardType: controlledCardReduction[1] as GameCard["type"],
      appliesTo: "controller",
    });
  }
  const controlledEvoReduction = text.match(/\bEvos?\s+cost(?:\s+you)?\s+(\d+)\s+\[Energy\]\s+less\b/i);
  if (controlledEvoReduction) {
    result.push({
      kind: "cost-reduce",
      amount: Number(controlledEvoReduction[1]),
      duration: "while-source-active",
      cardType: "Evo",
      appliesTo: "controller",
    });
  }

  const rapidFireCondition = (operator: ">=" | "==", right: number): RuleCondition => ({
    kind: "expression",
    expression: {
      kind: "compare-number",
      left: { kind: "count", source: "cards-played-with-mechanic", owner: "controller", mechanic: "Rapid Fire" },
      operator,
      right,
    },
  });
  if (/\bRapid Fire:\s*The second Rapid Fire card you play this turn\s+(?:is|can be) free|\bRapid Fire:\s*The second Rapid Fire card you play this turn for free/i.test(text)) {
    result.push({
      kind: "cost-free",
      duration: "turn",
      cardMechanic: "Rapid Fire",
      condition: rapidFireCondition("==", 1),
    });
  }
  if (/\b(?:Rapid Fire:\s*)?The third Rapid Fire card you play (?:each turn|this turn)\s+(?:is|can be) free|\b(?:Rapid Fire:\s*)?The third Rapid Fire card you play (?:each turn|this turn) for free/i.test(text)) {
    result.push({
      kind: "cost-free",
      duration: "turn",
      cardMechanic: "Rapid Fire",
      condition: rapidFireCondition("==", 2),
    });
  }

  // Self-free text is a payment rule only when its compiled instruction is
  // ordinary. Triggered clauses such as Howling Shell Bomb and Hyper Howlkor
  // grant a separate effect-originated play and must never become a normal
  // zero-Energy payment mode.
  const paymentSelfFreeInstructions = splitInstructions(card, text).filter((instruction) => (
    /play this(?: card)? for free|this is free/i.test(instruction.sourceText)
    && !instruction.effects.some((effect) => effect.kind === "trigger")
  ));
  // The compiled instruction decides whether this wording is a payment rule
  // at all. Once it is, preserve the existing raw-text payment semantics so
  // ordinary cards keep exactly the same alternative/free mode and condition.
  const hasPaymentSelfFree = paymentSelfFreeInstructions.length > 0;
  const optionalSelfFree = hasPaymentSelfFree
    && !discardForFree
    && /you may play this(?: card)? for free/i.test(text);
  if (optionalSelfFree) {
    result.push({
      kind: "cost-alternative",
      id: `${ruleCardId(card)}:self-free`,
      label: "Play for free",
      setsBaseFree: true,
      components: [],
      condition: conditionFor(text),
    });
  } else if (hasPaymentSelfFree && !discardForFree && /play this for free|this is free/i.test(text)) {
    result.push({ kind: "cost-free", duration: selfPlayCostDuration, condition: conditionFor(text) });
  }
  if (ruleCardId(card) === "aa-112") {
    result.push({ kind: "cost-alternative", id: "aa-112:discard-two", label: "Discard two cards instead of paying the printed Energy cost", setsBaseFree: true, components: [{ kind: "cost-discard", amount: 2, choiceId: "discardCardIds" }] });
  }
  return result;
}

function evoIdentities(card: GameCard): RulesCardId[] {
  if (card.type !== "Evo") return [];
  // Explicit version-level relationships, including ordinary/Epic alternatives
  // and fused Character faces. Cancelled Evos yield no legal target.
  return [...evoCharacterTargets(ruleCardId(card))] as RulesCardId[];
}

function flipInspectionCostText(card: GameCard) {
  if (!["Flip", "Flip Hero"].includes(card.type)) return undefined;
  const match = card.effect.match(/^When this is flipped,\s*Scrounge:\s*Look at the top card of your\s+deck\.\s*If it is a non-(Action|Hero|Evo|Flip|Baku-Gear|Geogan) card,\s*you may reveal it to make this cost\s+(\d+)\s*\[Energy\] less to play\.\s*([\s\S]+)$/i);
  if (!match) return undefined;
  const excludedType = (["Action","Hero","Evo","Flip","Baku-Gear","Geogan"] as const).find(type => type.toLowerCase() === match[1].toLowerCase())!;
  return { excludedType, amount: Number(match[2]), spellText: match[3].trim() };
}

function inspectionViewer(): ChoiceSpec {
  return {id:"orderedCardIds",timing:"resolve",selector:"deck-card",label:"Inspect the top card",chooser:"controller",visibility:"private",minimum:0,maximum:1,owner:"controller",deckScope:{kind:"top",count:1},deckInteraction:"look",viewerOnly:true};
}

function inspectionConfirmation(label: string, yes = "Reveal", no = "Decline"): ChoiceSpec {
  return {...choice("confirmed","resolve","mode",label,false,"controller","private"), options:[{id:"yes",label:yes},{id:"no",label:no}]};
}

function inspectionReactionInstruction(card: GameCard, id: string): RuleInstruction {
  const effects: RuleAction[] = [{kind:"inspection-reaction"}];
  return {id, sourceText:"Then you may reveal an inspected card for its inspection reaction.", condition:{kind:"inspection-reaction"}, effects, actions:effects,
    choices:[inspectionViewer(),inspectionConfirmation("Use inspection reaction?"),{...choice("targetBakuganId","resolve","chosen-bakugan","Choose a combatant for the inspection reaction",false,"controller","private"),owner:"any"}], independentChoices:true};
}

export function playDefinitionForCard(card: GameCard): CardPlayDefinition {
  const prePayment = flipInspectionCostText(card);
  // Inspection choices and its discount belong to the revealed-card window,
  // not announcement or a cost modifier that could apply without inspection.
  if (prePayment) card = {...card,effect:prePayment.spellText};
  if (card.type === "Geogan") return {choices:[],costModifiers:costModifiersFor(card),evolvesFrom:[],sourceZones:/play this from your discard pile as though it were in your hand/i.test(card.effect)?["hand","discard"]:["hand"]};
  // Quoted abilities are granted to the permanent; their optional choices do
  // not belong to the card's enter-play announcement.
  const announcementText = card.effect.replace(/\bStoke\s*:[\s\S]*$/i,"").replace(/["“]Victor\s*:[\s\S]*?["”]/gi, "");
  const cardId = ruleCardId(card);
  // Poison Sting has two independent BakuCore operations. Parsing its full
  // text as one announcement lets the Empower "attach from the Field" clause
  // turn the base enemy-core removal into an unattached-field-core choice.
  // Compile the mandatory removal separately; Empower keeps only its pay-time
  // mode here and stages its own attachment choices during resolution.
  const choices = cardId === "sv-61"
    ? [
      ...choicesForText(
        card,
        announcementText.split(/\bEmpower\s*:/i)[0].trim(),
        "announce",
      ).filter((candidate) => candidate.id !== "empower"),
      ...choicesForText(card, announcementText, "announce")
        .filter((candidate) => candidate.id === "empower"),
    ]
    : choicesForText(card, announcementText, "announce")
      // Calloway's Bakugan bonus is chosen when the second Energize event
      // triggers, not when the Hero is initially played.
      .filter((selected) => cardId !== "sv-103" || selected.id !== "targetBakuganId");
  // A player choice after a Draw is a resolution decision, not an
  // announcement requirement. This also matters for damage-revealed Flips,
  // whose play pipeline does stage announcement choices before the Batch.
  if (/\[Draw\]\s*\d+\s*(?:&\s*|\s+)choose a player to discard\b/i.test(announcementText)) {
    for (const selected of choices) {
      if (selected.id === "targetPlayerId" && selected.timing === "announce") selected.timing = "resolve";
    }
  }
  if (card.type === "Baku-Gear") {
    let target = choices.find((candidate) => candidate.id === "targetBakuganId");
    if (!target) {
      target = choice("targetBakuganId", "announce", "chosen-bakugan", "Choose a Bakugan for this Baku-Gear");
      choices.push(target);
    }
    target.owner = "controller";
    target.targetOwner = "controller";
    // The base Baku-Gear attachment rule allows either an open or closed
    // Bakugan. Keep any explicit open-state restriction parsed above.
    const faction = card.effect.match(/only play this on an? \[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\] Bakugan/i)?.[1];
    if (faction) target.factions = [faction as GameCard["faction"]];
  }
  // A later trigger on the same card must not move a When-you-play target
  // from announcement to resolution. Parse each When-you-play clause in
  // isolation and merge its announcement selections into the card play.
  for (const match of card.effect.matchAll(/when you play this[\s\S]*?(?=\b(?:when this opens|Victor|Underdog|at (?:the )?end of (?:your |the )?turn)\s*[-:]|$)/gi)) {
    for (const selected of choicesForText(card, match[0], "announce").filter((choice) => choice.timing === "announce")) {
      if (!choices.some((choice) => choice.id === selected.id && choice.timing === selected.timing)) choices.push(selected);
    }
  }
  // The target cards and opponent's mode decision exist only after this
  // Action is placed on the Batch. Never solicit either from its controller
  // during card-play announcement (or Dan Kouzo's free-play declaration).
  const finalChoices = /\[Scan\]|\bScrounge\s*:|\bInspire\s*:|destroy a Hero or Baku-Gear that costs|remove all BakuCores attached to a Bakugan|when you play an Action card, give a Bakugan/i.test(card.effect) ? choices.filter(c=>c.timing==="pay"||c.id==="xValue") : /^Your opponent may have this make\b[\s\S]*\bIf not,\s*they must destroy\b/i.test(announcementText)
    ? choices.filter((selected) => selected.id !== "targetEnergyIds" && selected.id !== "confirmed" && selected.id !== "mode")
    : choices;
  if(/\bStoke\s*:/i.test(card.effect)){const stoke=choice("stoke","pay","mode","Use Stoke?",false,"controller","public");stoke.options=[{id:"yes",label:"Stoke"},{id:"no",label:"Without Stoke"}];finalChoices.push(stoke);}
  return {
    choices: finalChoices,
    costModifiers: costModifiersFor(card),
    evolvesFrom: evoIdentities(card),
    sourceZones: card.type === "Flip" || card.type === "Flip Hero"
      ? ["damage-reveal"]
      : /play this from your discard pile as though it were in your hand/i.test(card.effect)
        ? ["hand", "discard"]
        : ["hand"],
  };
}

function cardEntryInstruction(card: GameCard, trigger: RuleInstruction): RuleInstruction {
  const sourceText = trigger.sourceText.split(/[,;:]/, 1)[0]?.trim() || trigger.sourceText;
  const effects: RuleAction[] = [{ kind: "sequence", effects: [] }];
  return {
    id: `${ruleCardId(card)}:enter-play`,
    condition: { kind: "always" },
    effects,
    actions: effects,
    choices: [],
    sourceText,
  };
}


/** Preserve independent inspection windows, reaction timing and keyword conditions.
 * Uses the same typed choices and execution cursor as all other card abilities. */
function laterInstructions(card:GameCard):RuleInstruction[] {
  let printed=card.effect.replace(/\bStoke\s*:[\s\S]*$/i,"");
  // Top-deck reactions are not effects of announcing or playing the card.
  printed=printed.replace(/\s*If a \[Scan\] or Scrounge effect allows you to look at this card[\s\S]*$/i,"").trim();
  const inspire=printed.match(/\bInspire:\s*If you have drawn an extra card this turn,\s*([\s\S]*)/i);
  if(inspire)printed=printed.slice(0,inspire.index).trim();
  const scrounge=printed.match(/\bScrounge:\s*Look at the top card of your\s+deck\.\s*If ([\s\S]*)/i);
  if(scrounge)printed=printed.slice(0,scrounge.index).trim();
  const result:RuleInstruction[]=[];
  const add=(sourceText:string,actions:RuleAction[],choices:ChoiceSpec[]=[],condition:RuleCondition={kind:"always"},independentChoices=false)=>{
    result.push({id:ruleCardId(card)+":later:"+result.length,sourceText,condition,effects:actions,actions,choices,independentChoices});
  };
  const topViewer=inspectionViewer;
  const confirm=inspectionConfirmation;
  const reaction=()=>result.push(inspectionReactionInstruction(card,ruleCardId(card)+":later:"+result.length));
  const clean=(t:string)=>t.trim().replace(/^[&,.;]+\s*|\s*[&,;]+$/g,"").replace(/\s+and\s*$/i,"").trim();
  const pieces=printed.split(/\[Scan\]/i);
  for(let n=0;n<pieces.length;n++){
    const text=clean(pieces[n]);
    if(text){
      const instructions=splitInstructions(card,text);
      for(const instruction of instructions){
        // Keep subsequent scan clauses with a preceding victor/open trigger.
        if(n>0)instruction.sourceText="Then "+instruction.sourceText;
        result.push({...instruction,id:ruleCardId(card)+":later:"+result.length});
      }
    }
    if(n<pieces.length-1){
      reaction();
      add("Then Scan: leave the inspected card on top or put it on the bottom.",[{kind:"scan-bottom"}],[topViewer(),{...choice("mode","resolve","mode","Where should this card go?"),options:[{id:"top",label:"Leave on top"},{id:"bottom",label:"Put on bottom"}]}],{kind:"deck-top-matches"},true);
    }
  }
  if(inspire&&!/this costs/i.test(inspire[1])){
    const reward=parseAtomicEffects(card,inspire[1]);
    if(/instead/i.test(inspire[1])){
      for(const action of reward)if(action.kind==="modify-stat"){
        const instruction=result.find(i=>i.effects.some(a=>a.kind==="modify-stat"&&a.stat===action.stat));
        if(instruction){
          instruction.effects=instruction.effects.map(a=>a.kind==="modify-stat"&&a.stat===action.stat?{kind:"conditional",condition:{kind:"extra-draw",minimum:1},whenTrue:[action],whenFalse:[a]}:a);
          instruction.actions=instruction.effects;
        }
      }
    }else add("Inspire: "+inspire[1],reward,[],{kind:"extra-draw",minimum:1});
  }
  if(scrounge){
    if(/When this is flipped/i.test(card.effect)){
      add("Scrounge before payment requires a damage-reveal decision.",[{kind:"unsupported",code:"PRE_PAYMENT_INSPECTION",text:scrounge[0]}]);
    }else{
      const body=scrounge[1];
      const faction=body.match(/^it is \[(Aquos|Darkus|Haos|Pyrus|Ventus|Aurelus)\]/i)?.[1] as GameCard["faction"]|undefined;
      const minimum=body.match(/^it costs (\d+) \[Energy\]\s+or more/i)?.[1];
      const excluded=/^it is a non-Action card/i.test(body)?"Action" as const:undefined;
      const rewardText=body.replace(/^[\s\S]*?you may reveal it(?:\s+for|\s+to|\s+and)?\s*/i,"");
      let rewards:RuleAction[]=/draw it/i.test(rewardText)?[{kind:"draw",amount:1,playerScope:"controller"}]:parseAtomicEffects(card,rewardText);
      if(/instead/i.test(rewardText))rewards=rewards.map(a=>{
        if(a.kind!=="modify-stat"||typeof a.amount!=="number")return a;
        const base=result.flatMap(i=>i.effects).find(i=>i.kind==="modify-stat"&&i.stat===a.stat) as Extract<RuleAction,{kind:"modify-stat"}>|undefined;
        return {...a,amount:a.amount-(typeof base?.amount==="number"?base.amount:0)};
      });
      reaction();
      add("Then you may reveal the inspected card for the Scrounge reward.",[{kind:"reveal",object:"deck-top",amount:1},...rewards],[topViewer(),confirm("Use Scrounge?")],{kind:"deck-top-matches",faction,minimumCost:minimum?Number(minimum):undefined,excludedType:excluded},true);
    }
  }
  if(!result.length)add("Inspection reaction or persistent permission",[{kind:"sequence",effects:[]}]);
  return result;
}

export function abilityDefinitionsForCard(card: GameCard): AbilityDefinition[] {
  const prePayment = flipInspectionCostText(card);
  if (prePayment) {
    const id = ruleCardId(card);
    const effects: RuleAction[] = [{kind:"reduce-revealed-flip-cost", amount:prePayment.amount, excludedType:prePayment.excludedType}];
    return [
      {id:id+":spell",kind:"spell",instructions:splitInstructions(card,prePayment.spellText)},
      {id:id+":pre-payment",kind:"pre-payment",instructions:[
        inspectionReactionInstruction(card,id+":pre-payment:reaction"),
        {id:id+":pre-payment:discount",sourceText:"Then you may reveal the inspected card to reduce the cost of this Flip.",
          condition:{kind:"deck-top-matches"}, effects, actions:effects, independentChoices:true,
          choices:[inspectionViewer(),inspectionConfirmation("Reduce the cost of this Flip?", "Reveal for −"+prePayment.amount+" Energy", "Continue without reduction")]},
      ]},
    ];
  }
  const normalizedText = card.effect.replace(/\s+/g, " ").trim();
  // A turn-count threshold can grant a continuous team bonus and a discrete
  // draw. Keep the bonus source-active and register only the draw as a trigger.
  const thresholdTeamDraw = card.type === "Hero" && normalizedText.match(
    /^(If you play (?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) or more cards (?:this turn|in the same turn)),\s*(\+\d+ \[B\] to your Bakugan)\s+and\s+(\[Draw\]\s+\d+)\.(?:\s+Instabrawl\s*:\s*For\s+\d+\s+\[Energy\]\s*\([^)]*\)\.?)?$/i,
  );
  if (thresholdTeamDraw) {
    const [, predicate, bonus, draw] = thresholdTeamDraw;
    const condition = conditionFor(predicate);
    const staticInstructions = splitInstructions(card, bonus + ".").map(instruction => ({
      ...instruction,
      condition,
      sourceText: predicate + ", " + bonus + ".",
    }));
    const drawInstructions = splitInstructions(card, draw + ".").map(instruction => ({
      ...instruction,
      id: instruction.id + ":threshold-draw",
      condition,
      sourceText: predicate + ", " + draw + ".",
    }));
    return [
      { id: ruleCardId(card) + ":static", kind: "static", instructions: staticInstructions },
      {
        id: ruleCardId(card) + ":threshold-draw",
        kind: "triggered",
        trigger: {
          event: "CARD_PLAYED",
          relationship: "controller",
          interveningCondition: condition,
          limit: { kind: "once-per-turn", key: "card-play-threshold-draw" },
        },
        instructions: drawInstructions,
      },
    ];
  }
  const grantedVictor = normalizedText.match(
    /^(If you play cards from (?:no|a|an|one|two|three|four|five|six|\d+) different Factions in the same turn),\s*(this gets [\s\S]+?)\s+and\s+["“]Victor\s*:\s*([\s\S]+?)["”]\.?$/i,
  );
  if (grantedVictor) {
    const conditionText = grantedVictor[1];
    const staticText = `${conditionText}, ${grantedVictor[2].replace(/[,.]\s*$/, "")}.`;
    const victorText = `Victor: ${grantedVictor[3].replace(/[,.]\s*$/, "")}.`;
    const staticInstructions = splitInstructions(card, staticText);
    const victorInstructions = splitInstructions(card, victorText);
    const condition = conditionFor(conditionText);
    const trigger = victorInstructions[0]?.effects.find(
      (effect): effect is Extract<RuleAction, { kind: "trigger" }> => effect.kind === "trigger",
    );
    if (trigger) trigger.definition.interveningCondition = condition;
    return [
      { id: `${ruleCardId(card)}:spell`, kind: "spell", instructions: staticInstructions },
      {
        id: `${ruleCardId(card)}:trigger:1`,
        kind: "triggered",
        trigger: trigger?.definition,
        instructions: victorInstructions,
      },
    ];
  }
  const instructions = /\[Scan\]|\bScrounge\s*:|\bInspire\s*:/i.test(card.effect) ? laterInstructions(card) : splitInstructions(card, card.effect.replace(/\bStoke\s*:[\s\S]*$/i,""));
  const triggered: RuleInstruction[][] = [];
  const ordinary: RuleInstruction[] = [];
  let activeTrigger: RuleInstruction[] | undefined;
  for (const instruction of instructions) {
    if(/remove all BakuCores attached to a Bakugan/i.test(instruction.sourceText)){
      instruction.effects=instruction.effects.map(a=>a.kind==="move"&&a.object==="bakucore"?{...a,targetChoiceId:"secondaryTargetBakuganId"}:a);
      instruction.actions=instruction.effects;
      instruction.choices.push({...choice("secondaryTargetBakuganId","resolve","chosen-bakugan","Choose the combatant whose BakuCores are removed"),owner:"any"});
    }
    if(/destroy a Hero or Baku-Gear that costs (\d+) \[Energy\] or less/i.test(instruction.sourceText)){
      const maximumCost=Number(instruction.sourceText.match(/costs (\d+) \[Energy\]/i)?.[1]);
      instruction.effects=[{kind:"move",verb:"destroy",object:"card",amount:1}];
      instruction.actions=instruction.effects;
      instruction.choices=[{...choice("targetCardId","resolve","card-in-play","Choose a Hero or Baku-Gear"),cardTypes:["Hero","Baku-Gear"],maximumCost,owner:"any"}];
    }
    const startsTrigger = instruction.condition.kind !== "reroll-opened"
      && instruction.effects.some((effect) => effect.kind === "trigger");
    if (startsTrigger) {
      activeTrigger = [instruction];
      triggered.push(activeTrigger);
      continue;
    }
    // Sentence splitting must not turn a follow-up clause into an enter-play
    // spell. These phrases refer to information or an action created by the
    // preceding trigger and therefore share that trigger's event timing.
    const fusionContinuation = /^(?:If\s+(?:Heads|Tails)\b|Then\s+if\s+that\s+player\s+has\s+no\s+cards\s+in\s+their\s+hand\b)/i.test(
      instruction.sourceText.trim(),
    );
    const continuesTrigger = Boolean(activeTrigger) && (
      fusionContinuation ||
      instruction.condition.kind === "mode-selected"
      || /^(?:then\b|make\s+an?\s+\[[^\]]+\]\s+attack\b[^.]*\brevealed\s+card\b|shuffle\s+your\s+deck\b|this\s+gets\b[^.]*\brevealed\s+card\b|you\s+may\s+(?:put|play|attach)\s+(?:it|that\s+card|the\s+(?:chosen|revealed)\s+card|an?\s+\[(?:FT|FF|SD|MS|HE)\])\b|if\s+(?:it(?:['’]?s|\b)|they\b|you do\b|an?\s+[^,.]+\s+cards?\s+is\s+revealed\s+this\s+way\b|one\s+of\s+(?:them|those\s+cards)\b|the\s+revealed\s+card\b))/i.test(
        instruction.sourceText.trim(),
      )
    );
    if (continuesTrigger) activeTrigger!.push(instruction);
    else {
      activeTrigger = undefined;
      ordinary.push(instruction);
    }
  }
  for (let index = 0; index < ordinary.length - 1; index += 1) {
    const current = ordinary[index];
    const followUp = ordinary[index + 1];
    const negateIndex = current.effects.findIndex((effect) => effect.kind === "negate");
    if (negateIndex < 0 || !/\bmay copy (?:its|that card(?:'s|’s)) effect\b/i.test(followUp.sourceText)) continue;
    const negate = current.effects[negateIndex];
    if (negate.kind !== "negate") continue;
    const copiedNegate: RuleAction = { ...negate, copy: true };
    current.effects = current.effects.map((effect, effectIndex) => effectIndex === negateIndex ? copiedNegate : effect);
    current.actions = current.effects;
    if (!current.choices.some((choice) => choice.id === "confirmed")) {
      current.choices.push({
        id: "confirmed",
        timing: "resolve",
        selector: "mode",
        label: "Copy the negated effect?",
        minimum: 1,
        maximum: 1,
        optional: false,
        chooser: "controller",
        visibility: "public",
      });
    }
    current.sourceText = `${current.sourceText} ${followUp.sourceText}`.trim();
    ordinary.splice(index + 1, 1);
  }

  const result: AbilityDefinition[] = [];
  if (["Hero", "Evo", "Baku-Gear", "Geogan"].includes(card.type) && triggered.length && !ordinary.length) {
    result.push({
      id: `${ruleCardId(card)}:spell`,
      kind: "spell",
      instructions: [cardEntryInstruction(card, triggered[0][0])],
    });
  } else if (ordinary.length || !triggered.length) result.push({
    id: `${ruleCardId(card)}:${(card.type === "Character" || card.type === "Geogan") ? "character" : "spell"}`,
    kind: (card.type === "Character" || card.type === "Geogan") ? "character" : card.type === "Hero" && ordinary.some((instruction) => instruction.effects.some((effect) => (
      (effect.kind === "modify-stat" || effect.kind === "modify-attack-damage" || effect.kind === "grant-keyword") && effect.duration === "while-source-active"
    ))) ? "static" : "spell",
    instructions: ordinary.length ? ordinary : instructions,
  });
  for (const group of triggered) {
    const trigger = group[0].effects.find((effect): effect is Extract<RuleAction, { kind: "trigger" }> => effect.kind === "trigger")!;
    result.push({ id: `${ruleCardId(card)}:trigger:${result.length}`, kind: "triggered", trigger: trigger.definition, instructions: group });
  }
  return result;
}
