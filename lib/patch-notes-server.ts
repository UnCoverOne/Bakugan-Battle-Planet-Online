import { auditStatement, ensureAuditSchema } from "./admin-audit-server";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import { ValidationError, ConflictError } from "./server-errors";
import { WEBSITE_PATCHES, type WebsitePatch } from "./content/website-updates";
import {articleKey,articleTypeLabel,type ArticleType} from "./patch-notes-presentation";

export type PatchElement = { id: string; name: string; kind: "card" | "bakugan" | "core"; art?: string };
export type PatchImage = { src: string; alt: string; caption: string };
export type PatchChange = {
  images?: PatchImage[];
  id: string;
  type:
    | "card"
    | "bakugan"
    | "core"
    | "mechanic"
    | "fix"
    | "general"
    | "paragraph"
    | "list"
    | "heading"
    | "notice"
    | "image"
    | "comparison"
    | "textComparison";
  title: string;
  elementId: string;
  before: string;
  after: string;
  explanation: string;
  classification: "buff" | "nerf" | "adjustment" | "fix" | "new";
};
export type PatchSection = { id: string; title: string; changes: PatchChange[] };
export type ManagedPatch = {
  articleType?: ArticleType;
  cover?: PatchImage;
  version: string;
  title: string;
  summary: string;
  status: "draft" | "published" | "archived";
  publishedAt: string | null;
  sections: PatchSection[];
  format?: number;
  hasLive?: boolean;
  revision: number;
  updatedAt: number;
  updatedBy: string;
};

const RESOURCE = "website-patch";
const SETTINGS_RESOURCE = "website-updates-settings";
const SHOWCASE_ID = "home-showcase";
const ARTICLE_KEY = /^(?:release-)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const types = new Set([
  "card",
  "bakugan",
  "core",
  "mechanic",
  "fix",
  "general",
  "paragraph",
  "list",
  "heading",
  "notice",
  "image",
  "comparison",
  "textComparison",
]);
const classifications = new Set(["buff", "nerf", "adjustment", "fix", "new"]);
const text = (value: unknown, max: number) => {
  const result = typeof value === "string" ? value.trim() : "";
  if (result.length > max)
    throw new ValidationError(`Text exceeds the ${max} character limit. Shorten “${result.slice(0, 32)}…”`);
  return result;
};
function cleanImage(value:unknown):PatchImage {
  const img=value&&typeof value==="object"?value as Record<string,unknown>:{};
  const src=text(img.src,250);
  if(src&&!/^\/(?:updates\/1\.0\.0\/(?:home|play|compendium)-(?:legacy|redesign)\.webp|api\/patch-media\/[a-f0-9-]{36})$/.test(src))throw new ValidationError("Invalid patch image.");
  return {src,alt:text(img.alt,250),caption:text(img.caption,250)};
}
function cleanImages(x: Record<string, unknown>): PatchImage[] | undefined {
  if (x.type !== "image" && x.type !== "comparison") return;
  return Array.from({length:x.type==="image"?1:2},(_,i)=>cleanImage(Array.isArray(x.images)?x.images[i]:null));
}

// Import original comparison assets once. Subsequent edits own the blocks, including removals.
function importComparisons(version: string, sections: PatchSection[]) {
  if (version !== "1.0.0") return;
  for (const [index, screen] of ["home", "compendium", "play"].entries()) {
    const section = sections.find((s) => s.id === "initial-" + index || s.id === "built-in-" + index);
    if (!section) continue;
    section.changes.push({
      ...cleanChange({ type: "comparison", id: "original-" + screen }, 0),
      images: ["legacy", "redesign"].map((edition, i) => ({
        src: `/updates/1.0.0/${screen}-${edition}.webp`,
        alt: `${screen} screen, ${edition}`,
        caption: i ? "After · v1.0.0" : "Before",
      })),
    });
  }
}

