import {canonicalDeckRestrictions} from "./deck-validation";
import { auditStatement, ensureAuditSchema } from "./admin-audit-server";
import type { AccountDatabase, AccountUser } from "./account-server";
import { CARDS } from "./data";
import { ConflictError, ValidationError } from "./server-errors";
import { isLobbyMeta, validMetaSets, orderedMetaSets } from "./meta-formats";
import type { DeckRestriction } from "./deck-validation";
import {
  eloTransfer,
  rankForBp,
  RANKED_DEFAULT_DECK_SIZE,
  RANKED_MAX_COPY_LIMIT,
  rankedMeta, rankedCopyLimit, rankedEnabledSets,
  RANKED_MAX_DECK_SIZE,
  RANKED_MIN_DECK_SIZE,
  RANKED_STARTING_BP,
  type RankedRuleset,
  type RankedSettlement,
} from "./ranked";

let rankedSchemaReady = false;

function normalizeRankedDeckSize(value: unknown, fallback = RANKED_DEFAULT_DECK_SIZE) {
  const deckSize = Number(value);
  return Number.isInteger(deckSize) && deckSize >= RANKED_MIN_DECK_SIZE && deckSize <= RANKED_MAX_DECK_SIZE
    ? deckSize
    : fallback;
}

export async function ensureRankedSchema(db: AccountDatabase) {
  if (rankedSchemaReady) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS ranked_ratings (user_id TEXT PRIMARY KEY NOT NULL, bp INTEGER NOT NULL DEFAULT 1000, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, last_achieved_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ranked_ratings_leaderboard_idx ON ranked_ratings(bp DESC, wins DESC, last_achieved_at ASC)"),
    db.prepare("CREATE TABLE IF NOT EXISTS ranked_series (series_id TEXT PRIMARY KEY NOT NULL, ruleset_version INTEGER NOT NULL, player_one_user_id TEXT NOT NULL, player_two_user_id TEXT NOT NULL, winner_user_id TEXT, loser_user_id TEXT, score TEXT NOT NULL DEFAULT '', transfer INTEGER, settlement_token TEXT, settled_at INTEGER, created_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS ranked_rating_events (series_id TEXT PRIMARY KEY NOT NULL, winner_user_id TEXT NOT NULL, loser_user_id TEXT NOT NULL, winner_before INTEGER NOT NULL, loser_before INTEGER NOT NULL, transfer INTEGER NOT NULL, winner_after INTEGER NOT NULL, loser_after INTEGER NOT NULL, settled_at INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ranked_rating_events_winner_idx ON ranked_rating_events(winner_user_id, settled_at DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS ranked_rating_events_loser_idx ON ranked_rating_events(loser_user_id, settled_at DESC)"),
  ]);
  rankedSchemaReady = true;
}

function constructionIdentity(card: (typeof CARDS)[number]) {
  const record = card as (typeof card & { constructionIdentity?: string });
  return record.constructionIdentity ?? `${card.name ?? card.displayName ?? card.catalogId}|${card.effect ?? ""}`;
}

function normalizeRestriction(value: unknown): DeckRestriction | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const limit = input.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0 || limit >= RANKED_MAX_COPY_LIMIT) return null;
  const catalogId = String(input.catalogId ?? "");
  const card = CARDS.find((candidate) => candidate.catalogId === catalogId);
  const identity = card ? constructionIdentity(card) : String(input.constructionIdentity ?? "").trim();
  if (!identity) return null;
  return { constructionIdentity: identity, limit, reason: String(input.reason ?? "").trim().slice(0, 300) };
}

function parseRuleset(value: string | null | undefined): RankedRuleset | null {
  if (!value) return null;
  try {
    const raw = JSON.parse(value) as Partial<RankedRuleset>;
    if (!Number.isInteger(raw.version) || Number(raw.version) < 1 || !Array.isArray(raw.restrictions)) return null;
    return {
      version: Number(raw.version),
      deckSize: normalizeRankedDeckSize(raw.deckSize),
      meta: "competitive",
      enabledSets: rankedEnabledSets(raw),
      copyLimit: rankedCopyLimit(raw),
      restrictions: canonicalDeckRestrictions(raw.restrictions.map(normalizeRestriction).filter((item): item is DeckRestriction => Boolean(item))),
      publishedAt: Number(raw.publishedAt) || 0,
      publishedBy: raw.publishedBy ? String(raw.publishedBy) : undefined,
    };
  } catch {
    return null;
  }
}

