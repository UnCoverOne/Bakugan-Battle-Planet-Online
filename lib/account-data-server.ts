import {
  assembleEntitySnapshot,
  entityKey,
  revisionMap,
  snapshotToSyncRequest,
  USER_DATA_SCHEMA_VERSION,
  validateEntityUpdate,
  validateHistoryRecord,
  validateNewMatchHistoryRecord,
  type UserDataEntityRow,
  type UserDataEntityType,
  type UserDataSyncRequest,
} from "./user-data-entities";
import { MAX_MATCH_RECORDS, type MatchResultRecord, type UserSnapshot } from "./persistence";
import { EMPTY_ACHIEVEMENT_PROGRESS } from "./achievement-progress";
import { completedMatchKey, type MatchResultSnapshot } from "./match-result-navigation";
import { mergeCompletedTrainingMatchIds } from "./persistence";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import { ValidationError } from "./server-errors";

export const MAX_SYNC_BYTES = 4_000_000;
export const MAX_ACCOUNT_BYTES = 8_000_000;
export const MAX_SYNC_ENTITIES = 300;
export const MAX_SYNC_HISTORY = MAX_MATCH_RECORDS;
export const MAX_ACCOUNT_DECK_ROWS = 250;

export type AccountDataPayload = {
  schemaVersion: typeof USER_DATA_SCHEMA_VERSION;
  revisions: Record<string, number>;
  updatedAt: number;
  data: UserSnapshot | null;
  resetVersion: number;
};

export type AccountDataSyncResult = AccountDataPayload & {
  conflicts: string[];
  errors: Array<{ key: string; error: string }>;
  resetMismatch?: boolean;
};

export type AccountDataStats = {
  deckCount: number;
  matchCount: number;
  updatedAt: number;
};

type HistoryRow = {
  event_id: string;
  data_json: string;
  occurred_at: string;
  created_at: number;
};

type PreparedEntity = {
  key: string;
  type: UserDataEntityType;
  id: string;
  expectedRevision: number;
  dataJson: string | null;
  deletedAt: string | null;
};

type LegacyDataRow = {
  user_id: string;
  data_json: string;
  updated_at: number;
};

const textBytes = (value: string | null | undefined) =>
  value ? new TextEncoder().encode(value).byteLength : 0;

async function runBatches(
  db: AccountDatabase,
  statements: D1PreparedStatement[],
  chunkSize = 50,
) {
  for (let index = 0; index < statements.length; index += chunkSize) {
    await db.batch(statements.slice(index, index + chunkSize));
  }
}

export async function ensureAccountDataSchema(db: AccountDatabase) {
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS user_data_entities (user_id TEXT NOT NULL, entity_type TEXT NOT NULL CHECK (entity_type IN ('profile', 'settings', 'preferences', 'collection', 'deck', 'draft')), entity_id TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, data_json TEXT, deleted_at TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, entity_type, entity_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)",
    ),
    db.prepare(
      "CREATE INDEX IF NOT EXISTS user_data_entities_user_updated_idx ON user_data_entities(user_id, updated_at)",
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS user_match_history (user_id TEXT NOT NULL, event_id TEXT NOT NULL, data_json TEXT NOT NULL, occurred_at TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, event_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)",
    ),
    db.prepare(
      "CREATE INDEX IF NOT EXISTS user_match_history_user_occurred_idx ON user_match_history(user_id, occurred_at DESC)",
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS account_data_reset_versions (user_id TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)",
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS user_match_history_reset_ids (user_id TEXT NOT NULL, event_id TEXT NOT NULL, reset_at INTEGER NOT NULL, PRIMARY KEY (user_id, event_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)",
    ),
  ]);
}

export async function getAccountResetVersion(db: AccountDatabase, userId: string) {
  await ensureAccountDataSchema(db);
  const row = await db.prepare(
    "SELECT version FROM account_data_reset_versions WHERE user_id = ?",
  ).bind(userId).first<{ version: number }>();
  return Number(row?.version ?? 0);
}

