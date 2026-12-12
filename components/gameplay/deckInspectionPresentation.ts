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
  const visible=(fields??[]).filter(f=>f.chooserId===viewerId||f.visibility==="public");
  const own=visible.filter(f=>f.chooserId===viewerId);
  const candidates=own.length?own:visible;
  const eligible=(f:ChoiceField)=>f.options.some(o=>Boolean(o.card));
  for(const field of candidates){
    if(!eligible(field))continue;
    const siblings=(fields??[]).filter(f=>f.chooserId===field.chooserId&&f!==field&&f.id!=="confirmed");
    if(isDeckInspectionField(field)){
      if(siblings.length<=1&&siblings.every(other=>other.kind==="deck-card"&&(other.deckScope?other.deckScope.kind===field.deckScope?.kind:isFullDeckSearchField(field)?/\bfrom your deck\b/i.test(other.label):/\btop\s+\d+\s+cards?\b/i.test(other.label))))return field;
    }else if(field.kind==="deck-card"&&field.maximum<=1&&!siblings.length)return field;
  }
  return undefined;
}

/** Explain an optional one-card search without changing its legal choice schema. */
export function deckSearchChoiceCopy(field: ChoiceField | undefined, selectedCount: number) {
  if (!field || field.kind !== "deck-card" || field.minimum !== 0 || field.maximum !== 1 || field.required) return undefined;
  return {
    prompt: field.label + " You may finish the search without taking one.",
    label: selectedCount > 0 ? "Take selected card" : "Finish search",
  };
}
