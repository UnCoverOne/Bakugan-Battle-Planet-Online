import type { CardChoices, GameCard } from "../../lib/game";
import type { ChoiceField, ChoiceOption } from "../../lib/rules/choices";
import {choiceComplete} from "./targetingState";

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
  const eligible=(f:ChoiceField)=>canDisplayDeckField(f,viewerId);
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

/** Visual eligibility is independent of which controller owns submission.
 * Never infer a face from the full deck or from the catalogue. The server's
 * disclosed choice options are the sole source of inspected cards. */
export function disclosedDeckOptions(field: ChoiceField): ChoiceOption[] {
  return field.options.filter(option=>Boolean(option.card&&option.card.id===option.id&&option.card.catalogId!=="hidden"&&option.card.art&&!option.card.art.includes("/card-back.png")));
}

function canDisplayDeckField(field: ChoiceField, viewerId: string | undefined) {
  if(!viewerId || (field.chooserId!==viewerId&&field.visibility!=="public"))return false;
  if(field.kind!=="deck-card"&&field.kind!=="deck-order")return false;
  const disclosed=disclosedDeckOptions(field);
  // A gallery must not silently hide a legal textual choice.
  return disclosed.length>0&&field.options.every(option=>option.disabled||disclosed.includes(option));
}

/** The general session may render deck cards even when it cannot delegate the
 * entire compound choice to DeckInspectionLayer. Keep the just-viewed gallery
 * open during adjacent confirmation/mode decisions, but leave the board clear
 * for targets, costs, and other unrelated choices. */
export function decisionDeckPresentationField(
  fields: readonly ChoiceField[],
  active: ChoiceField | undefined,
  completed: readonly string[],
  viewerId: string | undefined,
): ChoiceField | undefined {
  if(!active||!viewerId||active.chooserId!==viewerId)return undefined;
  const index=fields.findIndex(field=>field.id===active.id&&field.chooserId===viewerId);
  if(index<0)return undefined;
  const current=fields[index];
  if(current.kind==="deck-card"||current.kind==="deck-order")return canDisplayDeckField(current,viewerId)?current:undefined;
  if(current.kind!=="confirm"&&current.kind!=="mode")return undefined;
  for(let i=index-1;i>=0;i--){
    const previous=fields[i];
    if(previous.chooserId!==viewerId||!completed.includes(String(previous.id)))return undefined;
    if(previous.kind==="confirm"||previous.kind==="mode")continue;
    return canDisplayDeckField(previous,viewerId)?previous:undefined;
  }
  return undefined;
}

/** Spectators of public, mixed inspections may see the disclosed gallery,
 * but this never hands a compound decision to the dedicated controller. */
export function observableMixedDeckField(fields: readonly ChoiceField[]|undefined, viewerId: string|undefined) {
  if(!viewerId||!fields||fields.some(field=>field.chooserId===viewerId))return undefined;
  return fields.find(field=>field.visibility==="public"&&canDisplayDeckField(field,viewerId));
}

/** Read-only looks always retain the original server order. A reordered
 * gallery follows only the session's legal permutation, never a stale ID. */
export function orderedDisclosedDeckOptions(field: ChoiceField, orderedIds: readonly string[]): ChoiceOption[] {
  const options=disclosedDeckOptions(field);
  if(field.kind!=="deck-order"||field.viewerOnly||field.maximum===0||field.maximum<options.filter(option=>!option.disabled).length||!orderedIds.length)return options;
  return [...new Set(orderedIds)].flatMap(id=>{const option=options.find(candidate=>candidate.id===id&&!candidate.disabled);return option?[option]:[];});
}


/** A passive viewer followed immediately by a mode or confirmation requires
 * no artificial Next click. The next step renders the same inspected cards
 * while the session retains the server-required viewer answer. Never skip
 * a viewer that precedes a board target or has incomplete legal answers. */
export function passiveDeckViewerIds(fields: readonly ChoiceField[], answers: CardChoices, viewerId: string|undefined): string[] {
  return fields.flatMap((field,index)=>{
    const next=fields[index+1];
    return field.chooserId===viewerId&&field.kind==="deck-order"&&(field.viewerOnly||field.maximum===0)
      &&next?.chooserId===viewerId&&(next.kind==="mode"||next.kind==="confirm")
      &&canDisplayDeckField(field,viewerId)&&choiceComplete(answers,field)?[String(field.id)]:[];
  });
}

/** Resolve only a face disclosed to the local viewer in the current choice.
 * A stale browser element or concealed option cannot grant preview access. */
export function disclosedDeckPreviewOption(fields: readonly ChoiceField[]|undefined, viewerId: string|undefined, id: string): ChoiceOption|undefined {
  if(!viewerId)return undefined;
  for(const field of fields??[]){
    if((field.kind!=="deck-card"&&field.kind!=="deck-order")||(field.chooserId!==viewerId&&field.visibility!=="public"))continue;
    const option=disclosedDeckOptions(field).find(candidate=>candidate.id===id);
    if(option)return option;
  }
  return undefined;
}
