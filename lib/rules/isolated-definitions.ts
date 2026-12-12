import type { GameCard } from "../game";
import type { RuleDefinition } from "./model";

export type IsolatedDefinitions = ReadonlyMap<string, RuleDefinition>;

let active: { key: string; definitions: IsolatedDefinitions } | undefined;
const displayed = new Map<string, IsolatedDefinitions>();

/** Only the dedicated testing renderer registers a namespace. Production
 * catalogue entries and caches are independent of these definitions. */
export function registerDisplayedTestRules(key: string, definitions: IsolatedDefinitions) {
  displayed.set(key, definitions);
  return () => {
    if (displayed.get(key) === definitions) displayed.delete(key);
  };
}

export function withIsolatedTestRules<T>(key: string, definitions: IsolatedDefinitions, run: () => T): T {
  const previous = active;
  active = { key, definitions };
  try { return run(); }
  finally { active = previous; }
}

export function isolatedDefinitionForCard(card: GameCard) {
  if (!card.testingDraft) return undefined;
  const definitions = active?.key === card.testingDraft ? active.definitions : displayed.get(card.testingDraft);
  const definition = definitions?.get(card.catalogId);
  return definition?.sourceText === card.effect ? definition : undefined;
}