export async function readAccountDataRows(db: AccountDatabase, userId: string) {
  const [entities, history] = await db.batch([
    db.prepare(
      "SELECT entity_type, entity_id, revision, data_json, deleted_at, updated_at FROM user_data_entities WHERE user_id = ? ORDER BY entity_type, entity_id",
    ).bind(userId),
    db.prepare(
      `SELECT event_id, data_json, occurred_at, created_at FROM user_match_history WHERE user_id = ? ORDER BY occurred_at DESC LIMIT ${MAX_MATCH_RECORDS}`,
    ).bind(userId),
  ]);
  const rows = (entities.results ?? []) as UserDataEntityRow[];
  const historyRows = (history.results ?? []) as HistoryRow[];
  const records = historyRows.flatMap((row) => {
    try {
      return [JSON.parse(row.data_json) as MatchResultRecord];
    } catch {
      return [];
    }
  });
  return { rows, historyRows, records };
}

async function readAccountEntityRows(db: AccountDatabase, userId: string) {
  const result = await db.prepare(
    "SELECT entity_type, entity_id, revision, data_json, deleted_at, updated_at FROM user_data_entities WHERE user_id = ? ORDER BY entity_type, entity_id",
  ).bind(userId).all<UserDataEntityRow>();
  return (result.results ?? []) as UserDataEntityRow[];
}

async function readAccountSyncState(db: AccountDatabase, userId: string) {
  const entities = await db.prepare(
    "SELECT entity_type, entity_id, revision, data_json, deleted_at, updated_at FROM user_data_entities WHERE user_id = ? ORDER BY entity_type, entity_id",
  ).bind(userId).all<UserDataEntityRow>();
  return {
    rows: (entities.results ?? []) as UserDataEntityRow[],
    // Match history is append-only and owned by its dedicated endpoint. Avoid
    // scanning the full archive during every unrelated entity write.
    historyBytes: 0,
  };
}

