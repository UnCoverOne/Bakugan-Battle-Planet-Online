import { rankedCopyLimit } from "./ranked";
import type { DeckFormat } from "./data";
import { deckConstructionIdentity, canonicalDeckRestrictions, type DeckRestriction, type ValidationCard } from "./deck-validation";

export function createBuilderCardControls(
  cardIds: readonly string[],
  catalogue: ReadonlyMap<string, ValidationCard>,
  format: DeckFormat | undefined,
  restrictions: readonly DeckRestriction[],
  maximum: number,
  rulesReady: boolean,
  competitiveCopyLimit?: number,
  allowsCard: (id:string)=>boolean = ()=>true,
) {
  const counts = new Map<string, number>();
  const limits = new Map(canonicalDeckRestrictions(restrictions).map(rule => [rule.constructionIdentity, rule.limit]));
  for (const id of cardIds) {
    const card = catalogue.get(id);
    if (card) {
      const identity = deckConstructionIdentity(card);
      counts.set(identity, (counts.get(identity) ?? 0) + 1);
    }
  }
  return {
    canAdd(id: string) {
      const card = catalogue.get(id);
      if (!card || !allowsCard(id) || cardIds.length >= maximum || (format === "competitive" && !rulesReady)) return false;
      const identity = deckConstructionIdentity(card);
      const normalLimit = format === "singleton" ? 1 : format === "competitive" ? rankedCopyLimit({ copyLimit: competitiveCopyLimit }) : 3;
      const limit = Math.min(normalLimit, limits.get(identity) ?? normalLimit);
      return (counts.get(identity) ?? 0) < limit;
    },
    restrictionLabel(id: string): string | undefined {
      const card = catalogue.get(id);
      if (!card) return undefined;
      if (!allowsCard(id)) return "Outside selected Meta";
      if (!rulesReady) return undefined;
      const limit = limits.get(deckConstructionIdentity(card));
      if (limit === undefined) return undefined;
      return limit === 0 ? "Banned in Competitive" : `Competitive: max ${limit} ${limit === 1 ? "copy" : "copies"}`;
    },
  };
}