export async function getActiveRankedRuleset(db: AccountDatabase): Promise<RankedRuleset> {
  await ensureRankedSchema(db);
  const row = await db.prepare("SELECT data_json FROM admin_resources WHERE resource_type = 'ranked-ruleset' AND resource_id = 'active'")
    .first<{ data_json: string }>();
  return parseRuleset(row?.data_json) ?? { version: 1, deckSize: RANKED_DEFAULT_DECK_SIZE, meta: rankedMeta({}), enabledSets: rankedEnabledSets({}), copyLimit: rankedCopyLimit({}), restrictions: [], publishedAt: 0 };
}

export async function getRankedRulesAdministration(db: AccountDatabase) {
  await ensureRankedSchema(db);
  const [active, draftRow, historyRows, indicatorRows] = await Promise.all([
    getActiveRankedRuleset(db),
    db.prepare("SELECT data_json, updated_at FROM admin_resources WHERE resource_type = 'ranked-ruleset' AND resource_id = 'draft'").first<{ data_json: string; updated_at: number }>(),
    db.prepare("SELECT resource_id, data_json FROM admin_resources WHERE resource_type = 'ranked-ruleset-history' ORDER BY updated_at DESC LIMIT 25").all(),
    db.prepare(`SELECT first_user.display_name AS first_name, second_user.display_name AS second_name,
      COUNT(*) AS series_count, MAX(ranked_series.settled_at) AS last_seen
      FROM ranked_series
      JOIN users first_user ON first_user.id = ranked_series.player_one_user_id
      JOIN users second_user ON second_user.id = ranked_series.player_two_user_id
      WHERE ranked_series.settled_at IS NOT NULL AND ranked_series.settled_at >= ?
      GROUP BY CASE WHEN player_one_user_id < player_two_user_id THEN player_one_user_id ELSE player_two_user_id END,
        CASE WHEN player_one_user_id < player_two_user_id THEN player_two_user_id ELSE player_one_user_id END
      HAVING COUNT(*) >= 4 ORDER BY series_count DESC, last_seen DESC LIMIT 30`)
      .bind(Date.now() - 86_400_000).all<Record<string, unknown>>(),
  ]);
  const savedDraft = parseRuleset(draftRow?.data_json);
  const draft = savedDraft?.version === active.version ? savedDraft : active;
  const history = (historyRows.results ?? []).map((row) => parseRuleset(String(row.data_json))).filter((item): item is RankedRuleset => Boolean(item));
  return {
    active,
    draft,
    draftUpdatedAt: draftRow?.updated_at ?? 0,
    history,
    indicators: (indicatorRows.results ?? []).map((row) => ({
      firstName: String(row.first_name),
      secondName: String(row.second_name),
      seriesCount: Number(row.series_count),
      lastSeen: Number(row.last_seen),
      reason: "Repeated Ranked opponents within 24 hours",
    })),
    cards: CARDS.filter((card) => card.type !== "Character").map((card) => ({
      catalogId: card.catalogId,
      name: card.displayName,
      constructionIdentity: constructionIdentity(card),
    })),
  };
}

function normalizedRestrictions(value: unknown) {
  if (!Array.isArray(value)) throw new ValidationError("Restrictions must be an array.");
  const entries:DeckRestriction[]=[];
  for (const raw of value) {
    const restriction = normalizeRestriction(raw);
    if (!restriction) throw new ValidationError("Invalid card restriction.");
    entries.push(restriction);
  }
  return canonicalDeckRestrictions(entries);
}

