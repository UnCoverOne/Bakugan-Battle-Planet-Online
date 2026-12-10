import { auditStatement, ensureAuditSchema, type AuditEventInput } from "./admin-audit-server";
import { getActiveRankedRuleset } from "./ranked-server";
import {
  BAKUGAN,
  CARDS,
  STARTER_DECKS,
  applyBakuganRollingOverrides,
  applyCardOverrides,
  defaultBakuganRollingProperties,
  validateDeck,
  type BakuganRollingOverride,
  type CardOverrideRecord,
  type DeckRecord,
} from "./data";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import type { GameCard } from "./game";
import { CONTROLLED_CATALOGUE, textFingerprint } from "./content/catalogue";
import { LIVE_CARD_FIELDS, legacyCardFields, liveCardPatchErrors, safeLiveCardPatch } from "./content/card-editor-live";
import { reviewedRuleDefinitionForAuthoring } from "./rules/catalogue";
import { ValidationError } from "./server-errors";

type Database = AccountDatabase;
type ManagedDeck = {
  deck: DeckRecord;
  source: { kind: "builtin" | "user" | "resource"; userId?: string };
};

const LEGACY_BUILTIN_PUBLIC_DECK_IDS = new Set([
  "public-aquos-control",
  "public-pyrus-fury",
  "public-darkus-strike",
]);

const cloneDeck = (deck: DeckRecord): DeckRecord => ({
  ...deck,
  factions: [...deck.factions],
  bakuganIds: [...deck.bakuganIds],
  coreIds: [...deck.coreIds],
  cardIds: [...deck.cardIds],
  tags: [...(deck.tags ?? [])],
});

const parseJson = <T,>(value: string, fallback: T): T => {
  try { return JSON.parse(value) as T; } catch { return fallback; }
};

async function resourceRows(db: Database, resourceType: string) {
  await ensureAdministrationSchema(db);
  const result = await db.prepare(
    "SELECT resource_id, data_json, enabled, updated_at FROM admin_resources WHERE resource_type = ? ORDER BY updated_at DESC",
  ).bind(resourceType).all() as {
    results?: Array<{ resource_id: string; data_json: string; enabled: number; updated_at: number }>;
  };
  return result.results ?? [];
}

async function upsertResource(
  db: Database,
  resourceType: string,
  resourceId: string,
  data: unknown,
  enabled: boolean,
  administratorId: string,
  event?: Omit<AuditEventInput,"actorId">,
) {
  await ensureAdministrationSchema(db);
  const statement=db.prepare(
    "INSERT INTO admin_resources (resource_type, resource_id, data_json, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(resource_type, resource_id) DO UPDATE SET data_json = excluded.data_json, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  ).bind(resourceType, resourceId, JSON.stringify(data), enabled ? 1 : 0, administratorId, Date.now());
  if(event){await ensureAuditSchema(db);await db.batch([statement,auditStatement(db,{...event,actorId:administratorId})]);}else await statement.run();
}

export type AdministratorAiVisibility = { revealAiCards: boolean };
const ADMINISTRATOR_AI_VISIBILITY_RESOURCE = "administrator-ai-visibility";

export async function getAdministratorAiVisibility(
  db: Database,
  administratorId: string,
): Promise<AdministratorAiVisibility> {
  const rows = await resourceRows(db, ADMINISTRATOR_AI_VISIBILITY_RESOURCE);
  const row = rows.find((candidate) => candidate.resource_id === administratorId);
  const value = row
    ? parseJson<{ revealAiCards?: boolean }>(row.data_json, {})
    : {};
  return { revealAiCards: Boolean(row?.enabled && value.revealAiCards) };
}

export async function setAdministratorAiVisibility(
  db: Database,
  administratorId: string,
  revealAiCards: boolean,
): Promise<AdministratorAiVisibility> {
  const value = { revealAiCards: Boolean(revealAiCards) };
  await upsertResource(
    db,
    ADMINISTRATOR_AI_VISIBILITY_RESOURCE,
    administratorId,
    value,
    value.revealAiCards,
    administratorId,
  );
  return value;
}

export async function loadCardOverrides(db: Database): Promise<CardOverrideRecord[]> {
  const rows = await resourceRows(db, "card");
  return rows.flatMap((row: { resource_id: string; data_json: string; enabled: number }) => {
    if (!row.enabled) return [];
    const card = parseJson<Record<string, unknown> | null>(row.data_json, null);
    // Older administrators could store full gameplay records. They remain in
    // the database for recovery, but only safe metadata is applied to matches.
    return card ? [{ catalogId: row.resource_id, card: safeLiveCardPatch(card) }] : [];
  });
}

const BAKUGAN_ROLL_RESOURCE_TYPE = "bakugan-roll";

export function normalizeBakuganRollingEdit(value: unknown): BakuganRollingOverride {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("Rolling properties must be an object.");
  }
  const candidate = value as Record<string, unknown>;
  const catalogId = typeof candidate.catalogId === "string" ? candidate.catalogId : "";
  if (!defaultBakuganRollingProperties(catalogId)) {
    throw new ValidationError("Rolling properties can only be edited for playable Bakugan Character cards.");
  }
  for (const key of ["rollAccuracy", "doubleCoreChance"] as const) {
    const value = candidate[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
      throw new ValidationError(`${key} must be a whole number between 0 and 100.`);
    }
  }
  return {
    catalogId,
    rollAccuracy: candidate.rollAccuracy as number,
    doubleCoreChance: candidate.doubleCoreChance as number,
  };
}

