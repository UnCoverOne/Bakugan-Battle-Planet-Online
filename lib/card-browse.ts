import type { GameCard } from "./game";

/** The originating surface owns ordering and visibility. Never fall back to the full catalogue. */
export function cardBrowsePosition(cards: readonly GameCard[] | undefined, id: string) {
  const index = cards?.findIndex(card => card.catalogId === id) ?? -1;
  if (!cards || index < 0 || cards.length < 2) return undefined;
  return { index, total: cards.length, previous: cards[index - 1], next: cards[index + 1] };
}
