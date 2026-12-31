/** Shared lossless decoder used by the build-time roundtrip and runtime.
 * Reserved ~ tokens only appear in generated rows; literal ~ strings escape
 * as ~~. Exact field equality is checked before any derived token is emitted. */
/** @param {string} name */
export function compactCardSlug(name){return name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
/** @param {string} id */
export function compactCardNumber(id){return Number(/^\w+-(\d+)/.exec(id)?.[1]);}
/**
 * @param {string[]} strings
 * @param {string[]} keys
 * @param {unknown[]} values
 * @returns {Record<string,unknown>}
 */
export function decodeCompactCard(strings,keys,values){
  /** @param {unknown} value @returns {unknown} */
  function decode(value){
    if(Array.isArray(value))return value.map(decode);
    if(typeof value!=="string"||!value.startsWith("~"))return value;
    return value.startsWith("~~")?value.slice(1):strings[Number(value.slice(1))];
  }
  const id=String(decode(values[keys.indexOf("id")]));
  const name=String(decode(values[keys.indexOf("name")]));
  const faction=decode(values[keys.indexOf("faction")]);
  const rawNumber=values[keys.indexOf("number")];
  const number=rawNumber==="~n"?compactCardNumber(id):decode(rawNumber);
  return Object.fromEntries(keys.map((key,index)=>{
    const value=values[index];
    if(key==="art"&&(value==="~aw"||value==="~as"))return [key,"/assets/cards/sets/"+id.split("-")[0]+"/full/"+id+(value==="~aw"?".webp":".svg")];
    if(key==="displayName"&&value==="~dn")return [key,name];
    if(key==="factions"&&value==="~f")return [key,[faction]];
    if(key==="number"&&value==="~n")return [key,number];
    if(key==="slug"&&value==="~sl")return [key,compactCardSlug(name)];
    if(key==="slug"&&value==="~si")return [key,id+"-"+compactCardSlug(name)];
    if(key==="collectorNumber"&&value==="~cn")return [key,String(number)];
    return [key,decode(value)];
  }));
}
