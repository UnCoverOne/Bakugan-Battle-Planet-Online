import type { AccountDatabase } from "./account-server";
import { CONTROLLED_CATALOGUE, CARD_SET_CODES, CARD_SET_INFO, cardSetCode, textFingerprint } from "./content/catalogue";
import { validateCardDraft, type CardDraft, type CardAuthoringIssue } from "./content/card-authoring";
import { mechanicsFor } from "./content/card-set-extensions";
import { constructionIdentityForCard, importedConstructionIdentity, potentialReprints } from "./content/construction-identity";
import { authoredRulesFromDefinition, validateAuthoredRules } from "./content/rule-authoring-schema";
import type { ImportedCard } from "./content/card-import";
import type { RuleDefinition, RuleAction } from "./rules/model";
import { provenanceForDefinition } from "./rules/provenance";
import { RULES_PROFILE_VERSION, CARD_CATALOGUE_VERSION } from "./content/versions";
import { loadPublishedCards } from "./card-publication-server";
import { ConflictError, ValidationError } from "./server-errors";

type Row={catalog_id:string;card_json:string;rules_json:string;issues_json:string;status:"pending-review"|"incomplete";approved_revision:number|null;latest_card:string|null;latest_rules:string|null};
const joined="SELECT i.*, h.revision AS approved_revision, r.card_json AS latest_card, r.rules_json AS latest_rules FROM card_import_candidates i LEFT JOIN card_publication_heads h ON h.catalog_id=i.catalog_id LEFT JOIN card_publication_revisions r ON r.catalog_id=i.catalog_id AND r.revision=(SELECT MAX(revision) FROM card_publication_revisions WHERE catalog_id=i.catalog_id)";
function withCanonicalIdentity(card:CardDraft):CardDraft{return {...card,constructionIdentity:constructionIdentityForCard(card)};}
function decode(row:Row,live:Set<string>):ImportedCard {
  const definition=JSON.parse(row.latest_rules??row.rules_json) as RuleDefinition;
  return {card:withCanonicalIdentity(JSON.parse(row.latest_card??row.card_json) as CardDraft),definition,issues:row.latest_rules?[]:JSON.parse(row.issues_json),status:live.has(row.catalog_id)?"live":row.latest_rules?"pending-review":row.status,approvedRevision:row.approved_revision??0};
}
export async function listImportedCards(db:AccountDatabase) {
  const [rows,published]=await Promise.all([db.prepare(joined+" ORDER BY i.catalog_id").all<Row>(),loadPublishedCards(db)]);
  const live=new Set(published.map(card=>card.catalogId));
  return (rows.results??[]).map(row=>decode(row,live));
}
export async function importedCard(db:AccountDatabase,id:string) {
  const row=await db.prepare(joined+" WHERE i.catalog_id=?").bind(id).first<Row>();
  if(!row)return undefined;
  const live=new Set((await loadPublishedCards(db)).map(card=>card.catalogId));
  return decode(row,live);
}
export async function importedCardBase(db:AccountDatabase,id:string) {
  const row=await db.prepare("SELECT i.card_json, r.card_json AS active_card FROM card_import_candidates i LEFT JOIN card_publication_heads h ON h.catalog_id=i.catalog_id LEFT JOIN card_publication_revisions r ON r.catalog_id=h.catalog_id AND r.revision=h.revision WHERE i.catalog_id=?").bind(id).first<{card_json:string;active_card:string|null}>();
  if(!row)return undefined;
  const base=withCanonicalIdentity(JSON.parse(row.card_json) as CardDraft);
  // The first approved review pins the identity for all later revisions.
  return row.active_card?{...base,constructionIdentity:constructionIdentityForCard(JSON.parse(row.active_card) as CardDraft)}:base;
}

