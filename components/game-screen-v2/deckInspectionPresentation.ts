import type { GameCard } from "../../lib/game";
import type { ChoiceField } from "../../lib/rules/choices";

export function isTopDeckField(field: ChoiceField) {
  return field.kind === "deck-order" && (field.deckScope?.kind==="top"||Boolean(field.requestedWindowSize));
}

export function isFullDeckSearchField(field: ChoiceField) {
  return field.kind === "deck-order"
    && field.id === "orderedCardIds"
    && field.minimum === 0
    && field.maximum === 0
    && (field.deckInteraction==="search"||(!field.deckInteraction&&/\bsearch all cards in your deck\b/i.test(field.label)));
}

export function isDeckInspectionField(field: ChoiceField) {
  return isTopDeckField(field) || isFullDeckSearchField(field);
}

/**
 * Ordinary Flip cards are damage-step only. A Flip Hero may be played by a
 * top-deck effect when that resolving effect explicitly exposes it as a legal
 * selection (for example Lia treating it as a Hero card).
 */
export function isInspectedDeckPlayCardPlayable(
  cardType: GameCard["type"] | undefined,
  selectedIsEligible: boolean,
) {
  if (!cardType) return false;
  if (cardType === "Flip") return false;
  if (cardType === "Flip Hero") return selectedIsEligible;
  return true;
}

/** The specialized layer and its generic fallback share this ownership rule. */
export function renderableDeckInspectionField(
  fields: readonly ChoiceField[] | undefined,
  viewerId: string | undefined,
) {
  const inspected=fields?.find((field) => (
    isDeckInspectionField(field)
    && field.options.some((option) => Boolean(option.card))
    && (field.visibility === "public" || field.chooserId === viewerId)
  ));
  if(inspected)return inspected;
  return fields?.find(field=>field.kind==="deck-card"&&field.maximum<=1&&field.options.some(o=>Boolean(o.card))&&(field.visibility==="public"||field.chooserId===viewerId)&&fields.every(other=>other.chooserId!==field.chooserId||other===field||other.id==="confirmed"));
}
