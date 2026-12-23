import { textFingerprint } from "./content/catalogue";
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

/** Store a reviewed candidate atomically. Not exposed as live publication until
 * every runtime consumer supports revision snapshots. */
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

/** Capture the active revision manifest in one database read. Persist this
 * manifest with a new match rather than consulting mutable heads on each turn.
 * Staged revisions are deliberately excluded. */
export async function loadCardPublicationManifest(db: AccountDatabase) {
  const result = await db.prepare(
    "SELECT catalog_id, revision FROM card_publication_heads ORDER BY catalog_id"
  ).all<{catalog_id:string;revision:number}>();
  return Object.fromEntries((result.results ?? []).map(row => [row.catalog_id, row.revision]));
}

/** Resolve an explicit manifest, including historical revisions after rollback.
 * An empty manifest retains the source-controlled catalogue. */
export async function loadCardPublicationSnapshot(
  db: AccountDatabase, manifest: Readonly<Record<string, number>>,
) {
  const snapshots = await Promise.all(Object.entries(manifest).map(
    ([catalogId, revision]) => loadCardPublicationRevision(db, catalogId, revision)
  ));
  return {
    manifest: {...manifest},
    cards: Object.fromEntries(snapshots.map(snapshot => [snapshot.catalogId, snapshot.card])),
    definitions: Object.fromEntries(snapshots.map(snapshot => [snapshot.catalogId, snapshot.definition])),
  };
}

/** Convert a resolved snapshot into the same map shape used by the isolated
 * card-testing runtime, without marking published cards as testing drafts.
 * Consumers must scope these maps to a single match or catalogue view. */
export function cardPublicationRuntime(
  snapshot: Awaited<ReturnType<typeof loadCardPublicationSnapshot>>,
) {
  const cards = new Map<string, import("./game").GameCard>();
  const definitions = new Map<string, import("./rules/model").RuleDefinition>();
  for (const [id, card] of Object.entries(snapshot.cards)) {
    const definition = snapshot.definitions[id];
    if (!definition || card.id !== id || definition.cardId !== id) {
      throw new ConflictError("Incomplete card publication snapshot.");
    }
    cards.set(id, {...card, id, catalogId:id});
    definitions.set(id, definition);
  }
  return {cards, definitions};
}
