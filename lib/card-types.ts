import type { CardType } from "./game";

/** Printed classification remains stable for serialization and exact identity.
 * Rules use functional membership instead. Hybrid types are defined only here.
 */
const FUNCTIONAL_TYPES: Partial<Record<CardType, readonly CardType[]>> = {
  "Flip Hero": ["Flip", "Hero"],
};

export function getCardTypes(type: CardType): readonly CardType[] {
  return FUNCTIONAL_TYPES[type] ?? [type];
}

/** Match a functional type or an explicitly requested printed classification. */
export function cardTypeMatches(actual: CardType | undefined, required: CardType | undefined): boolean {
  return actual !== undefined && required !== undefined
    && (actual === required || getCardTypes(actual).includes(required));
}
