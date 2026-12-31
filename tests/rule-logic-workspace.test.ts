import assert from "node:assert/strict";
import test from "node:test";
import {ruleSchema,ruleVariants,synchronizeRuleAliases,validateRuleValue,type AuthoredRules} from "../lib/content/rule-authoring-schema";
import {choiceLabels,duplicateRuleEntry,hasChoiceDependencies,issuePath,newRuleEntry,readPath,replaceVariant,schemaAt,summary,variantTitle,visualFields,writePath} from "../components/card-editor/rule-logic";

const fixture=():AuthoredRules=>({play:{choices:[],costModifiers:[],evolvesFrom:[],sourceZones:["hand"]},provenance:{authorityOrder:[],citations:[],reviewed:false},abilities:[{id:"ability-example",kind:"spell",instructions:[{id:"instruction-example",sourceText:"Illustrative rule",condition:{kind:"always"},choices:[],effects:[{kind:"conditional",condition:{kind:"turbo"},whenTrue:[{kind:"draw",amount:2}],whenFalse:[{kind:"draw",amount:1}]}],actions:[]}]}]});

test("nested branch paths edit one effect without altering other instructions or the input",()=>{
 const initial=fixture(),path=["abilities",0,"instructions",0,"effects",0,"whenTrue",0];
 const schema=schemaAt(initial,path);assert.ok(schema);assert.equal(validateRuleValue(schema,{kind:"draw",amount:3}).length,0);
 const next=synchronizeRuleAliases(writePath(initial,path,{kind:"draw",amount:3}));
 assert.deepEqual(readPath(initial,path),{kind:"draw",amount:2});assert.deepEqual(readPath(next,path),{kind:"draw",amount:3});
 assert.deepEqual(readPath(next,["abilities",0,"instructions",0,"effects",0,"whenFalse",0]),{kind:"draw",amount:1});
 assert.deepEqual(next.abilities[0].instructions[0].effects,next.abilities[0].instructions[0].actions);
 assert.equal(issuePath(next,"Abilities[0].instructions[0].effects[0].whenTrue[0].amount: Invalid value")?.join("."),path.join("."));
});
test("visual structural fields follow gameplay hierarchy and retain optional else branches",()=>{
 const rule=fixture(),instruction=rule.abilities[0].instructions[0],effect=instruction.effects[0];
 assert.deepEqual(visualFields(ruleSchema("RuleInstruction"),instruction).map(field=>field.name),["condition","choices","effects"]);
 assert.deepEqual(visualFields(ruleSchema("RuleAction"),effect).map(field=>field.name),["condition","whenTrue","whenFalse"]);
 const withoutElse=writePath(rule,["abilities",0,"instructions",0,"effects",0,"whenFalse"],undefined);
 assert.equal(readPath(withoutElse,["abilities",0,"instructions",0,"effects",0,"whenFalse"]),undefined);
 assert.ok(schemaAt(withoutElse,["abilities",0,"instructions",0,"effects",0,"whenFalse"]));
});
test("schema-generated picker includes every effect and disambiguates variants",()=>{
 for(const name of ["RuleAction","RuleCondition","CostEffect"]){const variants=ruleVariants(ruleSchema(name));assert.ok(variants.length>1);for(const variant of variants)assert.ok(variantTitle(variant,variants).length);}
 const variants=ruleVariants(ruleSchema("RuleAction"));const title=variants.map(variant=>variantTitle(variant,variants));assert.equal(new Set(title).size,title.length);
 const draw=variants.find(variant=>variantTitle(variant,variants)==="Draw");assert.ok(draw);
 assert.deepEqual(replaceVariant(draw,{kind:"energize",amount:2,source:"hand",enters:"charged",playerScope:"opponent"}),{kind:"draw",amount:2,playerScope:"opponent"});
});
test("new and duplicated abilities receive distinct IDs without rewriting typed choice slots",()=>{
 const existing=fixture().abilities[0],schema=ruleSchema("AbilityDefinition"),copy=duplicateRuleEntry(schema,existing) as typeof existing;
 assert.notEqual(copy.id,existing.id);assert.notEqual(copy.instructions[0].id,existing.instructions[0].id);assert.deepEqual(copy.instructions[0].effects,existing.instructions[0].effects);
 const fresh=newRuleEntry(schema) as typeof existing;assert.equal(fresh.instructions[0].condition.kind,"always");assert.equal(fresh.instructions[0].effects.length,0);
 assert.ok(hasChoiceDependencies({kind:"modify-stat",targetChoiceId:"targetBakuganId"}));assert.ok(hasChoiceDependencies({kind:"draw",amount:{kind:"previous-result",property:"card-cost"}}));assert.equal(hasChoiceDependencies({kind:"draw",amount:2}),false);
 assert.equal(summary({kind:"draw",amount:2}).title,"Draw 2 cards");assert.equal(summary({kind:"modify-stat",amount:500,stat:"power",duration:"turn"}).title,"+500 B-Power");assert.deepEqual(choiceLabels(fixture(),0),{});
});
