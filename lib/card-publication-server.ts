import {constructionIdentityForCard} from "./content/construction-identity";
import { auditStatement, ensureAuditSchema } from "./admin-audit-server";
import { reviewedPublicationDefinition } from "./content/card-publication";
import { CONTROLLED_CATALOGUE, textFingerprint } from "./content/catalogue";
import type { AccountDatabase } from "./account-server";
import type { prepareCardPublication } from "./content/card-publication";
import { ConflictError } from "./server-errors";

type Candidate = ReturnType<typeof prepareCardPublication>;

export async function listCardPublicationRevisions(db: AccountDatabase, catalogId: string) {
  const result = await db.prepare(
    "SELECT revision, fingerprint, actor_id, created_at FROM card_publication_revisions WHERE catalog_id=? ORDER BY revision DESC LIMIT 100"
  ).bind(catalogId).all();
  return result.results ?? [];
}

/** Stage a candidate atomically, without changing the published head. */
export async function storeCardPublicationRevision(
  db: AccountDatabase, catalogId: string, candidate: Candidate,
  expectedRevision: number, actorId: string,
) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      candidate.card.id !== catalogId) throw new ConflictError("Invalid card revision.");
  const result = await db.prepare(
    "INSERT INTO card_publication_revisions (catalog_id, revision, fingerprint, card_json, rules_json, actor_id, created_at) " +
    "SELECT ?, ?, ?, ?, ?, ?, ? WHERE COALESCE((SELECT MAX(revision) FROM card_publication_revisions WHERE catalog_id=?),0)=?"
  ).bind(catalogId, expectedRevision + 1, candidate.fingerprint,
    JSON.stringify(candidate.card), JSON.stringify(candidate.definition),
    actorId, Date.now(), catalogId, expectedRevision).run();
  if (result.meta.changes !== 1) throw new ConflictError("The card revision has changed. Reload before continuing.");
  return { revision: expectedRevision + 1, fingerprint: candidate.fingerprint };
}

/** Read an immutable revision as a paired card/rules snapshot. Never infer
 * publication from the highest staged revision. */
export async function loadCardPublicationRevision(
  db: AccountDatabase, catalogId: string, revision: number,
) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new ConflictError("Invalid card revision.");
  const row = await db.prepare(
    "SELECT fingerprint, card_json, rules_json FROM card_publication_revisions WHERE catalog_id=? AND revision=?"
  ).bind(catalogId, revision).first<{fingerprint:string;card_json:string;rules_json:string}>();
  if (!row) throw new ConflictError("Card revision not found.");
  const card = JSON.parse(row.card_json) as Candidate["card"];
  const definition = JSON.parse(row.rules_json) as Candidate["definition"];
  if (card.id !== catalogId || definition.cardId !== catalogId ||
      textFingerprint(JSON.stringify({card, definition})) !== row.fingerprint) {
    throw new ConflictError("Card revision integrity check failed.");
  }
  return {catalogId, revision, fingerprint:row.fingerprint, card, definition};
}

/** One joined read prevents revision/head races and avoids one query per card. */
export async function loadPublishedCards(db: AccountDatabase): Promise<import("./game").GameCard[]> {
  const rows = await db.prepare(
    "SELECT r.catalog_id, r.revision, r.fingerprint, r.card_json, r.rules_json FROM card_publication_heads h JOIN card_publication_revisions r ON r.catalog_id=h.catalog_id AND r.revision=h.revision ORDER BY r.catalog_id"
  ).all<{catalog_id:string;revision:number;fingerprint:string;card_json:string;rules_json:string}>();
  const published = (rows.results ?? []).map(row => {
    const card = JSON.parse(row.card_json) as Candidate["card"];
    const definition = JSON.parse(row.rules_json) as Candidate["definition"];
    if (card.id !== row.catalog_id || definition.cardId !== row.catalog_id ||
        textFingerprint(JSON.stringify({card,definition})) !== row.fingerprint)
      throw new ConflictError("Published card integrity check failed.");
    return {...card,id:row.catalog_id,catalogId:row.catalog_id,constructionIdentity:constructionIdentityForCard(card),
      publication:{revision:row.revision,definition:reviewedPublicationDefinition(definition)}};
  });
  // New linked Fusion faces activate only after both revisions are approved.
  const available=[...CONTROLLED_CATALOGUE,...published];
  return published.filter(card=>!card.fusionPairId || CONTROLLED_CATALOGUE.some(base=>base.id===card.catalogId) || available.some(other=>other.fusionPairId===card.fusionPairId&&other.fusionFace!==card.fusionFace));
}