export async function loadBakuganRollingOverrides(db: Database): Promise<BakuganRollingOverride[]> {
  const rows = await resourceRows(db, BAKUGAN_ROLL_RESOURCE_TYPE);
  return rows.flatMap((row) => {
    if (!row.enabled) return [];
    try {
      return [normalizeBakuganRollingEdit(parseJson<unknown>(row.data_json, null))].filter(
        (value) => value.catalogId === row.resource_id,
      );
    } catch {
      return [];
    }
  });
}

export async function applyDatabaseCardOverrides(db: Database) {
  const cards = await loadCardOverrides(db);
  const rolling = await loadBakuganRollingOverrides(db);
  applyCardOverrides(cards);
  applyBakuganRollingOverrides(rolling);
  return CARDS;
}

export function listBakuganRollingSettings() {
  return BAKUGAN.map((bakugan) => {
    const defaults = defaultBakuganRollingProperties(bakugan.id)!;
    return {
      catalogId: bakugan.id,
      rollAccuracy: bakugan.rollAccuracy,
      doubleCoreChance: bakugan.doubleCoreChance,
      defaultRollAccuracy: defaults.rollAccuracy,
      defaultDoubleCoreChance: defaults.doubleCoreChance,
    };
  });
}

export async function saveBakuganRollingOverride(db: Database, value: unknown, administratorId: string) {
  const rolling = normalizeBakuganRollingEdit(value);
  await applyDatabaseCardOverrides(db);
  const prior=listBakuganRollingSettings().find(item=>item.catalogId===rolling.catalogId);
  await upsertResource(db, BAKUGAN_ROLL_RESOURCE_TYPE, rolling.catalogId, rolling, true, administratorId,{category:"Compendium",action:"Updated rolling properties",resourceId:rolling.catalogId,resourceName:rolling.catalogId,before:prior??null,after:rolling});
  await applyDatabaseCardOverrides(db);
  return rolling;
}

export async function resetBakuganRollingOverride(db: Database, catalogId: string, administratorId?:string) {
  if (!defaultBakuganRollingProperties(catalogId)) {
    throw new ValidationError("The selected Bakugan does not have rolling properties.");
  }
  await ensureAdministrationSchema(db);
  await applyDatabaseCardOverrides(db);
  const prior=listBakuganRollingSettings().find(item=>item.catalogId===catalogId);
  const statement=db.prepare("DELETE FROM admin_resources WHERE resource_type = ? AND resource_id = ?").bind(BAKUGAN_ROLL_RESOURCE_TYPE,catalogId);
  if(administratorId){await ensureAuditSchema(db);await db.batch([statement,auditStatement(db,{actorId:administratorId,category:"Compendium",action:"Restored rolling properties",resourceId:catalogId,resourceName:catalogId,before:prior??null,after:defaultBakuganRollingProperties(catalogId)??null})]);}else await statement.run();
  await applyDatabaseCardOverrides(db);
}

