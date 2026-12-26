import {RANKED_DEFAULT_DECK_SIZE,RANKED_DEFAULT_COPY_LIMIT} from "./ranked";
import {deckValidationMessages,type DeckRestriction} from "./deck-validation";
import {normalizeProfileAvatar} from "./profile-customization";
import {makePlayer,makePlayerUnchecked,validateDeck,type DeckRecord,type DeckFormat} from "./data-runtime";
import type {PlayerState} from "./game";

export type CanonicalPlayerSelection = {
  playerId: string;
  name: string;
  deck: Pick<DeckRecord, "name" | "bakuganIds" | "coreIds" | "cardIds" | "format"> &
    Partial<Pick<DeckRecord, "id" | "factions" | "leadCardId">>;
  cosmetics?: { avatar?: string; playmat?: string; cardBack?: string };
};

export function canonicalSelectionForFormat(
  selection: CanonicalPlayerSelection,
  format: DeckFormat,
): CanonicalPlayerSelection {
  return {
    ...selection,
    deck: { ...selection.deck, format },
  };
}

export function canonicalDeckRecord(selection: CanonicalPlayerSelection): DeckRecord {
  const playerId = String(selection.playerId ?? "").trim().slice(0, 80);
  return {
    id: String(selection.deck?.id ?? `server-${playerId}`).trim().slice(0, 100),
    name: String(selection.deck?.name ?? "Online Deck").trim().slice(0, 60),
    bakuganIds: Array.isArray(selection.deck?.bakuganIds) ? selection.deck.bakuganIds.map(String) : [],
    coreIds: Array.isArray(selection.deck?.coreIds) ? selection.deck.coreIds.map(String) : [],
    cardIds: Array.isArray(selection.deck?.cardIds) ? selection.deck.cardIds.map(String) : [],
    format: selection.deck?.format === "singleton" || selection.deck?.format === "competitive" ? selection.deck.format : "standard",
    factions: Array.isArray(selection.deck?.factions) ? selection.deck.factions.map(String).slice(0, 6) : [],
    leadCardId: selection.deck?.leadCardId ? String(selection.deck.leadCardId) : undefined,
    updatedAt: new Date().toISOString(),
    visibility: "Private",
  };
}

function applyCanonicalCosmetics(player: PlayerState, selection: CanonicalPlayerSelection): PlayerState {
  const avatar = normalizeProfileAvatar(selection.cosmetics?.avatar);
  if (avatar) (player as PlayerState & { avatar?: string }).avatar = avatar;
  return player;
}

export function makeCanonicalPlayerWithRestrictions(
  selection: CanonicalPlayerSelection,
  restrictions: readonly DeckRestriction[],
  competitiveDeckSize = RANKED_DEFAULT_DECK_SIZE,
  competitiveCopyLimit = RANKED_DEFAULT_COPY_LIMIT,
): PlayerState {
  const playerId = String(selection.playerId ?? "").trim().slice(0, 80);
  const name = String(selection.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40);
  if (!playerId || !name) throw new Error("A valid player ID and display name are required.");
  const deck = canonicalDeckRecord(selection);
  const validation = validateDeck(deck, restrictions, competitiveDeckSize, competitiveCopyLimit);
  if (!validation.isLegal) throw new Error(deckValidationMessages(validation).join(" "));
  return applyCanonicalCosmetics(makePlayerUnchecked(playerId, name, deck), selection);
}

export function makeCanonicalPlayer(selection: CanonicalPlayerSelection): PlayerState {
  const playerId = String(selection.playerId ?? "").trim().slice(0, 80);
  const name = String(selection.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40);
  if (!playerId || !name) throw new Error("A valid player ID and display name are required.");
  const deck = canonicalDeckRecord(selection);
  return applyCanonicalCosmetics(makePlayer(playerId, name, deck), selection);
}

