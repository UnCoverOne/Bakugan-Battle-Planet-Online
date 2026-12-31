import registry from "./card-identity-registry.json";

import {canonicalConstructionName,legacyConstructionIdentity,normalizeText} from "./legacy-construction-key.mjs";
export {canonicalConstructionName,legacyConstructionIdentity} from "./legacy-construction-key.mjs";
const reprints:Readonly<Record<string,string>>=registry.reprints;
const legacy:Readonly<Record<string,string|string[]>>=registry.legacy;
const PREFIX="identity:";
const stable=(id:string)=>PREFIX+(Object.hasOwn(reprints,id)?reprints[id]:id);
type IdentityCard={id?:string;catalogId?:string;name?:string;displayName?:string;effect?:string;constructionIdentity?:string};
type ProfileCard=IdentityCard&{type?:string;cost?:number|string;faction?:string;factions?:readonly string[];bPower?:number|null;damage?:number|null;armorRating?:number|null;coreTypes?:readonly string[];evolvesFrom?:string|null;fusionFace?:string;fusionPairId?:string;dropAccuracy?:number;doubleCoreChance?:number};

export function constructionIdentityForCard(card:IdentityCard):string{
  const id=card.catalogId??card.id;
  if(!id)return legacyConstructionIdentity(card);
  // Registered links override old stored identities. New imports persist their
  // reviewed identity, while unrelated printings default to their own ID.
  if(Object.hasOwn(reprints,id))return stable(id);
  if(card.constructionIdentity?.startsWith(PREFIX))return stable(card.constructionIdentity.slice(PREFIX.length));
  return stable(id);
}
export function canonicalRestrictionIdentities(identity:string):string[]{
  if(identity.startsWith(PREFIX))return [stable(identity.slice(PREFIX.length))];
  const ids=Object.hasOwn(legacy,identity)?legacy[identity]:undefined;
  const known=[...(ids===undefined?[]:(Array.isArray(ids)?ids:[ids]).map(stable)),...(bundledLegacy.get(identity)??[]),...(runtimeLegacy.get(identity)??[])];
  return known.length?[...new Set(known)]:[identity];
}

/** Match full printed characteristics, not just name. Explicit reviewed
 * reprint links may differ in wording, but never in physical gameplay stats. */
export function samePrintingProfile(a:ProfileCard,b:ProfileCard,ignoreEffect=false){
  const list=(v:readonly string[]|undefined)=>[...(v??[])].sort().join("|");
  return canonicalConstructionName(a.name||a.displayName||"")===canonicalConstructionName(b.name||b.displayName||"")
    &&(ignoreEffect||normalizeText(a.effect||"")===normalizeText(b.effect||""))
    &&a.type===b.type&&a.cost===b.cost&&a.faction===b.faction&&list(a.factions)===list(b.factions)
    &&(a.bPower??null)===(b.bPower??null)&&(a.damage??null)===(b.damage??null)
    &&(a.armorRating??null)===(b.armorRating??null)&&(a.evolvesFrom??null)===(b.evolvesFrom??null)
    &&list(a.coreTypes)===list(b.coreTypes)&&(a.fusionFace??null)===(b.fusionFace??null)
    &&(a.dropAccuracy??null)===(b.dropAccuracy??null)&&(a.doubleCoreChance??null)===(b.doubleCoreChance??null);
}
export function importedConstructionIdentity(card:ProfileCard,catalogue:readonly ProfileCard[],reprintOf?:string){
  const id=card.catalogId??card.id??"";
  if(reprintOf){
    const target=catalogue.find(c=>(c.catalogId??c.id)===reprintOf);
    if(!target||reprintOf===id||card.fusionPairId||target.fusionPairId||!samePrintingProfile(card,target,true))
      throw new Error("Reprint target must be an existing card with identical gameplay characteristics (Fusion pairs require catalogue review).");
    const identity=constructionIdentityForCard(target);
    if(Object.hasOwn(reprints,id)&&identity!==stable(id))throw new Error("Registered reprint identity cannot be changed through import.");
    return identity;
  }
  if(Object.hasOwn(reprints,id))return stable(id);
  const matches=card.fusionPairId?[]:catalogue.filter(c=>(c.catalogId??c.id)!==id&&!c.fusionPairId&&samePrintingProfile(card,c));
  const identities=[...new Set(matches.map(constructionIdentityForCard))];
  return identities.length===1?identities[0]:stable(id);
}
export function potentialReprints(card:ProfileCard,catalogue:readonly ProfileCard[]){
  return catalogue.filter(other=>(other.catalogId??other.id)!==(card.catalogId??card.id)&&!other.fusionPairId&&!card.fusionPairId&&samePrintingProfile(card,other,true)&&constructionIdentityForCard(other)!==constructionIdentityForCard(card));
}

/** Only approved live printings contribute sets to meta eligibility. The
 * registry is refreshed atomically alongside the application's catalogue. */
const bundledLegacy=new Map<string,Set<string>>();
const runtimeLegacy=new Map<string,Set<string>>();
function addLegacy(index:Map<string,Set<string>>,key:string,identity:string){
  let group=index.get(key);if(!group)index.set(key,group=new Set());
  group.add(identity);
}
/** Register the frozen source catalogue before live overrides are applied.
 * Its aliases must survive publication text corrections and catalogue resets. */
export function registerBundledPrintingAliases(cards:readonly IdentityCard[]){
  for(const card of cards)addLegacy(bundledLegacy,legacyConstructionIdentity(card),constructionIdentityForCard(card));
}
const liveIdentityById=new Map<string,string>();
const liveSetsByIdentity=new Map<string,Set<string>>();
export function replaceLivePrintingIndex(cards:readonly IdentityCard[]){
  liveIdentityById.clear();liveSetsByIdentity.clear();runtimeLegacy.clear();
  for(const card of cards){
    const id=card.catalogId??card.id;if(!id)continue;
    const identity=constructionIdentityForCard(card),set=id.split("-")[0].toUpperCase();
    liveIdentityById.set(id,identity);
    const old=legacyConstructionIdentity(card);
    if(!bundledLegacy.get(old)?.has(identity))addLegacy(runtimeLegacy,old,identity);
    let sets=liveSetsByIdentity.get(identity);if(!sets)liveSetsByIdentity.set(identity,sets=new Set());
    sets.add(set);
  }
}
export function livePrintingSets(id:string):ReadonlySet<string>|undefined{
  const identity=liveIdentityById.get(id);
  return identity?liveSetsByIdentity.get(identity):undefined;
}
