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