const allowed=new Set(["id","number","name","displayName","faction","factions","type","cost","rarity","effect","mechanics","bPower","damage","coreTypes","evolvesFrom","art","hasProvidedScan","source","slug","armorRating","collectorNumber","fusionPairId","fusionFace","dropAccuracy","doubleCoreChance","reprintOf"]);
const required=["id","number","name","displayName","faction","factions","type","cost","rarity","effect","mechanics","bPower","damage","coreTypes","evolvesFrom","art","hasProvidedScan","source","slug"];
const factions=["Aquos","Pyrus","Darkus","Haos","Ventus","Aurelus"];
const types=["Action","Flip","Flip Hero","Hero","Evo","Character","Baku-Gear","Geogan"];
const cores=["Fist","Flaming Fist","Shield","Magic Shield","Helix"];
function parseRecord(value:unknown):CardDraft {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ValidationError("Expected a named card record.");
  const row=value as Record<string,unknown>;
  if(Object.keys(row).some(key=>!allowed.has(key))||required.some(key=>!Object.hasOwn(row,key)))throw new ValidationError("Card must use the unified catalogue fields; unexpected or missing field.");
  const id=row.id;
  if(typeof id!=="string"||!CARD_SET_CODES.some(code=>id.startsWith(code.toLowerCase()+"-")))throw new ValidationError("Register the set in content/sets.json before import.");
  const integer=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n);
  const strings=(n:unknown,valid?:string[])=>Array.isArray(n)&&n.every(item=>typeof item==="string"&&(!valid||valid.includes(item)));
  if(!integer(row.number)||typeof row.name!=="string"||!row.name.trim()||typeof row.displayName!=="string"||!row.displayName.trim()||
     !factions.includes(String(row.faction))||!strings(row.factions,factions)||!(row.factions as string[]).includes(String(row.faction))||
     !types.includes(String(row.type))||!(row.cost==="X"||integer(row.cost)&&Number(row.cost)>=0)||typeof row.rarity!=="string"||!row.rarity.trim()||
     typeof row.effect!=="string"||!strings(row.mechanics)||!strings(row.coreTypes,cores)||typeof row.art!=="string"||
     typeof row.hasProvidedScan!=="boolean"||typeof row.source!=="string"||typeof row.slug!=="string"||
     ![row.bPower,row.damage].every(n=>n===null||integer(n))||!(row.evolvesFrom===null||typeof row.evolvesFrom==="string")||
     (row.armorRating!==undefined&&!integer(row.armorRating))||
     (row.collectorNumber!==undefined&&typeof row.collectorNumber!=="string")||
     (row.fusionPairId!==undefined&&typeof row.fusionPairId!=="string")||
     (row.fusionFace!==undefined&&!["a","b"].includes(String(row.fusionFace))))throw new ValidationError("Invalid card characteristics for "+id+".");
  if(["dropAccuracy","doubleCoreChance"].some(key=>row[key]!==undefined&&(!integer(row[key])||Number(row[key])<0||Number(row[key])>100)))throw new ValidationError("Invalid deployment probability: "+id);
  if(Boolean(row.fusionPairId)!==Boolean(row.fusionFace)||row.fusionPairId&&row.fusionPairId!==id.replace(/[ab](?:-.*)?$/,""))throw new ValidationError("Invalid Fusion identity for "+id+".");
  if(row.number!==Number(id.match(/^[a-z0-9]+-(\d+)/)?.[1])||Number(row.number)>CARD_SET_INFO[cardSetCode({id})].collectorTotal)throw new ValidationError("Collector identity mismatch: "+id);
  if(row.hasProvidedScan&&row.art==="/assets/cards/card-missing.svg")throw new ValidationError("Missing scan marked as provided: "+id);
  const {reprintOf,...fields}=row;
  if(reprintOf!==undefined&&typeof reprintOf!=="string")throw new ValidationError("Invalid reprint target for "+id);
  return {...fields,mechanics:[...new Set([...(row.mechanics as string[]),...mechanicsFor(String(row.effect)),...(/\benergiz(?:e|es|ed|ing)\b/i.test(String(row.effect))?["Energize"]:[])])],constructionIdentity:constructionIdentityForCard({id:id as string})} as unknown as CardDraft;
}

