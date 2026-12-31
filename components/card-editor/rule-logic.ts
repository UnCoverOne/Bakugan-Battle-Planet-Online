import {defaultRuleValue,isRuleObject,resolveRuleSchema,ruleSchema,ruleVariantLabel,ruleVariants,selectRuleVariant,validateRuleValue,type AuthoredRules,type RuleSchema} from "../../lib/content/rule-authoring-schema";

export type RulePath=(string|number)[];
export const rootSchema:RuleSchema={kind:"object",fields:[{name:"play",schema:ruleSchema("CardPlayDefinition"),optional:false},{name:"abilities",schema:{kind:"array",item:ruleSchema("AbilityDefinition")},optional:false},{name:"provenance",schema:ruleSchema("RuleProvenance"),optional:false}]};
const labels:Record<string,string>={power:"B-Power",damage:"Damage",frost:"FrostStrike",turn:"This turn",controller:"Controller",opponent:"Opponent",always:"Always",spell:"On resolution",triggered:"Triggered ability",static:"Static ability",character:"Character ability",activated:"Activated ability","pre-payment":"Before payment",VICTOR_DECLARED:"Victor declared",BAKUGAN_OPENED:"Bakugan opens",FUSION_COMPLETED:"Fusion completed",CARD_PLAYED:"Card played",targetBakuganId:"Selected Bakugan",sourceBakuganId:"Source Bakugan",targetChoiceId:"Target reference",choiceId:"Choice reference",repeatWhileSelected:"Repeat while selected",whenTrue:"Then",whenFalse:"Otherwise",replaceWith:"Replacement effects",costModifiers:"Cost modifiers",components:"Cost components",interveningCondition:"Trigger requirement"};
export const human=(value:string)=>labels[value]??value.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[-_]/g," ").toLowerCase().replace(/^./,s=>s.toUpperCase());
export const pathKey=(path:RulePath)=>JSON.stringify(path);
export const readPath=(root:unknown,path:RulePath):unknown=>path.reduce<unknown>((current,key)=>Array.isArray(current)&&typeof key==="number"?current[key]:isRuleObject(current)&&typeof key==="string"?current[key]:undefined,root);
export function writePath(root:AuthoredRules,path:RulePath,value:unknown):AuthoredRules{
  function visit(current:unknown,index:number):unknown{
    if(index===path.length)return value;
    const key=path[index];
    if(Array.isArray(current)&&typeof key==="number")return current.map((item,i)=>i===key?visit(item,index+1):item);
    if(isRuleObject(current)&&typeof key==="string"){
      const next={...current};
      if(index===path.length-1&&value===undefined)delete next[key];else next[key]=visit(current[key],index+1);
      return next;
    }
    return current;
  }
  return visit(root,0) as AuthoredRules;
}
export function objectSchema(schema:RuleSchema,value:unknown):Extract<RuleSchema,{kind:"object"}>|undefined{
  const node=resolveRuleSchema(schema);
  if(node.kind==="object")return node;
  if(node.kind!=="union")return undefined;
  const variants=ruleVariants(node),index=selectRuleVariant(variants,value);
  if(index<0)return undefined;
  const selected=resolveRuleSchema(variants[index]);return selected.kind==="object"?selected:undefined;
}
export function schemaAt(root:AuthoredRules,path:RulePath):RuleSchema|undefined{
  let schema:RuleSchema=rootSchema;let value:unknown=root;
  for(const key of path){
    const node=resolveRuleSchema(schema);
    if(typeof key==="number"&&node.kind==="array")schema=node.item;
    else if(typeof key==="string"){
      const field=objectSchema(schema,value)?.fields.find(item=>item.name===key);if(!field)return undefined;schema=field.schema;
    }else return undefined;
    value=readPath(value,[key]);
  }
  return schema;
}
const listFields=new Set(["instructions","choices","effects","whenTrue","whenFalse","replaceWith","components","costModifiers"]);
const singleFields=new Set(["trigger","condition","interveningCondition"]);
export function visualFields(schema:RuleSchema,value:unknown){
  return (objectSchema(schema,value)?.fields??[]).filter(field=>{
    if(listFields.has(field.name))return resolveRuleSchema(field.schema).kind==="array";
    return singleFields.has(field.name);
  }).sort((a,b)=>fieldOrder(a.name)-fieldOrder(b.name));
}
const priorities=["kind","event","relationship","source","trigger","interveningCondition","condition","costModifiers","choices","selector","label","timing","chooser","owner","stat","keyword","amount","value","minimum","maximum","targetChoiceId","scope","playerScope","duration","effects","whenTrue","whenFalse","replaceWith","components","instructions"];
export function fieldOrder(name:string){const index=priorities.indexOf(name);return index===-1?100:index;}
export const uid=(prefix:string)=>prefix+"-"+crypto.randomUUID().slice(0,12);
export function newRuleEntry(schema:RuleSchema):unknown{
  if(schema.kind==="ref"&&schema.name==="AbilityDefinition")return {id:uid("ability"),kind:"spell",instructions:[newRuleEntry(ruleSchema("RuleInstruction"))]};
  if(schema.kind==="ref"&&schema.name==="RuleInstruction")return {id:uid("instruction"),condition:{kind:"always"},choices:[],effects:[],actions:[],sourceText:""};
  return defaultRuleValue(schema);
}
export function duplicateRuleEntry(schema:RuleSchema,value:unknown):unknown{
  if(!isRuleObject(value))return structuredClone(value);
  const copy=structuredClone(value);
  if(schema.kind==="ref"&&schema.name==="AbilityDefinition"){
    copy.id=uid("ability");if(Array.isArray(copy.instructions))copy.instructions=copy.instructions.map(instruction=>duplicateRuleEntry(ruleSchema("RuleInstruction"),instruction));
  }else if(schema.kind==="ref"&&schema.name==="RuleInstruction")copy.id=uid("instruction");
  return copy;
}
export function variantTitle(schema:RuleSchema,variants:RuleSchema[]){
  const name=ruleVariantLabel(schema),node=resolveRuleSchema(schema);
  if(node.kind!=="object"||variants.filter(item=>ruleVariantLabel(item)===name).length<2)return human(name);
  const literals=node.fields.filter(field=>field.name!=="kind"&&resolveRuleSchema(field.schema).kind==="literal");
  return human(name)+(literals.length?" · "+literals.map(field=>human(field.name)+": "+human(String((resolveRuleSchema(field.schema) as {value:unknown}).value))).join(", "):" · "+node.fields.filter(field=>field.name!=="kind"&&!field.optional).map(field=>human(field.name)).join(", "));
}
export function mechanicCategory(schema:RuleSchema){
  const name=ruleVariantLabel(schema);
  if(/conditional|sequence|schedule|replacement|prevention|trigger|continuous|watch-turn|coin-flip/.test(name))return "Control flow";
  if(/energy|^cost|recharge|energize/.test(name))return "Energy & costs";
  if(/stat|attack|reroll|armor|fusion|keyword|bakucore/.test(name))return "Bakugan & BakuCores";
  if(/draw|discard|reveal|search|deck|play|copy|negate|move/.test(name))return "Cards & zones";
  return "Other mechanics";
}
/** When explicitly replacing a variant, keep only values accepted by its schema. Never silently reinterpret a field. */
export function replaceVariant(schema:RuleSchema,previous:unknown):unknown{
  const next=defaultRuleValue(schema),node=resolveRuleSchema(schema);
  if(!isRuleObject(next)||!isRuleObject(previous)||node.kind!=="object")return next;
  for(const field of node.fields){if(field.name==="kind"||previous[field.name]===undefined)continue;
    if(validateRuleValue(field.schema,previous[field.name]).length===0)next[field.name]=structuredClone(previous[field.name]);
  }
  return next;
}
export function describeValue(value:unknown,depth=0):string{
  if(depth>3)return "Expression";
  if(value===undefined||value===null)return "Not set";
  if(typeof value==="boolean")return value?"Yes":"No";
  if(typeof value==="string")return human(value);
  if(typeof value==="number")return String(value);
  if(Array.isArray(value))return value.map(item=>describeValue(item,depth+1)).join(", ")||"None";
  if(!isRuleObject(value))return "Value";
  if(value.kind==="previous-result")return "Previous result · "+describeValue(value.property,depth+1);
  if(value.kind==="compare-number")return [value.left,value.operator,value.right].map(item=>typeof item==="string"?item:describeValue(item,depth+1)).join(" ");
  if(value.kind==="count")return "Count "+describeValue(value.source,depth+1)+(value.owner?" · "+describeValue(value.owner,depth+1):"");
  const parts=Object.entries(value).filter(([key])=>key!=="kind"&&key!=="actions").slice(0,4).map(([key,item])=>human(key)+": "+describeValue(item,depth+1));
  return [value.kind?human(String(value.kind)):"",...parts].filter(Boolean).join(" · ");
}
export function summary(value:unknown,choiceNames:Record<string,string>={}):{title:string;detail:string}{
  if(!isRuleObject(value))return {title:describeValue(value),detail:""};
  const {kind,event,selector,amount,stat,scope,duration}=value;
  const v=(key:string)=>describeValue(value[key]);
  const refs=Object.entries(value).filter(([key,item])=>typeof item==="string"&&(/ChoiceId$/.test(key)||key==="choiceId"||key==="repeatWhileSelected" )).map(([,item])=>choiceNames[String(item)]??human(String(item)));
  const contextual=[scope?human(String(scope)):null,value.playerScope?v("playerScope"):null,...refs,duration?v("duration"):null].filter(Boolean).join(" · ");
  if(event&&value.relationship)return {title:"When "+human(String(event)).toLowerCase(),detail:[v("relationship"),value.source?"This card":null,value.optional?"Optional":null,value.limit?describeValue(value.limit):null].filter(Boolean).join(" · ")};
  if(selector)return {title:typeof value.label==="string"&&value.label.trim()?value.label:"Select "+human(String(selector)).toLowerCase(),detail:[v("timing"),v("chooser"),value.owner?v("owner"):value.targetOwner?v("targetOwner"):null,value.minimum!==undefined||value.maximum!==undefined?`${value.minimum===undefined?"?":v("minimum")}–${value.maximum===undefined?"?":v("maximum")}`:null,value.optional?"Optional":null].filter(Boolean).join(" · ")};
  if(Array.isArray(value.instructions))return {title:human(String(kind)),detail:`${value.instructions.length} instruction${value.instructions.length===1?"":"s"}`};
  if(Array.isArray(value.effects)&&Array.isArray(value.choices))return {title:value.effects.length?value.effects.slice(0,2).map(effect=>summary(effect,choiceNames).title).join(" → ")+(value.effects.length>2?" +"+(value.effects.length-2)+" more":""):"Empty instruction",detail:value.repeatWhileSelected?"Repeat while selected":value.independentChoices?"Independent choices":""};
  if(kind==="draw")return {title:`Draw ${describeValue(amount)} card${amount===1?"":"s"}`,detail:contextual};
  if(kind==="modify-stat")return {title:`${typeof amount==="number"&&amount>0?"+":""}${describeValue(amount)} ${human(String(stat))}`,detail:contextual};
  if(kind==="set-stat")return {title:`Set ${human(String(stat))} to ${v("value")}`,detail:contextual};
  if(kind==="expression")return {title:describeValue(value.expression),detail:"Expression"};
  if(kind==="conditional")return {title:"Conditional effect",detail:value.replacement?"Replacement":""};
  if(kind==="sequence")return {title:"Sequence",detail:""};
  if(kind==="move")return {title:`${v("verb")} ${v("amount")} ${v("object").toLowerCase()}`,detail:contextual};
  const excluded=new Set(["kind","id","sourceText","actions","condition","effects","choices","whenTrue","whenFalse","replaceWith","components","instructions","duration","scope","playerScope"]);
  const extras=Object.entries(value).filter(([key])=>!excluded.has(key)&&!key.endsWith("ChoiceId")&&key!=="choiceId").slice(0,4).map(([key,item])=>`${human(key)}: ${describeValue(item)}`);
  return {title:kind?human(String(kind)):"Properties",detail:[...extras,contextual].filter(Boolean).join(" · ")};
}
export function choiceLabels(rules:AuthoredRules,abilityIndex?:number):Record<string,string>{
  const definitions=[...rules.play.choices,...(abilityIndex===undefined?[]:rules.abilities[abilityIndex]?.instructions.flatMap(instruction=>instruction.choices)??[])];
  const result:Record<string,string>={};for(const choice of definitions){const label=choice.label||human(choice.selector);const id=String(choice.id);result[id]=result[id]&&result[id]!==label?human(id)+" (multiple choices)":label;}
  return result;
}
/** A conservative guard for destructive structural changes: choice slots are shared with the engine, not arbitrary IDs. */
export function hasChoiceDependencies(value:unknown):boolean{
  if(Array.isArray(value))return value.some(hasChoiceDependencies);
  if(!isRuleObject(value))return false;
  return Object.entries(value).some(([key,item])=>key!=="actions"&&((key==="choices"&&Array.isArray(item)&&item.length>0)||(key==="selector"&&typeof item==="string")||(/ChoiceId$/.test(key)||key==="choiceId"||key==="repeatWhileSelected"||item==="previous-result")||hasChoiceDependencies(item)));
}
export function issuePath(rules:AuthoredRules,message:string):RulePath|undefined{
  const prefix=message.match(/^(Abilities|Play|Provenance)(?=\[|\.|:)/);if(prefix){
    const path:RulePath=[prefix[1].toLowerCase()];const suffix=message.slice(prefix[0].length).split(":")[0];
    for(const match of suffix.matchAll(/\[(\d+)\]|\.([A-Za-z][A-Za-z0-9]*)/g))path.push(match[1]!==undefined?Number(match[1]):match[2]);
    if(path[0]==="abilities"&&typeof path[1]!=="number")return undefined;
    const visual:RulePath=[];let current:RulePath=[];for(const part of path){current=[...current,part];if(typeof part==="number"||part==="play"||part==="provenance"||typeof part==="string"&&singleFields.has(part))visual.splice(0,visual.length,...current);}
    if(visual.length&&readPath(rules,visual)!==undefined&&schemaAt(rules,visual))return visual;
  }
  for(let i=0;i<rules.abilities.length;i++){const ability=rules.abilities[i];if(message.startsWith(ability.id+":"))return ["abilities",i];const j=ability.instructions.findIndex(item=>message.startsWith(item.id+":"));if(j>=0)return ["abilities",i,"instructions",j];}
}
