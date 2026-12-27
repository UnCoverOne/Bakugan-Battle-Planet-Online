import type { CardDraft, CardAuthoringIssue } from "./card-authoring";
import type { RuleDefinition } from "../rules/model";
import type { GameCard } from "../game";

export type CardPublicationStatus = "live" | "pending-review" | "incomplete";
export const CARD_PUBLICATION_LABEL: Record<CardPublicationStatus,string> = {
  live: "Live", "pending-review": "Pending Review", incomplete: "Incomplete",
};
export type ImportedCard = {
  card: CardDraft;
  definition: RuleDefinition;
  status: CardPublicationStatus;
  issues: CardAuthoringIssue[];
  approvedRevision: number;
};
export function importedPreview(entry: ImportedCard): GameCard {
  return {...entry.card,id:entry.card.id,catalogId:entry.card.id};
}
