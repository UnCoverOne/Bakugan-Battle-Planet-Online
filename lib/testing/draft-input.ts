import { CARD_EDITOR_VERSION, parseCardAuthoringBundle, validateCardDraft, type CardAuthoringBundle, type CardDraft } from "../content/card-authoring";
import type { AuthoredRules } from "../content/rule-authoring-schema";
import { CARD_CATALOGUE_VERSION, CONTENT_SCHEMA_VERSION, RULES_PROFILE_VERSION } from "../content/versions";
import type { GameCard } from "../game";
import type { RuleDefinition } from "../rules/model";
import type { CardPublicationStatus } from "../content/card-import";
import type { TestRecipe } from "./session-core";
import { CONTROLLED_CATALOGUE } from "../content/catalogue";

import { DRAFT_LIMIT, DRAFT_BYTES, TEST_CATALOGUE_LIMIT, TEST_CATALOGUE_BYTES } from "./draft-limits";
export { DRAFT_LIMIT, DRAFT_BYTES } from "./draft-limits";

export type TestDraft = {
  card: CardDraft;
  publicationStatus?: CardPublicationStatus;
  source?: "local" | "staged" | "pending-review" | "incomplete" | "preset";
  baseCardId?: string;
  /** Explicitly unresolved rules are executable only in the isolated test worker, where they fault. */
  allowUnresolved?: true;
  authoredRules: AuthoredRules;
  rolling?: { accuracy: number; doubleCore: number };
};

export function testDraftFromBundle(value: unknown, rolling?: TestDraft["rolling"]): TestDraft {
  const input = (typeof value === "string" ? JSON.parse(value) : value) as Partial<CardAuthoringBundle> | null;
  if (input?.editorVersion !== CARD_EDITOR_VERSION || input.schemaVersion !== CONTENT_SCHEMA_VERSION
    || input.catalogueVersion !== CARD_CATALOGUE_VERSION || input.rulesVersion !== RULES_PROFILE_VERSION) {
    throw Error("This review bundle belongs to a different Card Editor or game version.");
  }
  const bundle = parseCardAuthoringBundle(input);
  if (!bundle.authoredDefinition || !bundle.authoredRules || bundle.issues.some(issue => issue.severity === "error")) {
    throw Error("Resolve validation errors in the authored rules before testing this draft.");
  }
  return { card: bundle.card, baseCardId: bundle.baseCardId, authoredRules: bundle.authoredRules, ...(rolling ? { rolling } : {}) };
}

const validatedLists = new WeakMap<object, {input:string;output:string;result:TestDraft[]}>();
export function validateTestDrafts(value: unknown, catalogue = false): TestDraft[] {
  if (!Array.isArray(value) || (!catalogue && !value.length) || value.length > (catalogue ? TEST_CATALOGUE_LIMIT : DRAFT_LIMIT) || JSON.stringify(value).length > (catalogue ? TEST_CATALOGUE_BYTES : DRAFT_BYTES)) {
    throw Error(catalogue ? "Testing catalogue exceeds its snapshot limit." : "Use one to four draft printings within the draft size limit.");
  }
  const serialized=catalogue?JSON.stringify(value):"";
  if(catalogue){const cached=validatedLists.get(value);if(cached?.input===serialized&&cached.output===JSON.stringify(cached.result))return cached.result;}
  const ids = new Set<string>();
  const result = value.map(input => {
    if (!input || typeof input !== "object" || !input.card || !input.authoredRules) throw Error("Invalid test draft.");
    const baseCardId = typeof input.baseCardId === "string" ? input.baseCardId : undefined;
    const allowUnresolved=input.allowUnresolved===true;
    const review = validateCardDraft(input.card, { baseCardId, authoredRules: input.authoredRules, testingUnresolved:allowUnresolved });
    if (!review.authoredDefinition || review.issues.some(issue => issue.severity === "error")) {
      throw Error("Invalid authored rules for " + review.draft.displayName + ".");
    }
    const card = review.draft;
    if (ids.has(card.id)) throw Error("Only one draft per printing can be loaded: " + card.id + ".");
    ids.add(card.id);
    const rolling = input.rolling as TestDraft["rolling"];
    if (rolling !== undefined && (!rolling || card.type !== "Character" || ![rolling.accuracy, rolling.doubleCore].every(n => Number.isInteger(n) && n >= 0 && n <= 100))) {
      throw Error("Invalid draft rolling probabilities.");
    }
    const source = input.source as TestDraft["source"];
    if(source!==undefined&&!["local","staged","pending-review","incomplete","preset"].includes(source))throw Error("Invalid testing catalogue source.");
    const publicationStatus=input.publicationStatus as CardPublicationStatus|undefined;
    if(publicationStatus!==undefined&&!["live","pending-review","incomplete"].includes(publicationStatus))throw Error("Invalid testing publication status.");
    return { card, baseCardId, ...(source?{source}:{}), ...(publicationStatus?{publicationStatus}:{}), ...(allowUnresolved?{allowUnresolved:true as const}:{}), authoredRules: {
      play: review.authoredDefinition.play, abilities: review.authoredDefinition.abilities, provenance: review.authoredDefinition.provenance,
    }, ...(rolling ? { rolling: { accuracy: rolling.accuracy, doubleCore: rolling.doubleCore } } : {}) };
  });
  if(catalogue){const output=JSON.stringify(result);validatedLists.set(value,{input:serialized,output,result});validatedLists.set(result,{input:output,output,result});}
  return result;
}

export function testDraftRuntime(key: string, drafts: readonly TestDraft[] = []) {
  const cards = new Map<string, GameCard>();
  const definitions = new Map<string, RuleDefinition>();
  for (const draft of drafts) {
    const { draft: card, authoredDefinition } = validateCardDraft(draft.card, {...draft,testingUnresolved:draft.allowUnresolved===true});
    if (!authoredDefinition) throw Error("Draft rules are unavailable for " + card.id + ".");
    cards.set(card.id, { ...card, id: card.id, catalogId: card.id, testingDraft: key });
    definitions.set(card.id, authoredDefinition);
  }
  return { cards, definitions };
}

/** Explicit editor handoffs win over the captured local/server catalogue. */
export function recipeDrafts(recipe: TestRecipe): TestDraft[] {
  const merged=new Map((recipe.catalogueDrafts??[]).map(draft=>[draft.card.id,draft]));
  for(const draft of recipe.drafts?.cards??[])merged.set(draft.card.id,{...draft,source:"preset"});
  return [...merged.values()];
}
export function testRecipeRuntime(recipe: TestRecipe) {
  return testDraftRuntime(recipe.sessionId,recipeDrafts(recipe));
}
export function catalogueDraft(card: CardDraft, authoredRules: AuthoredRules, source: NonNullable<TestDraft["source"]>, allowUnresolved=false): TestDraft {
  const baseCardId=CONTROLLED_CATALOGUE.some(base=>base.id===card.id)?card.id:undefined;
  return {card,authoredRules,source,baseCardId,...(allowUnresolved?{allowUnresolved:true as const}:{})};
}
