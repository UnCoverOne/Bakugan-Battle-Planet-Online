import assert from "node:assert/strict";
import test from "node:test";
import { CARDS } from "../lib/data";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";
import { isOngoingTurnDrawText } from "../lib/rules/turn-draw";
import type { RuleAction } from "../lib/rules/model";

type Finding = {
  id: string;
  name: string;
  type: string;
  code: string;
  severity: "high" | "review";
  excerpt: string;
  observed: string;
};

function collect(actions: RuleAction[]): RuleAction[] {
  return actions.flatMap((action) => {
    if (action.kind === "sequence") return [action, ...collect(action.effects)];
    if (action.kind === "schedule") return [action, ...collect(action.effects)];
    if (action.kind === "conditional") return [
      action,
      ...collect(action.whenTrue),
      ...collect(action.whenFalse ?? []),
    ];
    if (action.kind === "replacement") return [action, ...collect(action.replaceWith)];
    return [action];
  });
}

function scalar(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function clean(s: string) {
  return s.replace(/\s+/g, " ").trim().slice(0, 340);
}

test("semantic catalogue audit: compile every printing and report silent-coverage risks", () => {
  const findings: Finding[] = [];
  const byType: Record<string, number> = {};
  const codeCounts: Record<string, number> = {};
  let instructions = 0;
  let emptyInstructions = 0;
  let noOpCards = 0;
  let emptyClauses = 0;

  for (const card of CARDS) {
    byType[card.type] = (byType[card.type] ?? 0) + 1;
    const def = ruleDefinitionForCard(card);
    const allInstructions = def.abilities.flatMap((ability) => ability.instructions);
    const actions = collect(allInstructions.flatMap((item) => item.actions));
    const has = (kind: RuleAction["kind"]) => actions.some((action) => action.kind === kind);
    const allEmpty = actions.length > 0 && actions.every((action) => action.kind === "sequence" && !action.effects.length);
    const originalText = card.effect ?? "";
    const text = clean(originalText);
    const intrinsicReroll = (card.type === "Character" || card.type === "Evo")
      && /(?:once each turn|any time).*miss a Roll|miss a Roll.*(?:once each turn|any time)/i.test(originalText);
    const otherwiseModelled =
      def.play.costModifiers.length > 0
      || intrinsicReroll
      || isOngoingTurnDrawText(originalText)
      || (card.type === "Hero" && /may Energize an additional card from your hand each turn|Action cards you play are Energized uncharged/i.test(originalText));

    const find = (code: string, severity: Finding["severity"], observed: string) => {
      findings.push({
        id: card.catalogId ?? card.id,
        name: card.name,
        type: card.type,
        code,
        severity,
        excerpt: text,
        observed,
      });
      codeCounts[code] = (codeCounts[code] ?? 0) + 1;
    };

    instructions += allInstructions.length;
    emptyInstructions += allInstructions.filter((i) => i.actions.every((a) => a.kind === "sequence" && !a.effects.length)).length;
    emptyClauses += actions.filter((a) => a.kind === "sequence" && !a.effects.length).length;

    const hasText = text.length > 0 && text !== "-";
    if (hasText && allEmpty) {
      noOpCards++;
      if (/\b(?:draw|destroy|discard|recharge|uncharge|energize|negate|reroll|search|play|copy|attack|shuffle|return|attach|remove|pay|flip|roll|swap)\b/i.test(text)) {
        find(
          otherwiseModelled ? "inert-with-alternate-representation" : "entire-program-inert",
          otherwiseModelled ? "review" : "high",
          "Immediate action tree is empty." +
          (otherwiseModelled ? " Separate payment/intrinsic/turn-draw rules may handle this." : " No recognised alternate representation."),
        );
      }
    }

    if (!hasText) continue;
    const opening = [...originalText.matchAll(/\[/g)].length;
    const closing = [...originalText.matchAll(/\]/g)].length;
    if (opening !== closing) {
      find("source-unbalanced-bracket", "high", "Printed rule has " + opening + " opening and " + closing + " closing brackets.");
    }
    if (/\bBakuga$/i.test(originalText.trimEnd())) {
      find("source-truncated-word", "high", "Printed rule ends inside the word Bakugan.");
    }

    const families: Array<[string, RegExp, () => boolean]> = [
      ["draw", /(?:\[Draw(?:Card)?\]|\bdraw\s+(?:a|an|one|two|three|\d+|cards?))/i, () => has("draw") || isOngoingTurnDrawText(originalText)],
      ["discard", /\b(?:discard|discards)\s+(?:a|an|one|two|three|\d+|cards?|your|their)/i, () => has("discard") || has("move") || def.play.costModifiers.some(c => c.kind === "cost-discard" || c.kind === "cost-alternative")],
      ["energy-destruction", /\bdestroy\s+(?:a|an|one|two|three|four|five|\d+)\s+(?:enemy\s+)?energy\b/i, () => actions.some((a) => a.kind === "move" && a.object === "energy" && a.verb === "destroy")],
      ["negate", /\bnegate\s+(?:a|an|the|all|any|that|target)\b/i, () => has("negate") || has("prevention")],
      ["reroll", /\b(?:reroll|re-roll)\b/i, () => has("reroll") || intrinsicReroll],
      ["search", /\bsearch\s+(?:your|their|a|the|an)\s+deck\b/i, () => has("search") || has("reorder-deck")],
      ["recharge-energy", /\brecharge\s+(?:a|an|one|two|three|all|\d+)\s+energy\b/i, () => has("recharge-energy")],
      ["uncharge-energy", /\buncharge\s+(?:a|an|one|two|three|all|\d+)\s+energy\b/i, () => has("uncharge-energy")],
      ["coin-flip", /\bflip\s+a\s+coin\b/i, () => has("coin-flip")],
      ["shuffle-deck", /\bshuffle\s+(?:your|their|that|the)\s+deck\b/i, () => has("shuffle-deck") || actions.some(a => a.kind==="move" && a.verb==="shuffle")],
      ["attack", /\bmakes?\s+an?\s+(?:\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s*)+attack\s+for\s+\d+\s+\[Damage/i, () => has("attack")],
    ];

    for (const [family, pattern, check] of families) {
      if (pattern.test(text) && !check()) {
        find("missing-" + family, "review", "Printed effect family not found in compiled action tree.");
      }
    }

    const multipleFactionAttack = text.match(/\b(?:make|makes)\s+an?\s+((?:\[(?:Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]\s*){2,})attack\s+for\s+(\d+)\s+\[Damage/i);
    if (multipleFactionAttack) {
      const printedFactions = [...multipleFactionAttack[1].matchAll(/\[(Aquos|Pyrus|Darkus|Haos|Ventus|Aurelus)\]/gi)].map(m => m[1].toLowerCase());
      if (!actions.some((a) => a.kind === "attack" && printedFactions.every(f => (a.factions ?? (a.faction ? [a.faction] : [])).some(x => x.toLowerCase() === f)))) {
        find("multifaction-attack-mismatch", "high", "Compiled attack lacks one or more printed factions.");
      }
    }

    if (/\byour opponent may\b[\s\S]*\bif not\b/i.test(text)) {
      if (!allInstructions.some((i) => i.choices.some(c => c.chooser === "opponent"))) {
        find("opponent-alternative-without-choice", "review", "Printed opponent option but no explicit opponent chooser.");
      }
    }

    const energyAmount = text.match(/\bdestroy\s+(two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:enemy\s+)?energy\b/i)?.[1];
    if (energyAmount) {
      const words: Record<string, number> = {two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10};
      const n = words[energyAmount.toLowerCase()] ?? Number(energyAmount);
      const candidates = actions.filter((a) => a.kind === "move" && a.object === "energy" && a.verb === "destroy");
      if (candidates.length && !candidates.some((a) => a.kind === "move" && scalar(a.amount) === n)) {
        find("energy-destruction-quantity-review", "review", "Printed destruction quantity " + n + "; compiled " + candidates.map(a => a.kind === "move" ? JSON.stringify(a.amount) : "?").join(","));
      }
    }
    const obviousImperative = /\b(?:draw|destroy|discard|negate|energize|recharge|uncharge|reroll|shuffle|search|copy|return|attach|remove|play)\b/i.test(text);
    if (obviousImperative && actions.length === 0 && !def.play.costModifiers.length && !def.play.choices.length) {
      find("missing-compiled-actions", "high", "Imperative wording with no compiled actions, choices or cost modifiers.");
    }
  }

  assert.equal(Object.values(byType).reduce((a,b)=>a+b,0), CARDS.length);
  console.log("CATALOGUE_AUDIT_SUMMARY=" + JSON.stringify({
    total: CARDS.length,
    byType,
    instructions,
    emptyInstructions,
    emptyClauses,
    noOpCards,
    findingCount: findings.length,
    severity: {
      high: findings.filter(f=>f.severity==="high").length,
      review: findings.filter(f=>f.severity==="review").length,
    },
    codeCounts,
  }));
  for (const finding of findings) {
    console.log("CATALOGUE_AUDIT_FINDING=" + JSON.stringify(finding));
  }
});