export async function migrateLegacyAccountSnapshot(db: AccountDatabase, userId: string) {
  const count = await db.prepare(
    "SELECT COUNT(*) AS count FROM user_data_entities WHERE user_id = ?",
  ).bind(userId).first<{ count: number }>();
  if (Number(count?.count) > 0) return;
  const legacy = await db.prepare(
    "SELECT data_json FROM user_data WHERE user_id = ?",
  ).bind(userId).first<{ data_json: string }>();
  if (!legacy?.data_json) return;

  let snapshot: UserSnapshot;
  try {
    snapshot = JSON.parse(legacy.data_json) as UserSnapshot;
  } catch {
    return;
  }
  const initial = snapshotToSyncRequest(snapshot, {});
  const now = Date.now();
  const statements = [
    ...initial.entities.map((entity) => db.prepare(
      "INSERT OR IGNORE INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
    ).bind(
      userId,
      entity.type,
      entity.id,
      entity.data == null ? null : JSON.stringify(entity.data),
      entity.deletedAt ?? null,
      now,
    )),
    ...initial.history.map((record) => db.prepare(
      "INSERT OR IGNORE INTO user_match_history (user_id, event_id, data_json, occurred_at, created_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(userId, record.id, JSON.stringify(record), record.at, now)),
  ];
  await runBatches(db, statements);
}

export async function loadAccountDataPayload(
  db: AccountDatabase,
  userId: string,
): Promise<AccountDataPayload> {
  await migrateLegacyAccountSnapshot(db, userId);
  const [{ rows, records }, resetVersion] = await Promise.all([
    readAccountDataRows(db, userId),
    getAccountResetVersion(db, userId),
  ]);
  return {
    schemaVersion: USER_DATA_SCHEMA_VERSION,
    revisions: revisionMap(rows),
    updatedAt: Math.max(0, ...rows.map((row) => row.updated_at)),
    data: assembleEntitySnapshot(rows, records),
    resetVersion,
  };
}

export async function loadAccountMatchHistory(
  db: AccountDatabase,
  userId: string,
): Promise<MatchResultRecord[]> {
  const result = await db.prepare(
    "SELECT event_id, data_json, occurred_at, created_at FROM user_match_history WHERE user_id = ? ORDER BY occurred_at DESC, created_at DESC",
  ).bind(userId).all<HistoryRow>();
  return ((result.results ?? []) as HistoryRow[]).flatMap((row) => {
    try {
      const record = JSON.parse(row.data_json) as MatchResultRecord;
      validateHistoryRecord(record);
      return [record];
    } catch {
      return [];
    }
  });
}

export async function saveAccountMatchRecord(
  db: AccountDatabase,
  userId: string,
  candidate: unknown,
): Promise<MatchResultRecord> {
  try {
    validateNewMatchHistoryRecord(candidate);
  } catch (error) {
    throw new ValidationError(
      error instanceof Error ? error.message : "History record is invalid.",
    );
  }
  const record = candidate as MatchResultRecord;
  const tombstone = await db.prepare(
    "SELECT 1 AS blocked FROM user_match_history_reset_ids WHERE user_id = ? AND event_id = ?",
  ).bind(userId, record.id).first<{ blocked: number }>();
  if (tombstone) {
    throw new ValidationError("This match was removed by a history reset and cannot be restored.");
  }
  const recordJson = JSON.stringify(record);
  // Atomic with respect to concurrent administrator resets on other sessions.
  const saved = await db.prepare(
    "INSERT INTO user_match_history (user_id, event_id, data_json, occurred_at, created_at) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user_match_history_reset_ids WHERE user_id = ? AND event_id = ?) ON CONFLICT(user_id, event_id) DO UPDATE SET data_json = excluded.data_json, occurred_at = excluded.occurred_at",
  ).bind(userId, record.id, recordJson, record.at, Date.now(), userId, record.id).run();
  if (!saved.meta.changes) {
    throw new ValidationError("This match was removed by a history reset and cannot be restored.");
  }
  return record;
}

function validateSyncRequest(
  body: Partial<UserDataSyncRequest>,
): asserts body is UserDataSyncRequest {
  if (
    body.schemaVersion !== USER_DATA_SCHEMA_VERSION
    || !Array.isArray(body.entities)
    || !Array.isArray(body.history)
    || body.entities.length > MAX_SYNC_ENTITIES
    || body.history.length > MAX_SYNC_HISTORY
  ) {
    throw new ValidationError("Sync batch is invalid.");
  }
}

export async function syncAccountData(
  db: AccountDatabase,
  userId: string,
  body: Partial<UserDataSyncRequest>,
): Promise<AccountDataSyncResult> {
  validateSyncRequest(body);
  const resetVersion = await getAccountResetVersion(db, userId);
  if ((body.resetVersion ?? 0) !== resetVersion) {
    // The account was intentionally reset. Do not accept a stale browser
    // snapshot just because the old entities and revisions were deleted.
    return {
      ...(await loadAccountDataPayload(db, userId)),
      conflicts: [],
      errors: [],
      resetMismatch: true,
    };
  }

  const errors: Array<{ key: string; error: string }> = [];
  const preparedEntities: PreparedEntity[] = [];
  const suppliedKeys = new Set<string>();
  for (const candidate of body.entities) {
    let key = "unknown";
    try {
      validateEntityUpdate(candidate);
      key = entityKey(candidate.type, candidate.id);
      if (suppliedKeys.has(key)) {
        throw new Error(`Sync entity ${key} was supplied more than once.`);
      }
      suppliedKeys.add(key);
      preparedEntities.push({
        key,
        type: candidate.type,
        id: candidate.id,
        expectedRevision: candidate.expectedRevision,
        dataJson: candidate.data == null ? null : JSON.stringify(candidate.data),
        deletedAt: candidate.deletedAt ?? null,
      });
    } catch (error) {
      errors.push({
        key,
        error: error instanceof Error ? error.message : "Entity is invalid.",
      });
    }
  }

  const validHistory: MatchResultRecord[] = [];
  const suppliedHistoryIds = new Set<string>();
  for (const candidate of body.history) {
    try {
      validateHistoryRecord(candidate);
      if (suppliedHistoryIds.has(candidate.id)) {
        throw new Error(`History record ${candidate.id} was supplied more than once.`);
      }
      suppliedHistoryIds.add(candidate.id);
      validHistory.push(candidate);
    } catch (error) {
      errors.push({
        key: `history:${String((candidate as { id?: unknown })?.id ?? "unknown")}`,
        error: error instanceof Error ? error.message : "History record is invalid.",
      });
    }
  }

  const { rows: currentRows, historyBytes } = await readAccountSyncState(db, userId);
  const currentByKey = new Map(
    currentRows.map((row) => [entityKey(row.entity_type, row.entity_id), row]),
  );
  let estimatedBytes = currentRows.reduce(
    (sum, row) => sum + textBytes(row.data_json),
    0,
  ) + historyBytes;
  let deckRows = currentRows.filter((row) => row.entity_type === "deck").length;
  const conflicts = new Set<string>();
  const mutations: D1PreparedStatement[] = [];
  const deletedDeckIds = new Set<string>();
  const expectedFinal = new Map<
    string,
    { dataJson: string | null; deletedAt: string | null }
  >();
  const now = Date.now();

  for (const candidate of preparedEntities) {
    const current = currentByKey.get(candidate.key);
    const identical = current?.data_json === candidate.dataJson
      && current?.deleted_at === candidate.deletedAt;
    if (current && current.revision !== candidate.expectedRevision) {
      if (!identical) conflicts.add(candidate.key);
      continue;
    }
    if (!current && candidate.expectedRevision !== 0) {
      conflicts.add(candidate.key);
      continue;
    }
    const nextBytes = estimatedBytes
      - textBytes(current?.data_json)
      + textBytes(candidate.dataJson);
    if (nextBytes > MAX_ACCOUNT_BYTES) {
      errors.push({ key: candidate.key, error: "Account recovery storage is full." });
      continue;
    }
    if (!current && candidate.type === "deck") {
      if (deckRows >= MAX_ACCOUNT_DECK_ROWS) {
        errors.push({
          key: candidate.key,
          error: "Account deck and deletion storage is full.",
        });
        continue;
      }
      deckRows += 1;
    }
    if (!identical) {
      mutations.push(current
        ? db.prepare(
          "UPDATE user_data_entities SET revision = revision + 1, data_json = ?, deleted_at = ?, updated_at = ? WHERE user_id = ? AND entity_type = ? AND entity_id = ? AND revision = ?",
        ).bind(
          candidate.dataJson,
          candidate.deletedAt,
          now,
          userId,
          candidate.type,
          candidate.id,
          candidate.expectedRevision,
        )
        : db.prepare(
          "INSERT OR IGNORE INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
        ).bind(
          userId,
          candidate.type,
          candidate.id,
          candidate.dataJson,
          candidate.deletedAt,
          now,
        ));
    }
    if (candidate.type === "deck" && candidate.deletedAt) deletedDeckIds.add(candidate.id);
    expectedFinal.set(candidate.key, {
      dataJson: candidate.dataJson,
      deletedAt: candidate.deletedAt,
    });
    estimatedBytes = nextBytes;
  }

  const existingHistory = new Set<string>();
  const resetHistoryIds = new Set<string>();
  if (validHistory.length) {
    const resetIds = await db.prepare(
      "SELECT event_id FROM user_match_history_reset_ids WHERE user_id = ?",
    ).bind(userId).all<{ event_id: string }>();
    for (const row of resetIds.results ?? []) resetHistoryIds.add(row.event_id);
  }
  if (validHistory.length) {
    const historyIds = await db.prepare(
      "SELECT event_id FROM user_match_history WHERE user_id = ?",
    ).bind(userId).all<{ event_id: string }>();
    for (const row of historyIds.results ?? []) existingHistory.add(row.event_id);
  }
  for (const record of validHistory) {
    if (resetHistoryIds.has(record.id)) {
      errors.push({
        key: `history:${record.id}`,
        error: "This match was removed by a history reset and cannot be restored.",
      });
      continue;
    }
    if (existingHistory.has(record.id)) continue;
    const recordJson = JSON.stringify(record);
    if (estimatedBytes + textBytes(recordJson) > MAX_ACCOUNT_BYTES) {
      errors.push({
        key: `history:${record.id}`,
        error: "Account recovery storage is full.",
      });
      continue;
    }
    mutations.push(db.prepare(
      "INSERT OR IGNORE INTO user_match_history (user_id, event_id, data_json, occurred_at, created_at) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user_match_history_reset_ids WHERE user_id = ? AND event_id = ?)",
    ).bind(userId, record.id, recordJson, record.at, now, userId, record.id));
    existingHistory.add(record.id);
    estimatedBytes += textBytes(recordJson);
  }

  await runBatches(db, mutations);
  if (deletedDeckIds.size) {
    await ensureAdministrationSchema(db);
    await runBatches(db, [...deletedDeckIds].map((deckId) => db.prepare(
      "DELETE FROM public_deck_favorites WHERE deck_id = ?",
    ).bind(deckId)));
  }

  const latestRows = mutations.length
    ? await readAccountEntityRows(db, userId)
    : currentRows;
  const latestByKey = new Map(
    latestRows.map((row) => [entityKey(row.entity_type, row.entity_id), row]),
  );
  for (const [key, expected] of expectedFinal) {
    const latest = latestByKey.get(key);
    if (
      !latest
      || latest.data_json !== expected.dataJson
      || latest.deleted_at !== expected.deletedAt
    ) {
      conflicts.add(key);
    }
  }
  let responseRows = latestRows;
  let data: UserSnapshot | null = null;
  if (conflicts.size) {
    const conflictState = await readAccountDataRows(db, userId);
    responseRows = conflictState.rows;
    data = assembleEntitySnapshot(conflictState.rows, conflictState.records);
  }
  const revisionRows = conflicts.size
    ? responseRows
    : responseRows.filter((row) => suppliedKeys.has(entityKey(row.entity_type, row.entity_id)));
  return {
    schemaVersion: USER_DATA_SCHEMA_VERSION,
    revisions: revisionMap(revisionRows),
    updatedAt: Math.max(0, ...revisionRows.map((row) => row.updated_at)),
    data,
    conflicts: [...conflicts],
    errors,
    resetVersion,
  };
}

async function planHistoryReset(db: AccountDatabase, userId: string, now: number) {
  const row = await db.prepare(
    "SELECT data_json FROM user_data_entities WHERE user_id = ? AND entity_type = 'preferences' AND entity_id = 'main'",
  ).bind(userId).first<{ data_json: string | null }>();
  let preferences: Record<string, unknown> = {};
  try {
    const decoded: unknown = JSON.parse(row?.data_json ?? "{}");
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      preferences = decoded as Record<string, unknown>;
    }
  } catch {
    // Damaged saved preferences must not prevent a history reset.
  }
  const candidate = preferences.activeTrainingMatch;
  const savedMatch = candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate as MatchResultSnapshot : null;
  // A BO3 1-0 result is finished game one, despite not being a finished series.
  const finishedGameKey = savedMatch && typeof savedMatch.id === "string"
    ? completedMatchKey(savedMatch) : "";
  const tombstones = [
    db.prepare(
      "INSERT OR IGNORE INTO user_match_history_reset_ids (user_id, event_id, reset_at) SELECT user_id, event_id, ? FROM user_match_history WHERE user_id = ?",
    ).bind(now, userId),
    ...(finishedGameKey ? [
      db.prepare(
        "INSERT OR IGNORE INTO user_match_history_reset_ids (user_id, event_id, reset_at) VALUES (?, ?, ?)",
      ).bind(userId, finishedGameKey, now),
    ] : []),
  ];
  const updatedPreferences = finishedGameKey && savedMatch
    ? {
        ...preferences,
        activeTrainingMatch: null,
        activeTrainingPlayerId: "",
        completedTrainingMatchIds: mergeCompletedTrainingMatchIds(
          preferences.completedTrainingMatchIds as string[] | undefined,
          [savedMatch.id],
        ),
        updatedAt: now,
      }
    : null;
  return { tombstones, updatedPreferences };
}

export async function resetAccountData(
  db: AccountDatabase,
  userId: string,
  scope: "all" | "decks" | "history" | "settings" | "profile" | "achievements",
  profile?: { displayName: string; faction: string },
  additionalStatements: D1PreparedStatement[] = [],
) {
  await ensureAccountDataSchema(db);
  if (scope !== "all") await migrateLegacyAccountSnapshot(db, userId);
  const now = Date.now();
  const bumpResetVersion = db.prepare(
    "INSERT INTO account_data_reset_versions (user_id, version, updated_at) VALUES (?, 1, ?) ON CONFLICT(user_id) DO UPDATE SET version = version + 1, updated_at = excluded.updated_at",
  ).bind(userId, now);
  const historyReset = scope === "history" || scope === "all"
    ? await planHistoryReset(db, userId, now) : null;
  if (scope === "all") {
    await db.batch([
      ...historyReset!.tombstones,
      db.prepare("DELETE FROM user_data_entities WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM user_match_history WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM user_data WHERE user_id = ?").bind(userId),
      bumpResetVersion,
      ...additionalStatements,
    ]);
    return;
  }
  if (scope === "decks") {
    const preferences = JSON.stringify({
      selectedDeckId: "",
      format: "bo1",
      matchMode: "solo",
      updatedAt: now,
    });
    await db.batch([
      db.prepare(
        "DELETE FROM user_data_entities WHERE user_id = ? AND entity_type IN ('deck', 'draft')",
      ).bind(userId),
      db.prepare(
        "INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, 'preferences', 'main', 1, ?, NULL, ?) ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET revision = revision + 1, data_json = excluded.data_json, deleted_at = NULL, updated_at = excluded.updated_at",
      ).bind(userId, preferences, now),
      bumpResetVersion,
      ...additionalStatements,
    ]);
    return;
  }
  if (scope === "history") {
    await db.batch([
      ...historyReset!.tombstones,
      db.prepare("DELETE FROM user_match_history WHERE user_id = ?").bind(userId),
      ...(historyReset!.updatedPreferences ? [
        db.prepare(
          "INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, 'preferences', 'main', 1, ?, NULL, ?) ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET revision = revision + 1, data_json = excluded.data_json, deleted_at = NULL, updated_at = excluded.updated_at",
        ).bind(userId, JSON.stringify(historyReset!.updatedPreferences), now),
      ] : []),
      bumpResetVersion,
      ...additionalStatements,
    ]);
    return;
  }
  if (scope === "achievements") {
    // Keep the existing profile, decks and match history. Clearing only the
    // completion map is insufficient because achievements can be derived from
    // historical matches and decks. The reset timestamp establishes a fresh
    // start for those calculations.
    const row = await db.prepare(
      "SELECT data_json FROM user_data_entities WHERE user_id = ? AND entity_type = 'profile' AND entity_id = 'main'",
    ).bind(userId).first<{ data_json: string | null }>();
    let previous: Record<string, unknown> = {};
    try {
      const decoded: unknown = JSON.parse(row?.data_json ?? "{}");
      if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
        previous = decoded as Record<string, unknown>;
      }
    } catch {
      // A damaged profile must not prevent resetting its achievement state.
    }
    const updatedProfile = {
      ...previous,
      name: typeof previous.name === "string" && previous.name.trim()
        ? previous.name : profile?.displayName ?? "Brawler",
      faction: typeof previous.faction === "string" && previous.faction.trim()
        ? previous.faction : profile?.faction ?? "Pyrus",
      achievementCompletions: {},
      achievementProgress: EMPTY_ACHIEVEMENT_PROGRESS,
      showcaseAchievementIds: [],
      achievementResetAt: new Date(now).toISOString(),
    };
    await db.batch([
      db.prepare(
        "INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, 'profile', 'main', 1, ?, NULL, ?) ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET revision = revision + 1, data_json = excluded.data_json, deleted_at = NULL, updated_at = excluded.updated_at",
      ).bind(userId, JSON.stringify(updatedProfile), now),
      bumpResetVersion,
      ...additionalStatements,
    ]);
    return;
  }
  const type: UserDataEntityType = scope === "settings" ? "settings" : "profile";
  const data = scope === "settings"
    ? null
    : {
      name: profile?.displayName ?? "Brawler",
      faction: profile?.faction ?? "Pyrus",
      signedIn: false,
    };
  await db.batch([
    db.prepare(
      "INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at) VALUES (?, ?, 'main', 1, ?, NULL, ?) ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET revision = revision + 1, data_json = excluded.data_json, deleted_at = NULL, updated_at = excluded.updated_at",
    ).bind(userId, type, data == null ? null : JSON.stringify(data), now),
    bumpResetVersion,
    ...additionalStatements,
  ]);
}

