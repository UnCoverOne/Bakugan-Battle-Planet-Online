import { BAKUGAN, BAKUGAN_BY_ID } from "./data";
import type { Bakugan, GameCard } from "./game";

export type BakuganRollingValues = Pick<Bakugan, "rollAccuracy" | "doubleCoreChance">;

// Both printed faces share the same physical Bakugan.
const physicalIds = new Map<string,string>();
for (const item of BAKUGAN) {
  physicalIds.set(item.character.catalogId,item.id);
  if (item.fusionCharacter) physicalIds.set(item.fusionCharacter.catalogId,item.id);
}

export function bakuganRollingValues(card: Pick<GameCard, "catalogId" | "type">): BakuganRollingValues | null {
  return card.type === "Character" ? BAKUGAN_BY_ID.get(physicalIds.get(card.catalogId) ?? "") ?? null : null;
}