type RulesetSettings = { enabledSets?: unknown; meta?: unknown; copyLimit?: unknown; expectedVersion?: unknown; expectedDraftUpdatedAt?: unknown };
function settingsFor(active: RankedRuleset, settings: RulesetSettings) {
  if (settings.expectedVersion !== undefined && settings.expectedVersion !== active.version) throw new ConflictError("The active ruleset changed. Reload before editing.");
  const meta = "competitive" as const;
  const sets = settings.enabledSets ?? (isLobbyMeta(settings.meta) && settings.meta !== "competitive" ? rankedEnabledSets({meta:settings.meta}) : rankedEnabledSets(active));
  if (!validMetaSets(sets)) throw new ValidationError("Select at least one valid Competitive set.");
  const enabledSets = orderedMetaSets(sets);
  const copyLimit = settings.copyLimit ?? rankedCopyLimit(active);
  if (settings.meta !== undefined && (!isLobbyMeta(settings.meta) || settings.meta === "custom")) throw new ValidationError("Choose a valid Ranked Meta.");
  if (typeof copyLimit !== "number" || !Number.isInteger(copyLimit) || copyLimit < 1 || copyLimit > RANKED_MAX_COPY_LIMIT) throw new ValidationError("Invalid default copy limit.");
  return { meta, copyLimit, enabledSets };
}

async function currentDraft(db: AccountDatabase, settings: RulesetSettings) {
  const row = await db.prepare("SELECT data_json, updated_at FROM admin_resources WHERE resource_type = 'ranked-ruleset' AND resource_id = 'draft'").first<{data_json:string; updated_at:number}>();
  const updatedAt = row?.updated_at ?? 0;
  if (settings.expectedDraftUpdatedAt !== undefined && settings.expectedDraftUpdatedAt !== updatedAt) {
    throw new ConflictError("The saved draft changed. Reload before editing.");
  }
  return { row, updatedAt };
}
// Both version and draft revision are checked within the atomic D1 batch, not
// only in the preceding read, so simultaneous administrator writes cannot win.
const rulesetWriteGuard = "COALESCE((SELECT json_extract(data_json, '$.version') FROM admin_resources WHERE resource_type='ranked-ruleset' AND resource_id='active'), 1)=? AND COALESCE((SELECT updated_at FROM admin_resources WHERE resource_type='ranked-ruleset' AND resource_id='draft'), 0)=?";

