import { normalizeMatchState, type MatchState } from "./game";

/**
 * Recover an interrupted broadcast when a client retries a command that
 * already committed in D1. Never trust the client or a stale DO snapshot as a
 * source of new state: reconcile by committed version and load D1 if needed.
 *
 * The supplied publisher must revalidate all recipients before sending any
 * per-seat projection, and mark the version complete only on success.
 */
export async function recoverCommittedPublication(
  database: Pick<D1Database,"prepare">,
  storage: { get<T>(key: string): Promise<T | undefined> },
  code: string,
  requiredVersion: number,
  publish: (state: MatchState) => Promise<void>,
): Promise<boolean> {
  if (!Number.isSafeInteger(requiredVersion) || requiredVersion < 0) return false;
  const [snapshot, publishedVersion] = await Promise.all([
    storage.get<MatchState>("snapshot"),
    storage.get<number>("publishedVersion"),
  ]);
  if (snapshot?.code === code
    && snapshot.version >= requiredVersion
    && (publishedVersion ?? -1) >= requiredVersion) return false;

  let latest = snapshot?.code === code ? snapshot : undefined;
  if (!latest || latest.version < requiredVersion) {
    const row = await database.prepare("SELECT state_json FROM matches WHERE code = ?")
      .bind(code).first<{state_json:string}>();
    if (!row?.state_json) return false;
    latest = normalizeMatchState(JSON.parse(row.state_json) as MatchState);
  }
  if (latest.code !== code || latest.version < requiredVersion) return false;
  await publish(latest);
  return true;
}