function cleanChange(value: unknown, i: number): PatchChange {
  const x = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    images: cleanImages(x),
    id: text(x.id, 64) || `change-${i}`,
    type: typeof x.type === "string" && types.has(x.type) ? (x.type as PatchChange["type"]) : "general",
    title: text(x.title, 160),
    elementId: text(x.elementId, 160),
    before: text(x.before, 4000),
    after: text(x.after, 4000),
    explanation: text(x.explanation, 8000),
    classification:
      typeof x.classification === "string" && classifications.has(x.classification)
        ? (x.classification as PatchChange["classification"])
        : "adjustment",
  };
}

export function normalizePatch(raw: unknown): ManagedPatch {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if(x.articleType!==undefined&&x.articleType!=="patch"&&x.articleType!=="release")throw new ValidationError("Invalid article type.");
  const articleType:ArticleType=x.articleType==="release"?"release":"patch";
  const cover=x.cover?cleanImage(x.cover):undefined;
  const version = text(x.version, 40);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new ValidationError("Use a semantic version such as 0.4.1.");
  }
  const title = text(x.title, 160);
  if (!title) throw new ValidationError("An article title is required.");
  if (Array.isArray(x.sections) && x.sections.length > 30) throw new ValidationError("Maximum 30 sections.");
  const sections = Array.isArray(x.sections)
    ? x.sections.slice(0, 30).map((section, i) => {
        const s = section && typeof section === "object" ? (section as Record<string, unknown>) : {};
        if (Array.isArray(s.changes) && s.changes.length > 100)
          throw new ValidationError("Maximum 100 blocks per section.");
        return {
          id: text(s.id, 64) || `section-${i}`,
          title: text(s.title, 120) || "Changes",
          changes: Array.isArray(s.changes) ? s.changes.slice(0, 100).map(cleanChange) : [],
        };
      })
    : [];
  const status = x.status === "published" || x.status === "archived" ? x.status : "draft";
  if (!x.format&&articleType==="patch") importComparisons(version, sections);
  if(status==="published"&&cover&&(!cover.src||!cover.alt))throw new ValidationError("Add cover artwork and its alternative text before publishing.");
  if (status === "published")
    for (const block of sections.flatMap((s) => s.changes)) {
      if (block.images?.some((img) => !img.src || !img.alt))
        throw new ValidationError("Add each image and its alternative text before publishing.");
      if (["paragraph", "list", "notice"].includes(block.type) && !block.explanation)
        throw new ValidationError("Fill in empty text blocks before publishing.");
      if (block.type === "heading" && !block.title) throw new ValidationError("Enter a subheading.");
      if (block.type === "textComparison" && (!block.before || !block.after))
        throw new ValidationError("Complete both comparison fields.");
    }
  if (x.publishedAt && (typeof x.publishedAt !== "string" || !Number.isFinite(Date.parse(x.publishedAt))))
    throw new ValidationError("Invalid publication date.");
  const bundled = articleType==="patch"&&WEBSITE_PATCHES.some((p) => p.version === version);
  if (
    status === "published" &&
    !sections.some((s) =>
      s.changes.some(
        (c) =>
          c.images?.length ||
          c.type === "textComparison" ||
          c.type === "heading" ||
          (["list", "paragraph", "notice"].includes(c.type) && c.explanation) ||
          (c.title && (c.explanation || c.before || c.after || bundled)),
      ),
    )
  ) {
    throw new ValidationError("Add at least one described change before publishing.");
  }
  return {
    format: 1,
    articleType,
    cover,
    version,
    title,
    summary: text(x.summary, 1000),
    status,
    publishedAt: typeof x.publishedAt === "string" ? x.publishedAt : null,
    sections,
    revision: Number.isSafeInteger(x.revision) ? Number(x.revision) : 0,
    updatedAt: 0,
    updatedBy: "",
  };
}

