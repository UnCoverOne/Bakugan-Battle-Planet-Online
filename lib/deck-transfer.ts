import { BAKUGAN, CARD_BY_ID, CORES, type DeckRecord } from "./data";
import { DECK_CODE_PREFIX_V2, decodeDeckCodeV2, encodeDeckCodeV2 } from "./deck-code-v2";

export const DECK_LIMIT = 50;
export const DECK_CODE_PREFIX = DECK_CODE_PREFIX_V2;
const MAX_IMPORT_CODE_LENGTH = 100_000;

export function encodeDeckCode(deck: DeckRecord) {
  return encodeDeckCodeV2(deck);
}

export function decodeDeckCode(code: string, createId: () => string): DeckRecord {
  if (code.length > MAX_IMPORT_CODE_LENGTH) throw new Error("Deck code is too long.");
  const compact = code.trim().replace(/\s+/g, "");
  if (compact.startsWith(DECK_CODE_PREFIX_V2)) return decodeDeckCodeV2(compact, createId);
  throw new Error("Unsupported deck-code format. Expected a BBP2. prefix.");
}

export function uniqueDeckName(name: string, decks: Pick<DeckRecord, "name">[]) {
  const existing = new Set(decks.map((deck) => deck.name.trim().toLocaleLowerCase()));
  if (!existing.has(name.trim().toLocaleLowerCase())) return name.trim();
  let index = 2;
  while (existing.has(`${name.trim()} (${index})`.toLocaleLowerCase())) index += 1;
  return `${name.trim()} (${index})`;
}

export function formatDeckTimestamp(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

export function deckTextList(deck: DeckRecord) {
  const counts = new Map<string, number>();
  for (const id of deck.cardIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const lines = [
    deck.name,
    `Format: ${deck.format ?? "standard"}`,
    `Visibility: ${deck.visibility}`,
    `Updated: ${deck.updatedAt}`,
    "",
    "Bakugan Team",
    ...deck.bakuganIds.map((id) => `1 ${BAKUGAN.find((item) => item.id === id)?.name ?? id}`),
    "",
    "BakuCores",
    ...deck.coreIds.map((id) => `1 ${CORES.find((item) => item.id === id)?.name ?? id}`),
    "",
    "Main Deck",
    ...[...counts.entries()]
      .map(([id, count]) => `${count} ${CARD_BY_ID.get(id)?.displayName ?? id}`)
      .sort((left, right) => left.localeCompare(right)),
  ];
  return lines.join("\n");
}