export async function activeCardPublicationRevision(db: AccountDatabase, catalogId: string): Promise<number> {
  const row = await db.prepare("SELECT revision FROM card_publication_heads WHERE catalog_id=?").bind(catalogId).first<{revision:number}>();
  return row?.revision ?? 0;
}

/** D1 batch is transactional. The head compare-and-swap and latest revision
 * check occur inside the insert; no staged or stale candidate becomes live. */
export async function publishCardRevision(db: AccountDatabase, catalogId:string, candidate:Candidate,
  expectedRevision:number, expectedHead:number, actorId:string) {
  if (![expectedRevision,expectedHead].every(value=>Number.isSafeInteger(value)&&value>=0) ||
      candidate.card.id!==catalogId) throw new ConflictError("Invalid card revision.");
  reviewedPublicationDefinition(candidate.definition);
  await ensureAuditSchema(db);
  const next=expectedRevision+1, now=Date.now();
  const result=await db.batch([
    db.prepare(
      "INSERT INTO card_publication_revisions (catalog_id,revision,fingerprint,card_json,rules_json,actor_id,created_at) "+
      "SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(revision) FROM card_publication_revisions WHERE catalog_id=?),0)=? "+
      "AND COALESCE((SELECT revision FROM card_publication_heads WHERE catalog_id=?),0)=?"
    ).bind(catalogId,next,candidate.fingerprint,JSON.stringify(candidate.card),JSON.stringify(candidate.definition),actorId,now,catalogId,expectedRevision,catalogId,expectedHead),
    db.prepare(
      "INSERT INTO card_publication_heads (catalog_id,revision,published_by,published_at) SELECT ?,?,?,? WHERE changes()=1 "+
      "ON CONFLICT(catalog_id) DO UPDATE SET revision=excluded.revision,published_by=excluded.published_by,published_at=excluded.published_at"
    ).bind(catalogId,next,actorId,now),
    auditStatement(db,{actorId,category:"Compendium",action:"Published card revision",resourceId:catalogId,resourceName:candidate.card.displayName,before:{revision:expectedHead},after:{revision:next,fingerprint:candidate.fingerprint}},true)
  ]);
  if (result[0].meta.changes!==1 || result[1].meta.changes!==1) throw new ConflictError("The card revision has changed. Reload before continuing.");
  return {revision:next,fingerprint:candidate.fingerprint,published:true};
}

/** Administrator testing only: latest staged revision for each printing whose
 * active head is older. Do not mix the card and rules from different revisions. */
export async function loadStagedCardRevisions(db: AccountDatabase) {
  const rows=await db.prepare(
    "SELECT r.catalog_id,r.revision,r.fingerprint,r.card_json,r.rules_json FROM card_publication_revisions r "+
    "LEFT JOIN card_publication_heads h ON h.catalog_id=r.catalog_id "+
    "WHERE r.revision=(SELECT MAX(latest.revision) FROM card_publication_revisions latest WHERE latest.catalog_id=r.catalog_id) "+
    "AND r.revision>COALESCE(h.revision,0) ORDER BY r.catalog_id"
  ).all<{catalog_id:string;revision:number;fingerprint:string;card_json:string;rules_json:string}>();
  return (rows.results??[]).map(row=>{
    const card=JSON.parse(row.card_json) as Candidate["card"],definition=JSON.parse(row.rules_json) as Candidate["definition"];
    if(card.id!==row.catalog_id||definition.cardId!==row.catalog_id||textFingerprint(JSON.stringify({card,definition}))!==row.fingerprint)
      throw new ConflictError("Staged card integrity check failed.");
    return {card,definition,revision:row.revision};
  });
}