type Row = {
  resource_id: string;
  data_json: string;
  enabled: number;
  updated_at: number;
  updated_by: string;
};
async function rows(db: AccountDatabase): Promise<Row[]> {
  await ensureAdministrationSchema(db);
  const r = await db
    .prepare(
      "SELECT resource_id,data_json,enabled,updated_at,updated_by FROM admin_resources WHERE resource_type = ? ORDER BY updated_at DESC",
    )
    .bind(RESOURCE)
    .all<Row>();
  return r.results ?? [];
}
function parseRow(row: Row): ManagedPatch | null {
  try {
    const stored=JSON.parse(row.data_json);
    if(stored.deleted===true)return null;
    const patch = normalizePatch(stored);
    return { ...patch, hasLive: !!row.enabled, updatedAt: row.updated_at, updatedBy: row.updated_by };
  } catch {
    return null;
  }
}
export async function listManagedPatches(db: AccountDatabase) {
  return managedPatches(await rows(db));
}
function managedPatches(all: Row[]) {
  const saved=all.map(parseRow).filter((x):x is ManagedPatch=>Boolean(x));
  const existing=new Set(all.map(row=>row.resource_id));
  return [...saved, ...WEBSITE_PATCHES.filter((p) => !existing.has(p.version)).map(defaultAsManaged)].sort(
    (a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }) || articleKey(a).localeCompare(articleKey(b)),
  );
}
export function defaultAsManaged(p: WebsitePatch): ManagedPatch {
  return normalizePatch({
    version: p.version,
    title: p.title,
    summary: p.summary,
    status: "published",
    publishedAt: p.publishedAt,
    sections: p.sections.map((s, i) => ({
      id: `initial-${i}`,
      title: s.title,
      changes: s.items.map((item, j) => ({
        id: `initial-${i}-${j}`,
        type: "general",
        title: item,
        elementId: "",
        before: "",
        after: "",
        explanation: "",
        classification: "adjustment",
      })),
    })),
    revision: 0,
    updatedAt: 0,
    updatedBy: "",
  });
}
export async function listPublishedPatches(db: AccountDatabase): Promise<ManagedPatch[]> {
  return publishedPatches(await rows(db));
}
function publishedPatches(all: Row[]): ManagedPatch[] {
  const managed = all.flatMap((row) => {
    if (!row.enabled) return [];
    try {
      const stored = JSON.parse(row.data_json);
      if(stored.deleted===true)return [];
      const live = normalizePatch(stored.status === "draft" ? stored.live : stored);
      return live.status === "published" ? [live] : [];
    } catch {
      // Keep other releases available if a legacy record is unreadable.
      return [];
    }
  });
  const ids = new Set(all.map((r) => r.resource_id));
  return [...managed, ...WEBSITE_PATCHES.filter((p) => !ids.has(p.version)).map(defaultAsManaged)].sort(
    (a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }) || articleKey(a).localeCompare(articleKey(b)),
  );
}

async function homeShowcaseKey(db: AccountDatabase): Promise<string | null> {
  const row = await db.prepare(
    "SELECT json_extract(data_json, '$.articleKey') AS articleKey FROM admin_resources WHERE resource_type=? AND resource_id=? AND enabled=1",
  ).bind(SETTINGS_RESOURCE, SHOWCASE_ID).first<{ articleKey: string }>();
  return row?.articleKey ?? null;
}

export async function listArticleAdministration(db: AccountDatabase) {
  const all = await rows(db);
  const published = publishedPatches(all);
  const selected = await homeShowcaseKey(db);
  return {
    patches: managedPatches(all),
    showcaseOptions: published.map(({ version, title, articleType }) => ({ version, title, articleType })),
    homeShowcaseArticleKey: published.some((patch) => articleKey(patch) === selected) ? selected : null,
  };
}

export async function getHomeUpdateArticles(db: AccountDatabase) {
  const published = await listPublishedPatches(db);
  const selected = await homeShowcaseKey(db);
  const latest = published[0] ?? null;
  return { latest, showcase: published.find((patch) => articleKey(patch) === selected) ?? latest };
}