async function storedCardOverride(db:Database,catalogId:string){
  const row=await db.prepare("SELECT data_json FROM admin_resources WHERE resource_type='card' AND resource_id=? AND enabled=1").bind(catalogId).first<{data_json:string}>();
  const value=row?parseJson<unknown>(row.data_json,{}):{};
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
function cardMetadataFingerprint(card:GameCard){
  return textFingerprint(JSON.stringify(safeLiveCardPatch(card)));
}
export async function getCardEditorRecord(db:Database,catalogId:string){
  const canonical=CONTROLLED_CATALOGUE.find(card=>card.id===catalogId);
  if(!canonical)throw new ValidationError("The selected printing does not exist.");
  await applyDatabaseCardOverrides(db);
  const card=CARDS.find(card=>card.catalogId===catalogId)!;
  const legacy=await storedCardOverride(db,catalogId);
  const fields=legacyCardFields(legacy,{...canonical,catalogId,id:canonical.id});
  return {canonical,card:structuredClone(card),reviewed:reviewedRuleDefinitionForAuthoring(catalogId),
    rolling:listBakuganRollingSettings().find(item=>item.catalogId===catalogId),
    metadataFingerprint:cardMetadataFingerprint(card),legacyFields:fields,
    ...(fields.length?{legacyOverride:legacy}:{})};
}

export function normalizeCardEdit(value:unknown){
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ValidationError("Expected a card metadata update.");
  const candidate=value as Record<string,unknown>,catalogId=String(candidate.catalogId??"");
  const original=CARDS.find(card=>card.catalogId===catalogId);
  const canonical=CONTROLLED_CATALOGUE.find(card=>card.id===catalogId);
  if(!original||!canonical)throw new ValidationError("The selected card does not exist.");
  const expectedFingerprint=candidate.expectedFingerprint;
  const changes=Object.fromEntries(Object.entries(candidate).filter(([key])=>key!=="catalogId"&&key!=="expectedFingerprint"));
  // This endpoint is not a rules publishing mechanism.
  const errors=liveCardPatchErrors(changes);
  if(errors.length)throw new ValidationError(errors.join(" "));
  if(typeof expectedFingerprint!=="string"||expectedFingerprint!==cardMetadataFingerprint(original))
    throw new ValidationError("Card metadata changed since the editor was opened. Reload before saving.");
  const merged={...original,...safeLiveCardPatch(changes)};
  if(merged.hasProvidedScan&&merged.art.endsWith("card-missing.svg"))throw new ValidationError("Select an actual scan before marking it provided.");
  const metadata=safeLiveCardPatch(merged);
  // Persist only differences from the canonical printing, not a full snapshot.
  const patch=Object.fromEntries(LIVE_CARD_FIELDS.filter(key=>Object.hasOwn(metadata,key)&&metadata[key]!==canonical[key]).map(key=>[key,metadata[key]]));
  return {catalogId,card:patch,merged};
}

export async function saveCardOverride(db: Database, value: unknown, administratorId: string) {
  await applyDatabaseCardOverrides(db);
  const normalized=normalizeCardEdit(value);
  const previous=CARDS.find(card=>card.catalogId===normalized.catalogId);
  const priorOverride=await storedCardOverride(db,normalized.catalogId);
  await upsertResource(db, "card", normalized.catalogId, normalized.card, true, administratorId,{
    category:"Compendium",action:"Updated card metadata",resourceId:normalized.catalogId,resourceName:normalized.merged.displayName,
    before:{...previous,storedOverride:priorOverride},after:{...normalized.merged}
  });
  await applyDatabaseCardOverrides(db);
  return CARDS.find(card=>card.catalogId===normalized.catalogId)!;
}

export async function resetCardOverride(db: Database, catalogId: string, administratorId?:string) {
  await applyDatabaseCardOverrides(db);
  const previous=CARDS.find(card=>card.catalogId===catalogId);
  if(!previous)throw new ValidationError("Card does not exist.");
  const storedOverride=await storedCardOverride(db,catalogId);
  const statement=db.prepare("DELETE FROM admin_resources WHERE resource_type = 'card' AND resource_id = ?").bind(catalogId);
  if(administratorId){await ensureAuditSchema(db);await db.batch([statement,auditStatement(db,{actorId:administratorId,category:"Compendium",action:"Restored original card",resourceId:catalogId,resourceName:previous.displayName,before:{...previous,storedOverride},after:{restored:"Repository defaults"}})]);}else await statement.run();
  await applyDatabaseCardOverrides(db);
}

export async function listManagedPublicDecks(db: Database): Promise<ManagedDeck[]> {
  await ensureAdministrationSchema(db);
  type UserDeckRow = {
    id: string;
    display_name: string;
    data_json: string;
  };

  let entityRows: UserDeckRow[] = [];
  let entitySchemaAvailable = true;
  try {
    const result = await db.prepare(
      "SELECT users.id, users.display_name, user_data_entities.data_json FROM user_data_entities JOIN users ON users.id = user_data_entities.user_id LEFT JOIN account_bans ON account_bans.user_id = users.id WHERE user_data_entities.entity_type = 'deck' AND user_data_entities.deleted_at IS NULL AND user_data_entities.data_json IS NOT NULL AND account_bans.user_id IS NULL",
    ).all() as { results?: UserDeckRow[] };
    entityRows = result.results ?? [];
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/no such table:\s*user_data_entities/i.test(error.message)
    ) {
      throw error;
    }
    entitySchemaAvailable = false;
  }

  const legacyResult = await db.prepare(
    `SELECT users.id, users.display_name, user_data.data_json FROM user_data JOIN users ON users.id = user_data.user_id LEFT JOIN account_bans ON account_bans.user_id = users.id WHERE account_bans.user_id IS NULL${entitySchemaAvailable ? " AND NOT EXISTS (SELECT 1 FROM user_data_entities WHERE user_data_entities.user_id = users.id)" : ""}`,
  ).all() as { results?: UserDeckRow[] };

  const managed: ManagedDeck[] = [];
  const addUserDeck = (row: UserDeckRow, deck: DeckRecord) => {
    if (deck.visibility !== "Public") return;
    managed.push({
      deck: {
        ...cloneDeck(deck),
        creator: deck.creator ?? row.display_name,
        publishedAt: deck.publishedAt ?? deck.updatedAt,
      },
      source: { kind: "user", userId: row.id },
    });
  };
  for (const row of entityRows) {
    const deck = parseJson<DeckRecord | null>(row.data_json, null);
    if (deck) addUserDeck(row, deck);
  }
  for (const row of legacyResult.results ?? []) {
    const snapshot = parseJson<{ decks?: DeckRecord[] }>(row.data_json, {});
    for (const deck of snapshot.decks ?? []) addUserDeck(row, deck);
  }
  const overrides = await resourceRows(db, "public-deck");
  for (const row of overrides) {
    // These IDs belonged to repository-seeded showcase decks. They are no longer public decks.
    if (LEGACY_BUILTIN_PUBLIC_DECK_IDS.has(row.resource_id)) continue;
    const value = parseJson<{ deck?: DeckRecord; deleted?: boolean; source?: ManagedDeck["source"] }>(row.data_json, {});
    const index = managed.findIndex((item) => item.deck.id === row.resource_id);
    if (value.deleted) {
      if (index >= 0) managed.splice(index, 1);
      continue;
    }
    if (value.deck) {
      const replacement = { deck: cloneDeck(value.deck), source: value.source ?? { kind: "resource" as const } };
      if (index >= 0) managed[index] = replacement;
      else managed.push(replacement);
    }
  }
  return managed
    .filter((item, index, all) => all.findIndex((candidate) => candidate.deck.id === item.deck.id) === index)
    .sort((left, right) => Date.parse(right.deck.publishedAt ?? right.deck.updatedAt) - Date.parse(left.deck.publishedAt ?? left.deck.updatedAt));
}

