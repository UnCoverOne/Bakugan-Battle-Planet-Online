import {CARDS,CORES,BAKUGAN} from "./data";
type Change={label:string;before:unknown;after:unknown};
const labels:Record<string,string>={cardIds:"Main Deck",bakuganIds:"Bakugan",coreIds:"BakuCores",deckSize:"Main Deck size",restrictions:"Card restrictions",enabled:"Enabled",visibility:"Visibility",gainDb:"Gain (dB)",durationMs:"Duration (ms)",leadInFadeMs:"Lead-in fade (ms)",intenseLeadInMs:"Intense lead-in (ms)"};
const name=(id:string)=>CARDS.find(c=>c.catalogId===id||c.id===id)?.displayName??BAKUGAN.find(b=>b.id===id)?.name??CORES.find(c=>c.id===id||c.catalogId===id)?.name??id;
const counts=(value:unknown)=>{const result=new Map<string,number>();if(Array.isArray(value))for(const item of value)if(typeof item==="string")result.set(item,(result.get(item)??0)+1);return result;};
const readable=(key:string,value:unknown)=>{if(key==="restrictions"&&Array.isArray(value))return value.map(r=>`${name(String(r.catalogId??r.constructionIdentity))}: ${r.limit===0?"Banned":r.limit+" copies"}${r.reason?" — "+r.reason:""}`).join("\n")||"None";return value;};
export function auditDifferences(before:Record<string,unknown>|null,after:Record<string,unknown>|null):Change[]{
 const changes:Change[]=[];
 for(const key of new Set([...Object.keys(before??{}),...Object.keys(after??{})])){
  const a=before?.[key],b=after?.[key];if(JSON.stringify(a)===JSON.stringify(b))continue;
  if(["cardIds","bakuganIds","coreIds"].includes(key)){const left=counts(a),right=counts(b);for(const id of new Set([...left.keys(),...right.keys()]))if((left.get(id)??0)!==(right.get(id)??0))changes.push({label:`${labels[key]} · ${name(id)} (${id})`,before:left.get(id)??0,after:right.get(id)??0});}
  else changes.push({label:labels[key]??key.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,c=>c.toUpperCase()),before:readable(key,a),after:readable(key,b)});
 }
 return changes;
}
export function formatAuditValue(value:unknown):string {return value===undefined?"Not recorded":value===null?"None":typeof value==="boolean"?(value?"Yes":"No"):Array.isArray(value)?value.every(item=>typeof item==="string")?value.join(", "):JSON.stringify(value,null,2):typeof value==="object"?JSON.stringify(value,null,2):String(value);}
