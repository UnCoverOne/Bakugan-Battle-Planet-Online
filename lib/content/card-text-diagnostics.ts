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
    if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([key,item])=>!["id","actions","sourceText"].includes(key)&&item!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,comparable(item)]));
    return value;
  };
  const different=Boolean(suggested&&JSON.stringify(comparable({play:rules.play,abilities:rules.abilities}))!==JSON.stringify(comparable({play:suggested.play,abilities:suggested.abilities})));
  return {recognized,missing:recognized.filter(m=>!recorded.has(m.toLowerCase())),recordedOnly:draft.mechanics.filter(m=>!recognizedKeys.has(m.toLowerCase())),unknownSymbols,different};
}