export async function listPublicDecks(db: Database) {
  return (await listManagedPublicDecks(db)).map((item) => item.deck);
}

async function writeUserDeck(db:Database,userId:string,deckId:string,replacement:DeckRecord, event:AuditEventInput,removeListing=false) {
  type Entity={revision:number;data_json:string|null;deleted_at:string|null};
  let entity:Entity|null=null;
  try {
    entity=await db.prepare("SELECT revision,data_json,deleted_at FROM user_data_entities WHERE user_id=? AND entity_type='deck' AND entity_id=?").bind(userId,deckId).first<Entity>();
  } catch(error) {
    if(!(error instanceof Error)||!/no such table:\s*user_data_entities/i.test(error.message))throw error;
  }
  await ensureAuditSchema(db);
  let update:D1PreparedStatement;
  const now=Date.now();
  if(entity){
    if(!entity.data_json||entity.deleted_at)throw new ValidationError("The public deck no longer exists.");
    const prior=parseJson<DeckRecord|null>(entity.data_json,null);
    if(prior?.visibility!=="Public")throw new ValidationError("The deck is no longer public.");
    update=db.prepare("UPDATE user_data_entities SET revision = revision + 1, data_json = ?, deleted_at = NULL, updated_at = ? WHERE user_id = ? AND entity_type = 'deck' AND entity_id = ? AND revision = ?").bind(JSON.stringify({...replacement,revision:(prior.revision??0)+1}),now,userId,deckId,entity.revision);
  }else{
    const row=await db.prepare("SELECT revision,data_json FROM user_data WHERE user_id=?").bind(userId).first<{revision:number;data_json:string}>();
    if(!row)throw new ValidationError("The deck owner's account no longer exists.");
    const snapshot=parseJson<Record<string,unknown>>(row.data_json,{});
    const decks=Array.isArray(snapshot.decks)?snapshot.decks as DeckRecord[]:[];
    const prior=decks.find(d=>d.id===deckId&&d.visibility==="Public");
    if(!prior)throw new ValidationError("The public deck no longer exists.");
    snapshot.decks=decks.map(d=>d.id===deckId?{...replacement,revision:(prior.revision??0)+1}:d);
    snapshot.updatedAt=now;
    update=db.prepare("UPDATE user_data SET revision = revision + 1,data_json=?,updated_at=? WHERE user_id=? AND revision=?").bind(JSON.stringify(snapshot),now,userId,row.revision);
  }
  const [result]=await db.batch([update,auditStatement(db,event,true),...(removeListing?[db.prepare("DELETE FROM public_deck_favorites WHERE deck_id=? AND changes()>0").bind(deckId)]:[])]);
  if(!result.meta?.changes)throw new ValidationError("The public deck changed. Reload and try again.");
}

