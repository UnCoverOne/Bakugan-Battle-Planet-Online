import {constructionIdentityForCard,importedConstructionIdentity} from "./construction-identity";
import { validateCardDraft, type CardDraft } from "./card-authoring";
import { CONTROLLED_CATALOGUE, textFingerprint, type ControlledCardRecord } from "./catalogue";
import type { AuthoredRules } from "./rule-authoring-schema";
import { validateDefinitionProvenance } from "../rules/provenance";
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
  importedBase?: ControlledCardRecord,
  importedCatalogue: readonly ControlledCardRecord[] = [],
  allowReprintReview=false,
) {
  const base = CONTROLLED_CATALOGUE.find(card => card.id === catalogId) ?? importedBase;
  if (!base || draft.id !== catalogId) throw Error("Unknown or mismatched printing.");
  if (draft.number !== base.number || draft.collectorNumber !== base.collectorNumber
    || draft.fusionPairId !== base.fusionPairId || draft.fusionFace !== base.fusionFace) {
    throw Error("Printing identity cannot be changed.");
  }
  // A live edit must not move existing saved decks between Character/Main Deck zones.
  if ((draft.type === "Character") !== (base.type === "Character")) throw Error("Character and Main Deck identities cannot be interchanged.");
  if (!rules || typeof rules !== "object") throw Error("Authored rules are required.");
  const validation = validateCardDraft(draft, { baseCardId: catalogId, authoredRules: rules, ...(importedBase ? {catalogue:[...CONTROLLED_CATALOGUE, ...importedCatalogue.filter(card=>card.id!==importedBase.id), importedBase]} : {}) });
  const errors = validation.issues.filter(issue => issue.severity === "error");
  if (errors.length || !validation.authoredDefinition) {
    throw Error(errors.map(issue => issue.message).join("; ") || "Executable rules are required.");
  }
  if (importedBase && validation.draft.type==="Evo"&&!validation.authoredDefinition.play.evolvesFrom.length) throw Error("Select an executable Evolution target.");
  if (importedBase && validation.draft.effect.trim() && !validation.authoredDefinition.abilities.some(ability=>ability.instructions.some(instruction=>instruction.effects.some(effect=>effect.kind!=="sequence" || effect.effects.length>0)))) throw Error("Printed rules require an executable implementation before publication.");
  if (validation.draft.hasProvidedScan && validation.draft.art.endsWith("card-missing.svg")) {
    throw Error("A missing scan cannot be marked as provided.");
  }
  // Structural validation is not behavioural approval. Keep the candidate
  // explicitly unreviewed until a publication workflow records that approval.
  const definition: RuleDefinition = validation.authoredDefinition;
  // Publishing a correction must not split existing alternate-printing copy limits.
  let identity=constructionIdentityForCard(base);
  if(allowReprintReview&&importedBase&&typeof draft.constructionIdentity==="string"&&draft.constructionIdentity.startsWith("identity:")&&draft.constructionIdentity!==identity){
    const catalogue=[...CONTROLLED_CATALOGUE,...importedCatalogue];
    if(draft.constructionIdentity==="identity:"+catalogId){
      if(constructionIdentityForCard({id:catalogId})!==draft.constructionIdentity)throw Error("Registered reprint identity cannot be changed.");
      identity=draft.constructionIdentity;
    }else{
      const target=catalogue.find(card=>card.id!==catalogId&&constructionIdentityForCard(card)===draft.constructionIdentity);
      if(!target)throw Error("Unknown reprint identity.");
      identity=importedConstructionIdentity(validation.draft,catalogue,target.id);
    }
  }
  const card = {...validation.draft,constructionIdentity:identity};
  return {
    card,
    definition,
    fingerprint: textFingerprint(JSON.stringify({ card, definition })),
    issues: validation.issues,
  };
}

/** Activation is an explicit administrator review, not an automatic compiler approval. */
export function reviewedPublicationDefinition(definition: RuleDefinition): RuleDefinition {
  const reviewed: RuleDefinition = {...definition, implementationStatus:"complete", provenance:{...definition.provenance,reviewed:true}};
  const errors = validateDefinitionProvenance(reviewed);
  if (errors.length) throw Error(errors.join(" "));
  return reviewed;
}
