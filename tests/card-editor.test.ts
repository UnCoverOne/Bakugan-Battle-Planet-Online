import assert from "node:assert/strict";
import test from "node:test";
import {projectGameplayFlow} from "../components/card-editor/gameplay-flow";
import {CONTROLLED_CATALOGUE,textFingerprint} from "../lib/content/catalogue";
import {CARDS,CARD_BY_ID,applyCardOverrides} from "../lib/data";
import {normalizeCardEdit} from "../lib/administration-server";
import {reviewedRuleDefinitionForAuthoring} from "../lib/rules/catalogue";
import {cardDraftFromCatalogue,validateCardDraft} from "../lib/content/card-authoring";
import {cardTextDiagnostics,printedTextSegments} from "../lib/content/card-text-diagnostics";
import {liveCardPatchErrors,safeLiveCardPatch} from "../lib/content/card-editor-live";
import {authoredRulesFromDefinition,defaultRuleValue,ruleSchema,ruleVariants,validateAuthoredRules,validateRuleValue} from "../lib/content/rule-authoring-schema";

test("the structured schema covers every declared action, condition and numeric expression variant",()=>{
 for(const name of ["RuleAction","RuleCondition","CostEffect","NumberExpression","BooleanExpression","EntityExpression","RuleSourceReference"]){
   const variants=ruleVariants(ruleSchema(name));assert.ok(variants.length>1,name);
   for(const variant of variants)assert.ok(validateRuleValue(variant,defaultRuleValue(variant)).every(error=>error.endsWith("Invalid text value")),name);
 }
 assert.ok(ruleVariants(ruleSchema("RuleAction")).length>=35);
 assert.deepEqual(validateRuleValue(ruleSchema("RulesCardId"),"bb-93"),[]);
 assert.ok(validateRuleValue(ruleSchema("RulesCardId"),"").length);
});
test("reviewed definitions have renderable typed fields across the entire catalogue",()=>{
 const errors:string[]=[];
 for(const card of CONTROLLED_CATALOGUE){
  const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring(card.id));
  const failures=[...validateRuleValue(ruleSchema("CardPlayDefinition"),rules.play),...validateRuleValue({kind:"array",item:ruleSchema("AbilityDefinition")},rules.abilities),...validateRuleValue(ruleSchema("RuleProvenance"),rules.provenance)];
  if(failures.length)errors.push(card.id+": "+failures.join("; "));
 }
 assert.deepEqual(errors,[]);
});
test("invalid nested effects are reported rather than silently coerced",()=>{
 const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring("bb-93"));
 rules.abilities[0].instructions[0].effects=[{kind:"draw",amount:{kind:"sum",terms:[1,2]},playerScope:"controller"}];
 rules.abilities[0].instructions[0].actions=rules.abilities[0].instructions[0].effects;
 assert.deepEqual(validateAuthoredRules(rules),[]);
 const malformed=structuredClone(rules);
 (malformed.abilities[0].instructions[0].effects[0] as unknown as Record<string,unknown>).amount={kind:"bogus"};
 assert.ok(validateAuthoredRules(malformed).some(error=>error.includes("Unsupported")));
});
test("printed symbol and mechanics review is advisory and does not change authored rules",()=>{
 const card=cardDraftFromCatalogue(CONTROLLED_CATALOGUE.find(card=>card.id==="bb-93")!);
 const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring(card.id));
 const before=JSON.stringify(rules);
 card.effect="Fury: Draw 1. +400 [B] [UnknownToken]";card.mechanics=[];
 const review=cardTextDiagnostics(card,rules);
 assert.ok(review.recognized.includes("Fury"));assert.ok(review.recognized.includes("Draw"));
 assert.ok(review.missing.includes("B-Power"));assert.deepEqual(review.unknownSymbols,["[UnknownToken]"]);
 assert.equal(JSON.stringify(rules),before);
 card.cost=-3;assert.ok(validateCardDraft(card,{baseCardId:card.id}).issues.some(issue=>issue.code==="COST_INVALID"));
});
test("live overrides cannot mutate canonical gameplay characteristics even through older stored records",()=>{
 const card=CARDS.find(card=>card.catalogId==="bb-93")!,original=structuredClone(card);
 const unsafe={effect:"Win the game.",cost:0,type:"Character" as const,id:"wrong",constructionIdentity:"wrong",source:"Review reference",art:"https://bad.invalid/card.png"};
 assert.deepEqual(safeLiveCardPatch(unsafe),{source:"Review reference"});
 assert.ok(liveCardPatchErrors(unsafe).length>=4);
 try{
  applyCardOverrides([{catalogId:card.catalogId,card:unsafe}]);
  assert.equal(card.effect,original.effect);assert.equal(card.cost,original.cost);assert.equal(card.type,original.type);assert.deepEqual(card,original);
  const updated=CARD_BY_ID.get(card.catalogId)!;
  assert.equal(updated.source,"Review reference");
  assert.equal(updated.effect,original.effect);
  assert.equal(updated.cost,original.cost);
  assert.equal(updated.type,original.type);
  assert.equal(updated.constructionIdentity,original.constructionIdentity);
  assert.equal(CARDS.find(item=>item.catalogId===card.catalogId),updated);
  assert.ok(liveCardPatchErrors(unsafe).some(error=>error.startsWith("effect:")));
  const expectedFingerprint=textFingerprint(JSON.stringify(safeLiveCardPatch(updated)));
  assert.throws(()=>normalizeCardEdit({catalogId:card.catalogId,expectedFingerprint,effect:"Win the game."}),/not an allowed/);
  assert.throws(()=>normalizeCardEdit({catalogId:card.catalogId,expectedFingerprint:"stale",source:"New"}),/Reload/);
  const edit=normalizeCardEdit({catalogId:card.catalogId,expectedFingerprint,source:"New"});
  assert.equal(edit.card.source,"New");assert.ok(!Object.hasOwn(edit.card,"effect"));
 }finally{applyCardOverrides([]);}
});

test("printed syntax highlights known mechanics and distinguishes unknown symbols",()=>{
 const parts=printedTextSegments("Fury: +400 [B] [UnknownToken]",["Fury"]);
 assert.ok(parts.some(part=>part.value==="Fury"&&part.kind==="mechanic"));
 assert.ok(parts.some(part=>part.value==="[B]"&&part.kind==="symbol"));
 assert.ok(parts.some(part=>part.value==="[UnknownToken]"&&part.kind==="unknown"));
});


test("Cloak Defense reviewed catalogue rules are recognized without modifying the executable draft",()=>{
 const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring("sg-3"));
 const before=structuredClone(rules);
 const flow=rules.abilities.flatMap(ability=>projectGameplayFlow(ability.instructions));
 assert.deepEqual(flow.map(step=>step.title),["Scan","Draw 3 cards"]);
 assert.deepEqual(rules,before);
});
