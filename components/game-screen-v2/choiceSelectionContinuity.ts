import type { CardChoices } from "../../lib/game";
import type { ChoiceField } from "../../lib/rules/choices";

import {choiceValues as valuesFor,assignChoice as assign} from "./targetingState";

export function reconcileOrderedIds(current: readonly string[], legal: readonly string[]) {
  const legalSet = new Set(legal);
  const kept = current.filter((id, index) => legalSet.has(id) && current.indexOf(id) === index);
  const keptSet = new Set(kept);
  return [...kept, ...legal.filter((id) => !keptSet.has(id))];
}

export function reconcileChoiceAnswers(current: CardChoices, fields: readonly ChoiceField[]) {
  let next: CardChoices = {};
  for (const field of fields) {
    const legal = new Set(
      field.options.filter((option) => !option.disabled).map((option) => option.id),
    );
    const retained = valuesFor(current, field)
      .filter((id, index, values) => legal.has(id) && values.indexOf(id) === index)
      .slice(0, field.maximum);
    if (retained.length) next = assign(next, field, retained);
  }
  return next;
}

export function retainLegalSelection(selectedId: string, legal: readonly string[]) {
  return legal.includes(selectedId) ? selectedId : "";
}