export async function saveRankedRulesDraft(db: AccountDatabase, restrictions: unknown, deckSize: unknown, administratorId: string, settings: RulesetSettings = {}) {
  const active = await getActiveRankedRuleset(db);
  const configuration = settingsFor(active, settings);
  const draft: RankedRuleset = {
    ...active,
    ...configuration,
    deckSize: normalizeRankedDeckSize(deckSize, active.deckSize),
    restrictions: normalizedRestrictions(restrictions),
  };
  await ensureAuditSchema(db);
  const { row: previous, updatedAt } = await currentDraft(db, settings);
  const before = parseRuleset(previous?.data_json) ?? active;
  const [write] = await db.batch([
    db.prepare(`INSERT INTO admin_resources (resource_type, resource_id, data_json, enabled, updated_by, updated_at) SELECT 'ranked-ruleset', 'draft', ?, 1, ?, ? WHERE ${rulesetWriteGuard} ON CONFLICT(resource_type, resource_id) DO UPDATE SET data_json=excluded.data_json,enabled=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).bind(JSON.stringify(draft),administratorId,Math.max(Date.now(), updatedAt + 1),active.version,updatedAt),
    auditStatement(db,{actorId:administratorId,category:"Ranked",action:"Saved draft",resourceId:"draft",resourceName:"Competitive ruleset draft",before,after:draft},true),
  ]);
  if (!write.meta?.changes) throw new ConflictError("The ruleset or draft changed. Reload before editing.");
  return draft;
}

export async function publishRankedRules(db: AccountDatabase, restrictions: unknown, deckSize: unknown, administratorId: string, settings: RulesetSettings = {}) {
  const active = await getActiveRankedRuleset(db);
  const configuration = settingsFor(active, settings);
  const ruleset: RankedRuleset = {
    ...configuration,
    version: active.version + 1,
    deckSize: normalizeRankedDeckSize(deckSize, active.deckSize),
    restrictions: normalizedRestrictions(restrictions),
    publishedAt: Date.now(),
    publishedBy: administratorId,
  };
  await ensureAuditSchema(db);
  const { updatedAt } = await currentDraft(db, settings);
  const [, write] = await db.batch([
    db.prepare("INSERT OR IGNORE INTO admin_resources (resource_type, resource_id, data_json, enabled, updated_by, updated_at) VALUES ('ranked-ruleset-history', ?, ?, 1, ?, ?)").bind(`v${active.version}`, JSON.stringify(active), active.publishedBy ?? administratorId, active.publishedAt),
    db.prepare(`INSERT INTO admin_resources (resource_type, resource_id, data_json, enabled, updated_by, updated_at) SELECT 'ranked-ruleset', 'active', ?, 1, ?, ? WHERE ${rulesetWriteGuard} ON CONFLICT(resource_type, resource_id) DO UPDATE SET data_json = excluded.data_json, enabled = 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(JSON.stringify(ruleset), administratorId, ruleset.publishedAt, active.version, updatedAt),
    db.prepare("INSERT INTO admin_resources (resource_type, resource_id, data_json, enabled, updated_by, updated_at) SELECT 'ranked-ruleset-history', ?, ?, 1, ?, ? WHERE changes()>0")
      .bind(`v${ruleset.version}`, JSON.stringify(ruleset), administratorId, ruleset.publishedAt),
    auditStatement(db,{actorId:administratorId,category:"Ranked",action:"Published ruleset",resourceId:`v${ruleset.version}`,resourceName:`Version ${ruleset.version}`,before:active,after:ruleset},true),
    db.prepare("DELETE FROM admin_resources WHERE resource_type = 'ranked-ruleset' AND resource_id = 'draft' AND changes()>0"),
  ]);
  if (!write.meta?.changes) throw new ConflictError("The ruleset or draft changed. Reload before editing.");
  return ruleset;
}

export async function rollbackRankedRules(db: AccountDatabase, sourceVersion: number, administratorId: string) {
  const row = await db.prepare("SELECT data_json FROM admin_resources WHERE resource_type = 'ranked-ruleset-history' AND resource_id = ?")
    .bind(`v${sourceVersion}`).first<{ data_json: string }>();
  const source = parseRuleset(row?.data_json);
  if (!source) throw new Error("That Ranked ruleset version is unavailable.");
  return publishRankedRules(db, source.restrictions, source.deckSize, administratorId, {enabledSets: rankedEnabledSets(source), copyLimit: rankedCopyLimit(source)});
}

type RatingEventRow = {
  series_id: string;
  winner_user_id: string;
  loser_user_id: string;
  winner_before: number;
  loser_before: number;
  transfer: number;
  winner_after: number;
  loser_after: number;
  settled_at: number;
};

function settlementFromRow(row: RatingEventRow): RankedSettlement {
  return {
    seriesId: row.series_id,
    winnerUserId: row.winner_user_id,
    loserUserId: row.loser_user_id,
    winnerBefore: row.winner_before,
    loserBefore: row.loser_before,
    transfer: row.transfer,
    winnerAfter: row.winner_after,
    loserAfter: row.loser_after,
    settledAt: row.settled_at,
  };
}

export async function settleRankedSeries(db: AccountDatabase, input: {
  seriesId: string;
  rulesetVersion: number;
  playerOneUserId: string;
  playerTwoUserId: string;
  winnerUserId: string;
  loserUserId: string;
  score: string;
}): Promise<RankedSettlement> {
  await ensureRankedSchema(db);
  const existing = await db.prepare("SELECT * FROM ranked_rating_events WHERE series_id = ?").bind(input.seriesId).first<RatingEventRow>();
  if (existing) return settlementFromRow(existing);
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO ranked_ratings (user_id, bp, wins, losses, last_achieved_at, updated_at) VALUES (?, ?, 0, 0, ?, ?)").bind(input.playerOneUserId, RANKED_STARTING_BP, now, now),
    db.prepare("INSERT OR IGNORE INTO ranked_ratings (user_id, bp, wins, losses, last_achieved_at, updated_at) VALUES (?, ?, 0, 0, ?, ?)").bind(input.playerTwoUserId, RANKED_STARTING_BP, now, now),
    db.prepare("INSERT OR IGNORE INTO ranked_series (series_id, ruleset_version, player_one_user_id, player_two_user_id, score, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(input.seriesId, input.rulesetVersion, input.playerOneUserId, input.playerTwoUserId, input.score, now),
  ]);
  const ratings = await db.prepare("SELECT user_id, bp FROM ranked_ratings WHERE user_id IN (?, ?)")
    .bind(input.winnerUserId, input.loserUserId).all<{ user_id: string; bp: number }>();
  const byUser = new Map((ratings.results ?? []).map((row) => [row.user_id, row.bp]));
  const winnerBefore = byUser.get(input.winnerUserId) ?? RANKED_STARTING_BP;
  const loserBefore = byUser.get(input.loserUserId) ?? RANKED_STARTING_BP;
  const { transfer } = eloTransfer(winnerBefore, loserBefore);
  const token = crypto.randomUUID();
  await db.batch([
    db.prepare("UPDATE ranked_series SET settlement_token = ? WHERE series_id = ? AND settled_at IS NULL AND settlement_token IS NULL").bind(token, input.seriesId),
    db.prepare("UPDATE ranked_ratings SET bp = bp + ?, wins = wins + 1, last_achieved_at = ?, updated_at = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM ranked_series WHERE series_id = ? AND settlement_token = ? AND settled_at IS NULL)").bind(transfer, now, now, input.winnerUserId, input.seriesId, token),
    db.prepare("UPDATE ranked_ratings SET bp = bp - ?, losses = losses + 1, updated_at = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM ranked_series WHERE series_id = ? AND settlement_token = ? AND settled_at IS NULL)").bind(transfer, now, input.loserUserId, input.seriesId, token),
    db.prepare("INSERT INTO ranked_rating_events (series_id, winner_user_id, loser_user_id, winner_before, loser_before, transfer, winner_after, loser_after, settled_at) SELECT ?, ?, ?, (SELECT bp - ? FROM ranked_ratings WHERE user_id = ?), (SELECT bp + ? FROM ranked_ratings WHERE user_id = ?), ?, (SELECT bp FROM ranked_ratings WHERE user_id = ?), (SELECT bp FROM ranked_ratings WHERE user_id = ?), ? WHERE EXISTS (SELECT 1 FROM ranked_series WHERE series_id = ? AND settlement_token = ? AND settled_at IS NULL)").bind(input.seriesId, input.winnerUserId, input.loserUserId, transfer, input.winnerUserId, transfer, input.loserUserId, transfer, input.winnerUserId, input.loserUserId, now, input.seriesId, token),
    db.prepare("UPDATE ranked_series SET winner_user_id = ?, loser_user_id = ?, score = ?, transfer = ?, settled_at = ? WHERE series_id = ? AND settlement_token = ? AND settled_at IS NULL").bind(input.winnerUserId, input.loserUserId, input.score, transfer, now, input.seriesId, token),
  ]);
  const settled = await db.prepare("SELECT * FROM ranked_rating_events WHERE series_id = ?").bind(input.seriesId).first<RatingEventRow>();
  if (!settled) throw new Error("Ranked BP could not be settled.");
  return settlementFromRow(settled);
}