function unresolvedDefinition(card:CardDraft):RuleDefinition {
  const effect:RuleAction={kind:"unsupported",code:"IMPORT_UNRESOLVED",text:card.effect||"Incomplete implementation"};
  const abilities:RuleDefinition["abilities"]=[{id:"unresolved-import",kind:card.type==="Character"||card.type==="Geogan"?"character":"spell",instructions:[{id:"unresolved",condition:{kind:"always"},effects:[effect],actions:[effect],choices:[],sourceText:card.effect}]}];
  // Import IDs are checked against the registered set and numeric collector identity by parseRecord.
  const cardId=card.id as RuleDefinition["cardId"];
  return {cardId,printingId:cardId,sourceText:card.effect,sourceTextFingerprint:textFingerprint(card.effect),cardName:card.displayName,cardType:card.type,faction:card.faction,factions:card.factions,implementationStatus:"draft",rulesVersion:RULES_PROFILE_VERSION,contentVersion:CARD_CATALOGUE_VERSION,goldenTestIds:[],provenance:{...provenanceForDefinition({...card,catalogId:card.id},abilities),reviewed:false},play:{choices:[],costModifiers:[],evolvesFrom:[],sourceZones:card.type==="Flip"||card.type==="Flip Hero"?["damage-reveal"]:["hand"]},abilities};
}
export async function importCardBatch(db:AccountDatabase,value:unknown,actor:string) {
  if(!Array.isArray(value)||!value.length||value.length>8)throw new ValidationError("Import 1–8 cards per request.");
  const existing=await db.prepare("SELECT card_json FROM card_import_candidates").all<{card_json:string}>();
  const catalogue=[...CONTROLLED_CATALOGUE,...(existing.results??[]).map(row=>JSON.parse(row.card_json) as CardDraft)];
  const entries:ImportedCard[]=[];
  for(const raw of value){
    const card=parseRecord(raw);
    const reprintOf=(raw as {reprintOf?:string}).reprintOf;
    try{card.constructionIdentity=importedConstructionIdentity(card,catalogue,reprintOf);}catch(error){throw new ValidationError(card.id+": "+(error instanceof Error?error.message:String(error)));}
    const candidates=potentialReprints(card,catalogue);
    const validation=validateCardDraft(card,{catalogue});
    const invalid=validation.issues.filter(issue=>issue.severity==="error"&&issue.field!=="rules"&&issue.field!=="provenance");
    if(invalid.length)throw new ValidationError(card.id+": "+invalid.map(i=>i.message).join("; "));
    const definition=validation.generatedDefinition;
    const diagnostics=definition?validateAuthoredRules(authoredRulesFromDefinition(definition)):[];
    if(card.type==="Evo"&&!definition?.play.evolvesFrom.length)diagnostics.push("Select a reviewed Evolution target before publication.");
    const incomplete=!definition||diagnostics.length>0||validation.issues.some(issue=>issue.severity==="error"||["NO_EXECUTABLE_RULE_ACTION","RULE_COMPILER_FAILED","UNSUPPORTED_RULE_NODE"].includes(issue.code));
    const issues:CardAuthoringIssue[]=[...validation.issues,...(candidates.length?[{severity:"warning" as const,code:"POSSIBLE_REPRINT",field:"constructionIdentity" as const,message:"Review possible reprints: "+candidates.map(c=>c.id).join(", ")+". Supply reprintOf for a confirmed reprint before importing."}]:[]),...diagnostics.map(message=>({severity:"error" as const,code:"IMPORT_UNRESOLVED",field:"rules" as const,message}))];
    entries.push({card:validation.draft,definition:definition&&(!incomplete||validateAuthoredRules(authoredRulesFromDefinition(definition),true).length===0&&diagnostics.length>0&&definition.abilities.some(ability=>ability.instructions.some(instruction=>instruction.effects.some(effect=>effect.kind==="unsupported"))))?definition:unresolvedDefinition(validation.draft),status:incomplete?"incomplete":"pending-review",issues,approvedRevision:0});
    catalogue.push(validation.draft);
  }
  try{
    await db.batch(entries.map(entry=>db.prepare("INSERT INTO card_import_candidates(catalog_id,slug,card_json,rules_json,issues_json,status,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(entry.card.id,entry.card.slug,JSON.stringify(entry.card),JSON.stringify(entry.definition),JSON.stringify(entry.issues),entry.status,actor,Date.now())));
  }catch{throw new ConflictError("Import batch could not be committed. A printing ID or slug may already exist.");}
  return entries.map(({card,status,issues})=>({id:card.id,status,issues}));
}