export async function updatePublicDeck(db:Database,deckId:string,value:unknown,administratorId:string){
  const current=(await listManagedPublicDecks(db)).find(item=>item.deck.id===deckId);
  if(!current)throw new ValidationError("The public deck no longer exists.");
  const deck={...defaultDeckValue(value,deckId),visibility:"Public" as const,creator:current.deck.creator,publishedAt:current.deck.publishedAt,sourceCreator:current.deck.sourceCreator,sourceCreatorUserId:current.deck.sourceCreatorUserId,sourceDeckId:current.deck.sourceDeckId,favourite:current.deck.favourite};
  await applyDatabaseCardOverrides(db);const rules=await getActiveRankedRuleset(db);
  const validation=validateDeck(deck,rules.restrictions,rules.deckSize);
  if(!validation.isLegal)throw new ValidationError(validation.issues[0].message);
  const event={actorId:administratorId,category:"Decks",action:"Updated public deck",resourceId:deckId,resourceName:deck.name,before:auditDeckSnapshot(current.deck),after:auditDeckSnapshot(deck)};
  if(current.source.kind==="user"&&current.source.userId)await writeUserDeck(db,current.source.userId,deckId,deck,event);
  else await upsertResource(db,"public-deck",deckId,{deck,source:current.source},true,administratorId,event);
  return deck;
}