export async function deleteAccountData(db: AccountDatabase, userId: string, additionalStatements: D1PreparedStatement[] = []) {
  await ensureAccountDataSchema(db);
  await db.batch([
    db.prepare("DELETE FROM user_data_entities WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM user_match_history WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM user_data WHERE user_id = ?").bind(userId),
    ...additionalStatements,
  ]);
}

export async function accountDataStatsByUser(db: AccountDatabase) {
  await ensureAccountDataSchema(db);
  const [entities, history, legacy] = await db.batch([
    db.prepare(
      "SELECT user_id, SUM(CASE WHEN entity_type = 'deck' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS deck_count, MAX(updated_at) AS updated_at FROM user_data_entities GROUP BY user_id",
    ),
    db.prepare(
      "SELECT user_id, COUNT(*) AS match_count, MAX(created_at) AS updated_at FROM user_match_history GROUP BY user_id",
    ),
    db.prepare(
      "SELECT user_id, data_json, updated_at FROM user_data WHERE NOT EXISTS (SELECT 1 FROM user_data_entities WHERE user_data_entities.user_id = user_data.user_id)",
    ),
  ]);
  const stats = new Map<string, AccountDataStats>();
  for (const row of (entities.results ?? []) as Array<{
    user_id: string;
    deck_count: number;
    updated_at: number;
  }>) {
    stats.set(row.user_id, {
      deckCount: Number(row.deck_count) || 0,
      matchCount: 0,
      updatedAt: Number(row.updated_at) || 0,
    });
  }
  for (const row of (history.results ?? []) as Array<{
    user_id: string;
    match_count: number;
    updated_at: number;
  }>) {
    const current = stats.get(row.user_id) ?? {
      deckCount: 0,
      matchCount: 0,
      updatedAt: 0,
    };
    current.matchCount = Number(row.match_count) || 0;
    current.updatedAt = Math.max(current.updatedAt, Number(row.updated_at) || 0);
    stats.set(row.user_id, current);
  }
  for (const row of (legacy.results ?? []) as LegacyDataRow[]) {
    try {
      const snapshot = JSON.parse(row.data_json) as Partial<UserSnapshot>;
      stats.set(row.user_id, {
        deckCount: Array.isArray(snapshot.decks) ? snapshot.decks.length : 0,
        matchCount: Array.isArray(snapshot.history) ? snapshot.history.length : 0,
        updatedAt: Number(row.updated_at) || 0,
      });
    } catch {
      stats.set(row.user_id, {
        deckCount: 0,
        matchCount: 0,
        updatedAt: Number(row.updated_at) || 0,
      });
    }
  }
  return stats;
}