export async function setHomeShowcase(db: AccountDatabase, key: unknown, administratorId: string) {
  if (key !== null && (typeof key !== "string" || key.length > 48 || !ARTICLE_KEY.test(key)))
    throw new ValidationError("Choose a published article or automatic selection.");
  await ensureAdministrationSchema(db);
  const selected = key === null ? null : (await listPublishedPatches(db)).find((patch) => articleKey(patch) === key);
  if (key !== null && !selected) throw new ValidationError("Choose a published article.");
  const previous = await homeShowcaseKey(db);
  await ensureAuditSchema(db);
  // An article may be archived between validation and this write.
  const bundled = WEBSITE_PATCHES.some((patch) => patch.version === key);
  const [result] = await db.batch([
    db.prepare(`
      INSERT INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at)
      SELECT ?,?,?,?,?,?
      WHERE ? IS NULL OR COALESCE(
        (SELECT enabled FROM admin_resources WHERE resource_type=? AND resource_id=?), ?
      ) = 1
      ON CONFLICT(resource_type,resource_id) DO UPDATE SET
        data_json=excluded.data_json,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    `).bind(
      SETTINGS_RESOURCE, SHOWCASE_ID, JSON.stringify({ articleKey: key }), key === null ? 0 : 1,
      administratorId, Date.now(), key, RESOURCE, key, Number(bundled),
    ),
    auditStatement(db, {
      actorId: administratorId,
      category: "Website Updates",
      action: "Changed Home article showcase",
      resourceId: SHOWCASE_ID,
      resourceName: selected?.title ?? "Automatic (latest article)",
      before: { articleKey: previous },
      after: { articleKey: key },
    }, true),
  ]);
  if (!result.meta.changes) throw new ConflictError("This article is no longer published.");
  return key;
}

function clearArchivedShowcase(db: AccountDatabase, key: string) {
  return db.prepare(
    "DELETE FROM admin_resources WHERE changes()>0 AND resource_type=? AND resource_id=? AND json_extract(data_json, '$.articleKey')=?",
  ).bind(SETTINGS_RESOURCE, SHOWCASE_ID, key);
}

export async function saveManagedPatch(
  db: AccountDatabase,
  input: unknown,
  administratorId: string,
  expectedRevision: number,
) {
  const patch = normalizePatch(input);
  const key=articleKey(patch);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0)
    throw new ValidationError("Revision is invalid.");
  await ensureAdministrationSchema(db);
  const prior = await db
    .prepare("SELECT data_json FROM admin_resources WHERE resource_type=? AND resource_id=?")
    .bind(RESOURCE, key)
    .first<{ data_json: string }>();
  const stored=prior?JSON.parse(prior.data_json):null;
  const deleted=stored?.deleted===true;
  const oldRevision=stored?Number(stored.revision)||0:0;
  // A new draft may reuse a deleted identifier, but stale editors cannot.
  if((deleted?0:oldRevision)!==expectedRevision)throw new ConflictError("This article was changed elsewhere. Reload before saving.");
  const bundled=patch.articleType!=="release"?WEBSITE_PATCHES.find(p=>p.version===patch.version):undefined;
  const priorPatch=deleted?null:stored?normalizePatch(stored):bundled?defaultAsManaged(bundled):null;
  const publicCopy = priorPatch?.status === "published" ? priorPatch : stored?.live;
  const live = patch.status === "draft" ? publicCopy : undefined;
  const now = Date.now();
  const next = {
    ...patch,
    revision: oldRevision + 1,
    updatedAt: now,
    updatedBy: administratorId,
    hasLive: patch.status === "published" || !!live,
    publishedAt:
      patch.status === "published" ? patch.publishedAt || new Date(now).toISOString() : patch.publishedAt,
  };
  const data = JSON.stringify({ ...next, live });
  if (new TextEncoder().encode(data).length > 600000) throw new ValidationError("Article is too large.");
  const snapshot = (item: ManagedPatch) => ({
    articleType:item.articleType,
    cover:item.cover,
    title: item.title,
    summary: item.summary,
    status: item.status,
    publishedAt: item.publishedAt,
    sections: item.sections,
    revision: item.revision,
  });
  await ensureAuditSchema(db);
  const event = {
    actorId: administratorId,
    category: articleTypeLabel(next.articleType),
    action: priorPatch ? "Updated article" : "Created article",
    resourceId: key,
    resourceName: next.title,
    before: priorPatch ? snapshot(priorPatch) : null,
    after: snapshot(next),
  };
  // A conditional update prevents lost work when two administrators save concurrently.
  const history = priorPatch
    ? [
        db
          .prepare(
            "INSERT INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at) SELECT ?,?,?,0,?,? WHERE changes()>0",
          )
          .bind(
            "patch-history:" + key,
            String(oldRevision),
            JSON.stringify(priorPatch),
            stored?.updatedBy || "",
            stored?.updatedAt || 0,
          ),
      ]
    : [];
  if (prior) {
    const [result] = await db.batch([
      db
        .prepare(
          "UPDATE admin_resources SET data_json=?,enabled=?,updated_by=?,updated_at=? WHERE resource_type=? AND resource_id=? AND json_extract(data_json,'$.revision')=?",
        )
        .bind(data, next.hasLive ? 1 : 0, administratorId, now, RESOURCE, key, oldRevision),
      ...history,
      auditStatement(db, event, true),
      ...(next.status === "archived" ? [clearArchivedShowcase(db, key)] : []),
    ]);
    if (!result.meta.changes) throw new ConflictError("A newer revision exists. Reload before saving.");
  } else {
    await db.batch([
      db
        .prepare(
          "INSERT INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at) VALUES (?,?,?,?,?,?)",
        )
        .bind(RESOURCE, key, data, next.hasLive ? 1 : 0, administratorId, now),
      ...history,
      auditStatement(db, event),
      ...(next.status === "archived" ? [clearArchivedShowcase(db, key)] : []),
    ]);
  }
  return next;
}