export async function deletePublicDeck(db:Database,deckId:string,administratorId:string){
  const current=(await listManagedPublicDecks(db)).find(item=>item.deck.id===deckId);
  if(!current)throw new ValidationError("The public deck no longer exists.");
  const event={actorId:administratorId,category:"Decks",action:"Removed public listing",resourceId:deckId,resourceName:current.deck.name,before:auditDeckSnapshot(current.deck),after:{visibility:"Private"}};
  // Remove a publication without destroying the owner's private deck.
  if(current.source.kind==="user"&&current.source.userId){
    await writeUserDeck(db,current.source.userId,deckId,{...current.deck,visibility:"Private",publishedAt:undefined,updatedAt:new Date().toISOString()},event,true);
  }else{
    await ensureAuditSchema(db);
    await db.batch([
      db.prepare("INSERT INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at) VALUES ('public-deck',?,?,0,?,?) ON CONFLICT(resource_type,resource_id) DO UPDATE SET data_json=excluded.data_json,enabled=0,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(deckId,JSON.stringify({deleted:true,source:current.source}),administratorId,Date.now()),
      auditStatement(db,{...event,after:null}),
      db.prepare("DELETE FROM public_deck_favorites WHERE deck_id=?").bind(deckId),
    ]);
  }
}

const auditDeckSnapshot=(deck:DeckRecord,enabled?:boolean)=>({name:deck.name,visibility:deck.visibility,format:deck.format??"standard",factions:deck.factions,bakuganIds:deck.bakuganIds,coreIds:deck.coreIds,cardIds:deck.cardIds,description:deck.description??"",enabled});
const DEFAULT_AI_RESOURCE = "default-ai-aquos";

export async function listAiDecks(db: Database) {
  const rows = await resourceRows(db, "ai-deck");
  const decks = rows.flatMap((row) => {
    const value = parseJson<{ deck?: DeckRecord; deleted?: boolean }>(row.data_json, {});
    if (value.deleted || !value.deck) return [];
    return [{ id: row.resource_id, deck: cloneDeck(value.deck), enabled: Boolean(row.enabled), updatedAt: row.updated_at }];
  });
  if (!rows.some((row) => row.resource_id === DEFAULT_AI_RESOURCE)) {
    decks.unshift({ id: DEFAULT_AI_RESOURCE, deck: { ...cloneDeck(STARTER_DECKS[1]), id: DEFAULT_AI_RESOURCE, name: "Mira Nova Training Deck" }, enabled: true, updatedAt: 0 });
  }
  return decks;
}

export type SelectedAiDeck = {
  resourceId: string;
  configurationRevision: number;
  deck: DeckRecord;
};

export async function selectEnabledLegalAiDeck(db: Database): Promise<SelectedAiDeck | null> {
  await applyDatabaseCardOverrides(db);
  const candidates = (await listAiDecks(db)).filter((item) => (
    item.enabled && validateDeck(item.deck).isLegal
  ));
  if (!candidates.length) return null;
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const selected = candidates[bytes[0] % candidates.length];
  return {
    resourceId: selected.id,
    configurationRevision: selected.updatedAt,
    deck: cloneDeck(selected.deck),
  };
}

export async function addAiDeck(db: Database, value: unknown, administratorId: string,enabled=true) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Deck data must be an object.");
  await applyDatabaseCardOverrides(db);
  const rules=await getActiveRankedRuleset(db);
  const source = cloneDeck(value as DeckRecord);
  const validation = validateDeck(source,rules.restrictions,rules.deckSize);
  if (!validation.isLegal) throw new Error(`AI decks must be valid: ${validation.issues[0].message}`);
  const id = `ai-${crypto.randomUUID()}`;
  const deck = { ...source, id, visibility: "Private" as const, updatedAt: new Date().toISOString() };
  await upsertResource(db, "ai-deck", id, { deck }, enabled, administratorId,{category:"Decks",action:"Created AI Deck",resourceId:id,resourceName:deck.name,before:null,after:auditDeckSnapshot(deck,enabled)});
  return { id, deck, enabled, updatedAt: Date.now() };
}

