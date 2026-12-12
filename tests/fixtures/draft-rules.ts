import {afterEach} from "node:test";
import type {GameCard} from "../../lib/game";
import {authorRuleDefinitionForCard} from "../../lib/rules/catalogue";
import {registerDisplayedTestRules} from "../../lib/rules/isolated-definitions";
import type {RuleDefinition} from "../../lib/rules/model";

const key = "regression-drafts";
const definitions = new Map<string, RuleDefinition>();
let release: (() => void) | undefined;
afterEach(() => {
  release?.();
  release = undefined;
  definitions.clear();
});

export function draftCard(card: GameCard): GameCard {
  release ??= registerDisplayedTestRules(key, definitions);
  definitions.set(card.catalogId, authorRuleDefinitionForCard(card));
  return {...card, testingDraft:key};
}