function readSnapshot(value: unknown) {
  try { return JSON.parse(String(value ?? "{}")) as Record<string, unknown>; } catch { return {}; }
}

function publicProfileFromSnapshot(value: unknown) {
  const snapshot = readSnapshot(value);
  const profile = snapshot.profile && typeof snapshot.profile === "object" ? snapshot.profile as Record<string, unknown> : {};
  const decks = Array.isArray(snapshot.decks) ? snapshot.decks : [];
  const showcaseDeckIds = Array.isArray(profile.showcaseDeckIds) ? profile.showcaseDeckIds.map(String) : [];
  return {
    avatarId: String(profile.avatarId ?? "dan"),
    titleId: String(profile.titleId ?? "brawler"),
    coverId: String(profile.coverId ?? "default"),
    showcaseAchievementIds: Array.isArray(profile.showcaseAchievementIds) ? profile.showcaseAchievementIds.map(String).slice(0, 3) : [],
    showcaseDecks: decks.filter((deck): deck is Record<string, unknown> => Boolean(deck && typeof deck === "object"))
      .filter((deck) => deck.visibility === "Public" && showcaseDeckIds.includes(String(deck.id)))
      .slice(0, 3)
      .map((deck) => ({ id: String(deck.id), name: String(deck.name), factions: Array.isArray(deck.factions) ? deck.factions.map(String) : [] })),
  };
}