export async function updateAiDeck(db: Database, resourceId: string, value: unknown, administratorId: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Deck data must be an object.");
  const deck = { ...cloneDeck(value as DeckRecord), id: resourceId, visibility: "Private" as const, updatedAt: new Date().toISOString() };
  await applyDatabaseCardOverrides(db);
  const rules=await getActiveRankedRuleset(db);
  const validation = validateDeck(deck,rules.restrictions,rules.deckSize);
  if (!validation.isLegal) throw new Error(`AI decks must be valid: ${validation.issues[0].message}`);
  const current = (await listAiDecks(db)).find((item) => item.id === resourceId);
  if (!current) throw new Error("The AI deck no longer exists.");
  await upsertResource(db, "ai-deck", resourceId, { deck }, current.enabled, administratorId,{category:"Decks",action:"Updated AI Deck",resourceId,resourceName:deck.name,before:auditDeckSnapshot(current.deck,current.enabled),after:auditDeckSnapshot(deck,current.enabled)});
  return { ...current, deck, updatedAt: Date.now() };
}

export async function setAiDeckEnabled(db: Database, resourceId: string, enabled: boolean, administratorId: string) {
  await applyDatabaseCardOverrides(db);
  const current = (await listAiDecks(db)).find((item) => item.id === resourceId);
  if (!current) throw new Error("The AI deck no longer exists.");
  if (enabled && !validateDeck(current.deck).isLegal) {
    throw new Error("The AI deck is no longer legal under the current card catalogue.");
  }
  if (!enabled) {
    const remaining = (await listAiDecks(db)).filter((item) => (
      item.id !== resourceId && item.enabled && validateDeck(item.deck).isLegal
    ));
    if (current.enabled && validateDeck(current.deck).isLegal && !remaining.length) {
      throw new Error("At least one enabled legal AI deck must remain available.");
    }
  }
  await upsertResource(db, "ai-deck", resourceId, { deck: current.deck }, enabled, administratorId,{category:"Decks",action:enabled?"Enabled AI Deck":"Disabled AI Deck",resourceId,resourceName:current.deck.name,before:{enabled:current.enabled},after:{enabled}});
}

export async function deleteAiDeck(db: Database, resourceId: string, administratorId: string) {
  await applyDatabaseCardOverrides(db);
  const current = (await listAiDecks(db)).find((item) => item.id === resourceId);
  if (!current) throw new Error("The AI deck no longer exists.");
  const remaining = (await listAiDecks(db)).filter((item) => (
    item.id !== resourceId && item.enabled && validateDeck(item.deck).isLegal
  ));
  if (current.enabled && validateDeck(current.deck).isLegal && !remaining.length) {
    throw new Error("At least one enabled legal AI deck must remain available.");
  }
  await upsertResource(db,"ai-deck",resourceId,{deleted:true},false,administratorId,{category:"Decks",action:"Deleted AI Deck",resourceId,resourceName:current.deck.name,before:auditDeckSnapshot(current.deck,current.enabled),after:null});
}

export async function randomAiDeck(db: Database) {
  return (await selectEnabledLegalAiDeck(db))?.deck ?? null;
}

