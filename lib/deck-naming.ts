import type { DeckRecord } from "./data";

export const DECK_LIMIT = 50;

export function uniqueDeckName(name: string, decks: Pick<DeckRecord, "name">[]) {
  const existing = new Set(decks.map((deck) => deck.name.trim().toLocaleLowerCase()));
  if (!existing.has(name.trim().toLocaleLowerCase())) return name.trim();
  let index = 2;
  while (existing.has(`${name.trim()} (${index})`.toLocaleLowerCase())) index += 1;
  return `${name.trim()} (${index})`;
}