/** Tombstones prevent bundled articles from silently returning and keep stale
 * editors from recreating deleted content. Article data and revisions are removed. */
export async function deleteManagedArticle(db:AccountDatabase,key:string,expectedRevision:number,administratorId:string){
  if(!ARTICLE_KEY.test(key)||key.length>48||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new ValidationError("Invalid article or revision.");
  await ensureAdministrationSchema(db);
  const row=await db.prepare("SELECT resource_id,data_json,enabled,updated_at,updated_by FROM admin_resources WHERE resource_type=? AND resource_id=?").bind(RESOURCE,key).first<Row>();
  const article=row?parseRow(row):null;
  if(!article||article.revision!==expectedRevision)throw new ConflictError("This article changed or no longer exists. Reload before deleting.");
  if(row!.enabled||article.status==="published")throw new ValidationError("Archive the published article before deleting it.");
  const tombstone=JSON.stringify({deleted:true,revision:expectedRevision+1});
  await ensureAuditSchema(db);
  const [result]=await db.batch([
    db.prepare("UPDATE admin_resources SET data_json=?,enabled=0,updated_by=?,updated_at=? WHERE resource_type=? AND resource_id=? AND enabled=0 AND json_extract(data_json,'$.revision')=? AND json_extract(data_json,'$.status') IN ('draft','archived')").bind(tombstone,administratorId,Date.now(),RESOURCE,key,expectedRevision),
    auditStatement(db,{actorId:administratorId,category:articleTypeLabel(article.articleType),action:"Deleted article",resourceId:key,resourceName:article.title,before:{version:article.version,articleType:article.articleType,status:article.status,revision:article.revision},after:null},true),
    db.prepare("DELETE FROM admin_resources WHERE resource_type=? AND changes()>0").bind("patch-history:"+key),
  ]);
  if(!result.meta.changes)throw new ConflictError("This article changed elsewhere. Reload before deleting.");
}
export async function patchHistory(db: AccountDatabase, version: string, revision?: number) {
  await ensureAdministrationSchema(db);
  const type = "patch-history:" + version;
  if (revision !== undefined) {
    const row = await db
      .prepare("SELECT data_json FROM admin_resources WHERE resource_type=? AND resource_id=?")
      .bind(type, String(revision))
      .first<{ data_json: string }>();
    if (!row) throw new ValidationError("Revision not found.");
    return { patch: normalizePatch(JSON.parse(row.data_json)) };
  }
  const result = await db
    .prepare(
      "SELECT CAST(resource_id AS INTEGER) AS revision, updated_at AS updatedAt, json_extract(data_json,'$.title') AS title, json_extract(data_json,'$.status') AS status FROM admin_resources WHERE resource_type=? ORDER BY revision DESC",
    )
    .bind(type)
    .all();
  return { history: result.results };
}
