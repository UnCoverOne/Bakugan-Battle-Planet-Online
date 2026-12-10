import {gameSymbolForToken} from "../reference";
import {mechanicsFor} from "./card-set-extensions";
import type {CardDraft} from "./card-authoring";
import type {AuthoredRules} from "./rule-authoring-schema";

export function recognizedCardMechanics(text:string):string[]{
  const found=new Set(mechanicsFor(text));
  if(/\benergiz(?:e|es|ed|ing)\b/i.test(text))found.add("Energize");
  if(/\[(?:Draw|DrawCard)\]/i.test(text))found.add("Draw");
  if(/\[Scan\]|\bScan\b/i.test(text))found.add("Scan");
  return [...found].sort();
}
export function cardTextDiagnostics(draft:CardDraft,rules:AuthoredRules,suggested?:AuthoredRules){
  const recognized=recognizedCardMechanics(draft.effect);
  const recorded=new Set(draft.mechanics.map(m=>m.toLowerCase()));
  const recognizedKeys=new Set(recognized.map(m=>m.toLowerCase()));
  const unknownSymbols=[...new Set((draft.effect.match(/\[[^\]\n]+\]/g)??[]).filter(token=>!gameSymbolForToken(token)))];
  const comparable=(value:unknown):unknown=>{
    if(Array.isArray(value))return value.map(comparable);
    if(value&&typeof value==="object"){
      const record=value as Record<string,unknown>;
      const ability=Array.isArray(record.instructions),instruction=Array.isArray(record.effects)&&typeof record.sourceText==="string";
      return Object.fromEntries(Object.entries(record).filter(([key,item])=>item!==undefined&&!(ability&&key==="id")&&!(instruction&&["id","actions","sourceText"].includes(key))).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,comparable(item)]));
    }
    return value;
  };
  const different=Boolean(suggested&&JSON.stringify(comparable({play:rules.play,abilities:rules.abilities}))!==JSON.stringify(comparable({play:suggested.play,abilities:suggested.abilities})));
  return {recognized,missing:recognized.filter(m=>!recorded.has(m.toLowerCase())),recordedOnly:draft.mechanics.filter(m=>!recognizedKeys.has(m.toLowerCase())),unknownSymbols,different};
}

export function printedTextSegments(text:string,mechanics:readonly string[]){
  const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const words=[...new Set(mechanics.filter(Boolean))].sort((a,b)=>b.length-a.length).map(escape);
  const pattern=new RegExp("(\\[[^\\]\\n]+\\]"+(words.length?"|\\b(?:"+words.join("|")+")\\b":"")+")","gi");
  const keys=new Set(mechanics.map(value=>value.toLowerCase()));
  return text.split(pattern).filter(Boolean).map(value=>({value,kind:value.startsWith("[")?(gameSymbolForToken(value)?"symbol":"unknown"):keys.has(value.toLowerCase())?"mechanic":"text"}));
}