/** Managed starting templates. IDs are stable; distributed decks are independent copies. */
const DEFAULT_DECK_RESOURCE="default-deck";
export async function listDefaultDecks(db:Database) {
  const rows=await resourceRows(db,DEFAULT_DECK_RESOURCE);
  const items=rows.flatMap(row=>{
    const value=parseJson<{deck?:DeckRecord;deleted?:boolean}>(row.data_json,{});
    return value.deleted||!value.deck?[]:[{id:row.resource_id,deck:cloneDeck(value.deck),enabled:Boolean(row.enabled),updatedAt:row.updated_at}];
  });
  for(const starter of STARTER_DECKS){
    const id="default-"+starter.id;
    if(!rows.some(row=>row.resource_id===id))items.push({id,deck:{...cloneDeck(starter),id,visibility:"Private",creator:undefined,publishedAt:undefined},enabled:true,updatedAt:0});
  }
  return items;
}
export async function availableDefaultDecks(db:Database) {
  await applyDatabaseCardOverrides(db);
  const rules=await getActiveRankedRuleset(db);
  return (await listDefaultDecks(db)).filter(item=>item.enabled&&validateDeck(item.deck,rules.restrictions,rules.deckSize).isLegal).slice(0,50);
}
function defaultDeckValue(value:unknown,id:string):DeckRecord {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ValidationError("Deck data must be an object.");
  const source=value as DeckRecord;
  if(![source.factions,source.cardIds,source.coreIds,source.bakuganIds].every(Array.isArray)||typeof source.name!=="string"||!source.name.trim())throw new ValidationError("Deck identity and composition are required.");
  return {...cloneDeck(source),id,name:source.name.trim().slice(0,60),visibility:"Private",creator:undefined,publishedAt:undefined,sourceDeckId:undefined,sourceCreator:undefined,sourceCreatorUserId:undefined,favourite:undefined,updatedAt:new Date().toISOString()};
}
export async function mutateDefaultDeck(db:Database,operation:"add"|"update"|"toggle"|"delete",id:string,value:unknown,enabled:boolean,actorId:string){
  await applyDatabaseCardOverrides(db);
  const rules=await getActiveRankedRuleset(db);
  const records=await listDefaultDecks(db);
  const current=records.find(item=>item.id===id);
  if(operation!=="add"&&!current)throw new ValidationError("The Default Deck no longer exists.");
  const resourceId=operation==="add"?"default-"+crypto.randomUUID():id;
  const deck=operation==="add"||operation==="update"?defaultDeckValue(value,resourceId):current!.deck;
  const nextEnabled=operation==="add"?enabled:operation==="toggle"?enabled:operation==="delete"?false:current!.enabled;
  const legal=(d:DeckRecord)=>validateDeck(d,rules.restrictions,rules.deckSize).isLegal;
  if((operation==="add"||operation==="update"||nextEnabled)&&!legal(deck))throw new ValidationError("Default Decks must be legal under the active ruleset.");
  if(current?.enabled&&legal(current.deck)&&!nextEnabled&&!records.some(item=>item.id!==id&&item.enabled&&legal(item.deck)))throw new ValidationError("At least one enabled legal Default Deck must remain.");
  if(nextEnabled&&records.filter(item=>item.enabled&&item.id!==resourceId).length>=50)throw new ValidationError("At most 50 Default Decks may be enabled, matching the personal deck limit.");
  const now=Date.now();
  await ensureAuditSchema(db);
  const snapshot=(d:DeckRecord,enabled:boolean)=>({name:d.name,format:d.format??"standard",factions:d.factions,bakuganIds:d.bakuganIds,coreIds:d.coreIds,cardIds:d.cardIds,enabled});
  await db.batch([
    db.prepare("INSERT INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(resource_type,resource_id) DO UPDATE SET data_json=excluded.data_json,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(DEFAULT_DECK_RESOURCE,resourceId,JSON.stringify(operation==="delete"?{deleted:true}:{deck}),nextEnabled?1:0,actorId,now),
    auditStatement(db,{actorId,category:"Decks",action:operation==="add"?"Created Default Deck":operation==="delete"?"Deleted Default Deck":operation==="toggle"?(nextEnabled?"Enabled Default Deck":"Disabled Default Deck"):"Updated Default Deck",resourceId,resourceName:deck.name,before:current?snapshot(current.deck,current.enabled):null,after:operation==="delete"?null:snapshot(deck,nextEnabled)}),
  ]);
  return {id:resourceId,deck,enabled:nextEnabled,updatedAt:now};
}
