import type {GameCard} from "../game";

/** Only presentation/reference metadata is allowed to bypass a source-controlled release. */
export const LIVE_CARD_FIELDS=["art","source","hasProvidedScan"] as const;
export type LiveCardField=typeof LIVE_CARD_FIELDS[number];
export type LiveCardPatch=Partial<Pick<GameCard,LiveCardField>>;
export function isRepositoryCardArt(value:unknown):value is string{
  return typeof value==="string"&&value.length<=512&&/^\/assets\/[a-z0-9_./ -]+\.(?:png|webp|jpe?g|svg|avif)$/i.test(value)&&!value.includes("..")&&!value.includes("//");
}
export function safeLiveCardPatch(value:unknown):LiveCardPatch{
  if(!value||typeof value!=="object"||Array.isArray(value))return {};
  const record=value as Record<string,unknown>,result:LiveCardPatch={};
  if(isRepositoryCardArt(record.art))result.art=record.art;
  if(typeof record.source==="string"&&record.source.length<=500)result.source=record.source;
  if(typeof record.hasProvidedScan==="boolean")result.hasProvidedScan=record.hasProvidedScan;
  return result;
}
export function liveCardPatchErrors(value:unknown):string[]{
  if(!value||typeof value!=="object"||Array.isArray(value))return ["Expected a metadata patch."];
  const record=value as Record<string,unknown>,safe=safeLiveCardPatch(record);
  const errors=Object.keys(record).filter(key=>!Object.hasOwn(safe,key)).map(key=>key+": not an allowed live metadata field or value.");
  if(!Object.keys(safe).length&&!errors.length)errors.push("No live metadata changes.");
  return errors;
}
export function legacyCardFields(value:Record<string,unknown>,canonical:Record<string,unknown>):string[]{
  const safe=safeLiveCardPatch(value);
  return Object.keys(value).filter(key=>!Object.hasOwn(safe,key)&&!["id","catalogId","constructionIdentity"].includes(key)&&JSON.stringify(value[key])!==JSON.stringify(canonical[key])).sort();
}
