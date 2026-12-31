import {canonicalRestrictionIdentities,legacyConstructionIdentity} from "./content/construction-identity";
import { CARD_BY_ID, CARDS, type DeckRecord } from "./data";
import { deckConstructionIdentity } from "./deck-validation";
import { inspectorCardPrintings } from "./card-inspector-data";
import type { Core, GameCard } from "./game";

export const cardPrintingKey = (card: GameCard) => `card:${deckConstructionIdentity(card)}`;
export const corePrintingKey = (core: Core) => `core:${core.id}`;

/** One tile and one construction counter for all physical printings. */
export function uniqueConstructionCards(cards: readonly GameCard[]): GameCard[] {
  const seen = new Set<string>();
  return cards.filter(card => {
    if (card.fusionFace === "b") return false;
    const key = cardPrintingKey(card);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function countConstructionCopies(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) {
    const card = CARD_BY_ID.get(id);
    if (!card) continue;
    const key = cardPrintingKey(card);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function preferredCardPrinting(card: GameCard, preferences?: DeckRecord["printingPreferences"]): GameCard {
  if(!preferences)return card;
  const valid=inspectorCardPrintings(card,CARDS);
  const preferred=preferences[cardPrintingKey(card)];
  if(preferred)return valid.find(print=>print.catalogId===preferred)??card;
  // Legacy preferences were keyed by mutable text; the selected physical ID
  // is unambiguous and is accepted only within this canonical printing group.
  return valid.find(print=>Object.entries(preferences).some(([key,id])=>key.startsWith("card:")&&id===print.catalogId&&(canonicalRestrictionIdentities(key.slice(5)).includes(deckConstructionIdentity(card))||key==="card:"+legacyConstructionIdentity(print))))??card;
}

export function preferredCorePrinting(core: Core, preferences?: DeckRecord["printingPreferences"]): Core {
  const id = preferences?.[corePrintingKey(core)];
  const printing = core.printings?.find(candidate => candidate.id === id);
  return printing ? { ...core, set: printing.set, number: printing.number, art: printing.art } : core;
}
