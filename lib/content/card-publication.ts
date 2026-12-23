import { validateCardDraft, type CardDraft } from "./card-authoring";
import { CONTROLLED_CATALOGUE, textFingerprint } from "./catalogue";
import type { AuthoredRules } from "./rule-authoring-schema";
import type { RuleDefinition } from "../rules/model";

/**
 * Prepare a candidate revision without mutating the live catalogue.
 * Callers must authenticate the administrator, compare the current revision
 * inside the persistence transaction, and publish card and rules atomically.
 */
export function prepareCardPublication(
  catalogId: string,
  draft: CardDraft,
  rules: AuthoredRules,
) {
  const base = CONTROLLED_CATALOGUE.find(card => card.id === catalogId);
  if (!base || draft.id !== catalogId) throw Error("Unknown or mismatched printing.");
  if (draft.number !== base.number || draft.collectorNumber !== base.collectorNumber
    || draft.fusionPairId !== base.fusionPairId || draft.fusionFace !== base.fusionFace) {
    throw Error("Printing identity cannot be changed.");
  }
  if (!rules || typeof rules !== "object") throw Error("Authored rules are required.");
  const validation = validateCardDraft(draft, { baseCardId: catalogId, authoredRules: rules });
  const errors = validation.issues.filter(issue => issue.severity === "error");
  if (errors.length || !validation.authoredDefinition) {
    throw Error(errors.map(issue => issue.message).join("; ") || "Executable rules are required.");
  }
  if (validation.draft.hasProvidedScan && validation.draft.art.endsWith("card-missing.svg")) {
    throw Error("A missing scan cannot be marked as provided.");
  }
  // Structural validation is not behavioural approval. Keep the candidate
  // explicitly unreviewed until a publication workflow records that approval.
  const definition: RuleDefinition = validation.authoredDefinition;
  const card = validation.draft;
  return {
    card,
    definition,
    fingerprint: textFingerprint(JSON.stringify({ card, definition })),
    issues: validation.issues,
  };
}
