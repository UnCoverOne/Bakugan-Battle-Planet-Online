import data from "./rule-authoring-schema.generated.json";
import type {RuleDefinition} from "../rules/model";

export type RuleSchema =
  | {kind:"string";pattern?:string}
  | {kind:"number"|"boolean"|"unknown"}
  | {kind:"literal";value:string|number|boolean|null}
  | {kind:"ref";name:string}
  | {kind:"array"|"record";item:RuleSchema}
  | {kind:"union";items:RuleSchema[]}
  | {kind:"object";fields:{name:string;optional:boolean;schema:RuleSchema}[]};
const definitions=data as Record<string,RuleSchema>;
export const ruleSchema=(name:string):RuleSchema=>({kind:"ref",name});
export const isRuleObject=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
export const safeRuleKey=(key:string)=>key.length>0&&key.length<=150&&!["__proto__","constructor","prototype"].includes(key);
export function resolveRuleSchema(schema:RuleSchema):RuleSchema{
  if(schema.kind!=="ref")return schema;
  const next=definitions[schema.name];
  if(!next)throw Error("Unknown authoring schema: "+schema.name);
  return resolveRuleSchema(next);
}
export function ruleVariants(schema:RuleSchema):RuleSchema[]{
  const node=resolveRuleSchema(schema);
  return node.kind==="union"?node.items.flatMap(ruleVariants):[node];
}
export function ruleVariantLabel(schema:RuleSchema):string{
  const node=resolveRuleSchema(schema);
  if(node.kind==="literal")return String(node.value);
  if(node.kind==="object"){
    const discriminator=node.fields.find(f=>f.name==="kind");
    return discriminator?ruleVariants(discriminator.schema).map(ruleVariantLabel).join(" / "):"Structured value";
  }
  return node.kind==="number"?"Fixed number":node.kind==="boolean"?"Boolean":node.kind==="array"?"List":node.kind;
}
export function selectRuleVariant(items:RuleSchema[],value:unknown):number{
  let fallback=-1,matchedKind=-1,matchedScore=-Infinity;
  for(let i=0;i<items.length;i++){
    const node=resolveRuleSchema(items[i]);
    if(node.kind==="literal"&&Object.is(node.value,value))return i;
    if((node.kind==="number"&&typeof value==="number")||(node.kind==="string"&&typeof value==="string")||(node.kind==="boolean"&&typeof value==="boolean")||(node.kind==="array"&&Array.isArray(value)))return i;
    if(node.kind==="record"&&isRuleObject(value))fallback=i;
    if(node.kind==="object"&&isRuleObject(value)){
      const discriminator=node.fields.find(f=>f.name==="kind");
      if(discriminator){
        if(ruleVariants(discriminator.schema).some(s=>s.kind==="literal"&&s.value===value.kind)){
          let score=0;
          for(const field of node.fields){
            if(field.name==="kind")continue;
            const variants=ruleVariants(field.schema),present=value[field.name]!==undefined;
            if(!present){if(!field.optional)score--;continue;}
            if(variants.every(s=>s.kind==="literal"))score+=variants.some(s=>s.kind==="literal"&&Object.is(s.value,value[field.name]))?2:-4;
          }
          if(score>matchedScore){matchedKind=i;matchedScore=score;}
        }
      }else if(fallback<0)fallback=i;
    }
  }
  return matchedKind>=0?matchedKind:fallback;
}
export function defaultRuleValue(schema:RuleSchema,depth=0):unknown{
  if(depth>32)throw Error("Rule type requires an explicit value.");
  const node=resolveRuleSchema(schema);
  switch(node.kind){
    case "literal":return node.value;
    case "number":return 0;
    case "boolean":return false;
    case "string":return "";
    case "array":return [];
    case "record":return {};
    case "union":return defaultRuleValue(node.items[0],depth+1);
    case "object":return Object.fromEntries(node.fields.filter(f=>!f.optional).map(f=>[f.name,defaultRuleValue(f.schema,depth+1)]));
    default:return null;
  }
}
export function validateRuleValue(schema:RuleSchema,value:unknown,path="Rules"):string[]{
  const errors:string[]=[];let budget=12000;
  const visit=(input:RuleSchema,v:unknown,p:string,depth:number)=>{
    if(errors.length>=100)return;
    if(--budget<0||depth>48){if(!errors.includes("Rule definition exceeds the authoring complexity limit."))errors.push("Rule definition exceeds the authoring complexity limit.");return;}
    const node=resolveRuleSchema(input);
    const invalid=(message:string)=>errors.push(p+": "+message);
    switch(node.kind){
      case "literal":if(!Object.is(node.value,v))invalid("Expected "+String(node.value));break;
      case "string":if(typeof v!=="string"||(node.pattern&&!new RegExp(node.pattern).test(v)))invalid("Invalid text value");break;
      case "number":if(typeof v!=="number"||!Number.isFinite(v))invalid("Enter a finite number");break;
      case "boolean":if(typeof v!=="boolean")invalid("Expected a boolean");break;
      case "union":{
        const items=ruleVariants(node),index=selectRuleVariant(items,v);
        if(index<0)invalid("Unsupported value or instruction kind");
        else visit(items[index],v,p,depth+1);
        break;
      }
      case "array":if(!Array.isArray(v))invalid("Expected a list");else if(v.length>500)invalid("List is too long");else v.forEach((item,i)=>visit(node.item,item,p+"["+i+"]",depth+1));break;
      case "record":if(!isRuleObject(v))invalid("Expected a keyed object");else for(const [key,item] of Object.entries(v)){if(!safeRuleKey(key))invalid("Invalid field name");else visit(node.item,item,p+"."+key,depth+1);}break;
      case "object":{
        if(!isRuleObject(v)){invalid("Expected a structured value");break;}
        const keys=new Set(node.fields.map(f=>f.name));
        for(const key of Object.keys(v))if(v[key]!==undefined&&!keys.has(key))invalid("Unsupported field "+key);
        for(const field of node.fields){
          if(v[field.name]===undefined){if(!field.optional)invalid("Missing "+field.name);}
          else visit(field.schema,v[field.name],p+"."+field.name,depth+1);
        }
        break;
      }
    }
  };
  visit(schema,value,path,0);return errors;
}
export type AuthoredRules=Pick<RuleDefinition,"play"|"abilities"|"provenance">;
export function authoredRulesFromDefinition(definition:RuleDefinition):AuthoredRules{
  const {play,abilities,provenance}=structuredClone(definition);
  return synchronizeRuleAliases({play,abilities,provenance:{...provenance,reviewed:false}});
}
/** One editable instruction list. The legacy actions alias is always derived. */
export function synchronizeRuleAliases<T>(value:T,depth=0):T{
  if(depth>48)throw Error("Rule definition exceeds the authoring complexity limit.");
  if(Array.isArray(value))return value.map(item=>synchronizeRuleAliases(item,depth+1)) as T;
  if(!isRuleObject(value))return value;
  const next=Object.fromEntries(Object.entries(value).map(([key,item])=>[key,synchronizeRuleAliases(item,depth+1)]));
  if(Array.isArray(next.effects)&&Array.isArray(next.choices)&&typeof next.sourceText==="string"&&typeof next.id==="string")next.actions=structuredClone(next.effects);
  return next as T;
}
export function validateAuthoredRules(value:unknown, allowUnresolved=false):string[]{
  if(!isRuleObject(value))return ["Rules: expected an authored definition."];
  const errors=[
    ...validateRuleValue(ruleSchema("CardPlayDefinition"),value.play,"Play"),
    ...validateRuleValue({kind:"array",item:ruleSchema("AbilityDefinition")},value.abilities,"Abilities"),
    ...validateRuleValue(ruleSchema("RuleProvenance"),value.provenance,"Provenance"),
  ];
  if(errors.length)return errors;
  const rules=value as AuthoredRules;
  const ids=new Set<string>();
  for(const ability of rules.abilities){
    if(!ability.id.trim()||ids.has(ability.id))errors.push("Ability IDs must be nonempty and unique.");
    ids.add(ability.id);
    if(ability.kind==="triggered"&&!ability.trigger)errors.push(ability.id+": triggered abilities require a trigger.");
    if(!ability.instructions.length)errors.push(ability.id+": at least one instruction is required.");
    const instructions=new Set<string>();
    for(const instruction of ability.instructions){
      if(!instruction.id.trim()||instructions.has(instruction.id))errors.push(ability.id+": instruction IDs must be nonempty and unique.");
      instructions.add(instruction.id);
      if(!instruction.effects.length)errors.push(instruction.id+": no executable effect.");
    }
  }
  const walk=(item:unknown)=>{
    if(Array.isArray(item)){item.forEach(walk);return;}
    if(!isRuleObject(item))return;
    if(!allowUnresolved&&(item.kind==="unsupported"||item.kind==="printed"))errors.push("Unsupported or unresolved rule: "+String(item.text??item.code??""));
    for(const [key,child] of Object.entries(item))if(key!=="actions")walk(child);
  };
  walk(rules.play);walk(rules.abilities);
  return [...new Set(errors)].slice(0,100);
}