export async function rankedProfile(db: AccountDatabase, userId: string) {
  await ensureRankedSchema(db);
  const row = await db.prepare("SELECT users.id, users.display_name, users.faction, users.created_at, COALESCE(ranked_ratings.bp, 1000) AS bp, COALESCE(ranked_ratings.wins, 0) AS wins, COALESCE(ranked_ratings.losses, 0) AS losses, json_object('profile',json(profile.data_json),'decks',(SELECT json_group_array(json(d.data_json)) FROM user_data_entities d WHERE d.user_id=users.id AND d.entity_type='deck' AND d.deleted_at IS NULL AND json_extract(d.data_json,'$.visibility')='Public')) AS data_json FROM users LEFT JOIN ranked_ratings ON ranked_ratings.user_id = users.id LEFT JOIN user_data_entities profile ON profile.user_id=users.id AND profile.entity_type='profile' AND profile.entity_id='main' AND profile.deleted_at IS NULL LEFT JOIN account_bans ON account_bans.user_id = users.id WHERE users.id = ? AND account_bans.user_id IS NULL")
    .bind(userId).first<Record<string, unknown>>();
  if (!row) return null;
  const bp = Number(row.bp);
  const wins = Number(row.wins);
  const losses = Number(row.losses);
  return {
    userId: String(row.id), displayName: String(row.display_name), faction: String(row.faction), joinedAt: Number(row.created_at),
    bp, rank: rankForBp(bp), wins, losses, winRate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0,
    ...publicProfileFromSnapshot(row.data_json),
  };
}

export async function rankedLeaderboard(db: AccountDatabase, options: { page: number; pageSize: number; search: string; viewer?: AccountUser | null }) {
  await ensureRankedSchema(db);
  const requestedPage = Number.isFinite(options.page) ? Math.max(1, Math.floor(options.page)) : 1;
  const pageSize = Number.isFinite(options.pageSize) ? Math.min(50, Math.max(10, Math.floor(options.pageSize))) : 25;
  const search = options.search.trim().slice(0, 40);
  const binding = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
  // Privacy filters belong inside the ranked population so every public position,
  // count, search and page excludes hidden accounts before the window function runs.
  const standings = `WITH standings AS (
    SELECT users.id, users.display_name, users.faction, ranked_ratings.bp, ranked_ratings.wins, ranked_ratings.losses,
      ROW_NUMBER() OVER (ORDER BY bp DESC, wins DESC, last_achieved_at ASC, users.id ASC) AS position
    FROM ranked_ratings JOIN users ON users.id = ranked_ratings.user_id
    LEFT JOIN account_bans ON account_bans.user_id = users.id
    WHERE account_bans.user_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM social_hidden_accounts WHERE user_id = users.id)
  )`;
  const where = search ? " WHERE display_name LIKE ? ESCAPE '\\' COLLATE NOCASE" : "";
  const countStatement = db.prepare(standings + " SELECT COUNT(*) AS count FROM standings" + where);
  const count = await (search ? countStatement.bind(binding) : countStatement).first<{ count: number }>();
  const total = Number(count?.count ?? 0);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
  const statement = db.prepare(standings + " SELECT * FROM standings" + where + " ORDER BY position LIMIT ? OFFSET ?");
  const result = await (search ? statement.bind(binding, pageSize, (page - 1) * pageSize) : statement.bind(pageSize, (page - 1) * pageSize)).all<Record<string, unknown>>();
  const entry = (row: Record<string, unknown>) => {
    const bp = Number(row.bp), wins = Number(row.wins), losses = Number(row.losses);
    return { position: Number(row.position), userId: String(row.id), displayName: String(row.display_name), faction: String(row.faction), bp, rank: rankForBp(bp), wins, losses, winRate: wins + losses ? Math.round(wins / (wins + losses) * 100) : 0 };
  };
  const viewerRow = options.viewer ? await db.prepare(standings + " SELECT * FROM standings WHERE id = ?").bind(options.viewer.id).first<Record<string, unknown>>() : null;
  const viewer = viewerRow ? entry(viewerRow) : null;
  // Only disclose the signed-in viewer's own visibility, never a hidden row.
  const viewerHidden = Boolean(options.viewer && !viewerRow && await db.prepare("SELECT 1 AS hidden FROM social_hidden_accounts WHERE user_id = ?").bind(options.viewer.id).first<{ hidden: number }>());
  return { entries: (result.results ?? []).map(entry), page, pageSize, total, viewer, viewerPosition: viewer?.position ?? null, viewerUserId: options.viewer?.id ?? null, viewerHidden };
}
