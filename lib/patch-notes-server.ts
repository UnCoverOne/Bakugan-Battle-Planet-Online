import {normalizeThumbnailFraming,optionalFramingNumber,type ArticleFraming} from "./article-framing";
import { auditStatement, ensureAuditSchema } from "./admin-audit-server";
import { ensureAdministrationSchema, type AccountDatabase } from "./account-server";
import { ValidationError, ConflictError } from "./server-errors";
import { WEBSITE_PATCHES, type WebsitePatch } from "./content/website-updates";
import {articleKey,articleVersionKey,articleTypeLabel,hotfixParentVersion,compareArticleVersions,type ArticleType} from "./patch-notes-presentation";

import { cleanReference, cleanRichText, richPlainText, hasArticleContent, type RichNode, type CatalogueReference, type ArticleComparison } from "./patch-rich-text";

export type PatchElement = { id: string; name: string; kind: "card" | "bakugan" | "core"; art?: string; effect?: string };
export type PatchImage = { src: string; alt: string; caption: string };
export type PatchChange = {
  images?: PatchImage[];
  rich?: RichNode[];
  references?: CatalogueReference[];
  presentation?: "inline"|"list"|"artwork";
  showArt?: boolean;
  showClassification?: boolean;
  columns?: number;
  uniform?: boolean;
  galleryCaption?: string;
  comparisons?: ArticleComparison[];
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
    | "textComparison" | "richText" | "media" | "compare" | "references" | "catalogueChange";
  title: string;
  elementId: string;
  before: string;
  after: string;
  explanation: string;
  classification: "buff" | "nerf" | "adjustment" | "fix" | "new";
};
export type PatchSection = { id: string; title: string; changes: PatchChange[] };
export type ManagedPatch = ArticleFraming & {
  articleId?: string;
  articleType?: ArticleType;
  parentVersion?: string;
  cover?: PatchImage;
  bannerMode?: "overlay"|"separate"|"cover";
  summaryRich?: RichNode[];
  relatedArticles?: string[];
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
const validArticleId = (id: string) => id.length <= 64 && /^(?:(?:release-)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?|hotfix-\d+\.\d+\.\d+\.[1-9]\d*|article-[0-9a-f-]{36})$/.test(id);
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
  "textComparison", "richText", "media", "compare", "references", "catalogueChange",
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
  if(x.type==="media"){
    if(!Array.isArray(x.images))return [];
    if(x.images.length>24)throw new ValidationError("Maximum 24 images per gallery.");
    return x.images.map(cleanImage);
  }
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

function normalizedRich(raw:unknown) {
  if(!Array.isArray(raw))return undefined;
  try{return cleanRichText(raw);}catch(e){throw new ValidationError(e instanceof Error?e.message:"Invalid rich text.");}
}
function normalizeComparisons(raw:unknown):ArticleComparison[]|undefined {
  if(!Array.isArray(raw))return;
  if(raw.length>20)throw new ValidationError("Maximum 20 comparisons per block.");
  return raw.map(value=>{
    const c=value&&typeof value==="object"?value as Record<string,unknown>:{};
    const mode=c.mode==="image"?"image":c.mode==="value"?"value":"text";
    const beforeRich=mode==="text"?normalizedRich(c.beforeRich):undefined,afterRich=mode==="text"?normalizedRich(c.afterRich):undefined;
    return {title:text(c.title,160),before:text(beforeRich?richPlainText(beforeRich):c.before,4000),after:text(afterRich?richPlainText(afterRich):c.after,4000),beforeRich,afterRich,beforeLabel:text(c.beforeLabel,80)||"Before",afterLabel:text(c.afterLabel,80)||"After",mode,highlight:c.highlight===true,
      ...(mode==="image"?{images:Array.from({length:2},(_,i)=>cleanImage(Array.isArray(c.images)?c.images[i]:null))}:{})};
  });
}
function cleanChange(value: unknown, i: number): PatchChange {
  const x = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    images: cleanImages(x),
    rich: normalizedRich(x.rich),
    references: Array.isArray(x.references)?[...new Map(x.references.slice(0,200).map(cleanReference).filter((r):r is CatalogueReference=>!!r).map(r=>[r.kind+":"+r.id,r])).values()]:undefined,
    presentation: x.presentation==="inline"||x.presentation==="artwork"?x.presentation:x.presentation==="list"?"list":undefined,
    showArt: typeof x.showArt==="boolean"?x.showArt:undefined,
    showClassification: typeof x.showClassification==="boolean"?x.showClassification:undefined,
    columns: typeof x.columns==="number"&&[0,1,2,3,4].includes(x.columns)?x.columns:undefined,
    uniform: typeof x.uniform==="boolean"?x.uniform:undefined,
    galleryCaption: typeof x.galleryCaption==="string"?text(x.galleryCaption,1000):undefined,
    comparisons: normalizeComparisons(x.comparisons),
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
  if(x.articleType!==undefined&&x.articleType!=="patch"&&x.articleType!=="release"&&x.articleType!=="hotfix")throw new ValidationError("Invalid article type.");
  const articleType:ArticleType=x.articleType==="release"?"release":x.articleType==="hotfix"?"hotfix":"patch";
  const articleId=x.articleId===undefined?undefined:text(x.articleId,64);
  if(articleId!==undefined&&!validArticleId(articleId))throw new ValidationError("Invalid article identifier.");
  const cover=x.cover?cleanImage(x.cover):undefined;
  const version = text(x.version, 40);
  if (articleType==="hotfix"?!hotfixParentVersion(version):!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new ValidationError("Use a semantic version such as 0.4.1.");
  }
  const parentVersion=articleType==="hotfix"?text(x.parentVersion,40):undefined;
  if(articleType==="hotfix"&&parentVersion!==hotfixParentVersion(version))throw new ValidationError("Select the matching parent Patch.");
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
  const summaryRich=normalizedRich(x.summaryRich);
  const status = x.status === "published" || x.status === "archived" ? x.status : "draft";
  if (!x.format&&articleType==="patch") importComparisons(articleId??version, sections);
  if(status==="published"&&cover&&(!cover.src||!cover.alt))throw new ValidationError("Add cover artwork and its alternative text before publishing.");
  if(status==="published"&&x.format===2)for(const section of sections)section.changes=section.changes.filter(c=>{
    if(c.type==="richText")return !!richPlainText(c.rich??[]).trim();
    if(c.type==="media")return !!c.images?.length;
    if(c.type==="references")return !!c.references?.length;
    return true;
  });
  if (status === "published")
    for (const block of sections.flatMap((s) => s.changes)) {
      if(block.type==="catalogueChange"&&!block.references?.length)throw new ValidationError("Choose a catalogue element.");
      if(block.type==="catalogueChange"&&!hasArticleContent(block.rich??[])&&!block.comparisons?.length&&!block.title.trim())throw new ValidationError("Describe the catalogue change or add a comparison.");
      if(block.type==="compare"&&!block.comparisons?.length)throw new ValidationError("Add a comparison.");
      for(const c of block.comparisons??[]){
        if(c.mode==="image"?c.images?.some(i=>!i.src||!i.alt):!c.before.trim()||!c.after.trim())throw new ValidationError("Complete both comparison fields and image alternative text.");
      }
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
  const bundled = WEBSITE_PATCHES.some(p => p.version === (articleId ?? (articleType==="patch"?version:undefined)));
  if (
    status === "published" &&
    !sections.some((s) =>
      s.changes.some(
        (c) =>
          c.images?.length ||
          (c.type==="richText"&&hasArticleContent(c.rich??[])) ||
          (c.type==="references"&&!!c.references?.length) ||
          (c.type==="catalogueChange"&&!!c.references?.length&&(hasArticleContent(c.rich??[])||!!c.comparisons?.length||!!c.title.trim())) ||
          (c.type==="compare"&&!!c.comparisons?.length) ||
          c.type === "textComparison" ||
          c.type === "heading" ||
          (["list", "paragraph", "notice"].includes(c.type) && c.explanation) ||
          (!["richText","media","compare","references","catalogueChange"].includes(c.type) && c.title && (c.explanation || c.before || c.after || bundled)),
      ),
    )
  ) {
    throw new ValidationError("Add at least one described change before publishing.");
  }
  return {
    format: x.format===2?2:1,
    bannerMode: x.bannerMode==="overlay"||x.bannerMode==="separate"||x.bannerMode==="cover"?x.bannerMode:undefined,
    bannerPosition: optionalFramingNumber(x.bannerPosition,0,100),
    bannerPositionX: optionalFramingNumber(x.bannerPositionX,0,100),
    bannerZoom: optionalFramingNumber(x.bannerZoom,100,250),
    thumbnailFraming: normalizeThumbnailFraming(x.thumbnailFraming),
    summaryRich,
    articleId,
    articleType,
    parentVersion,
    cover,
    relatedArticles: Array.isArray(x.relatedArticles) ? [...new Set(x.relatedArticles.filter((key): key is string => typeof key === "string" && key.length <= 100 && key !== articleKey({version, articleType, articleId})))].slice(0, 5) : undefined,
    version,
    title,
    summary: summaryRich?text(richPlainText(summaryRich),1000):text(x.summary, 1000),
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
async function rows(db: AccountDatabase, includeDrafts: boolean): Promise<Row[]> {
  await ensureAdministrationSchema(db);
  const r = await db
    .prepare(
      `SELECT resource_id,data_json,enabled,updated_at,updated_by FROM admin_resources WHERE resource_type = ? ${includeDrafts ? "" : "AND enabled = 1"} ORDER BY updated_at DESC`,
    )
    .bind(RESOURCE)
    .all<Row>();
  return r.results ?? [];
}
function parseRow(row: Row): ManagedPatch | null {
  try {
    const stored=JSON.parse(row.data_json);
    if(stored.deleted===true)return null;
    const patch = normalizePatch({...stored,articleId:row.resource_id});
    return { ...patch, hasLive: !!row.enabled, updatedAt: row.updated_at, updatedBy: row.updated_by };
  } catch {
    return null;
  }
}
export async function listManagedPatches(db: AccountDatabase) {
  const all=await rows(db,true);
  const saved=all.map(parseRow).filter((x):x is ManagedPatch=>Boolean(x));
  const existing=new Set(all.map(row=>row.resource_id));
  return [...saved, ...WEBSITE_PATCHES.filter((p) => !existing.has(p.version)).map(defaultAsManaged)].sort(
    (a, b) => compareArticleVersions(b.version,a.version) || articleKey(a).localeCompare(articleKey(b)),
  );
}
export function defaultAsManaged(p: WebsitePatch): ManagedPatch {
  return normalizePatch({
    articleId: p.version,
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
  const all = await rows(db, true);
  const managed = all.flatMap((row) => {
    if (!row.enabled) return [];
    try {
      const stored = JSON.parse(row.data_json);
      if(stored.deleted===true)return [];
      const live = normalizePatch({...((stored.status === "draft" ? stored.live : stored)??{}),articleId:row.resource_id});
      return live.status === "published" ? [live] : [];
    } catch {
      // Keep other releases available if a legacy record is unreadable.
      return [];
    }
  });
  const ids = new Set(all.map((r) => r.resource_id));
  return [...managed, ...WEBSITE_PATCHES.filter((p) => !ids.has(p.version)).map(defaultAsManaged)].sort(
    (a, b) => compareArticleVersions(b.version,a.version) || articleKey(a).localeCompare(articleKey(b)),
  );
}
export async function saveManagedPatch(
  db: AccountDatabase,
  input: unknown,
  administratorId: string,
  expectedRevision: number,
) {
  const proposed = normalizePatch(input);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0)
    throw new ValidationError("Revision is invalid.");
  await ensureAdministrationSchema(db);
  const find = (key:string) => db
    .prepare("SELECT data_json FROM admin_resources WHERE resource_type=? AND resource_id=?")
    .bind(RESOURCE, key).first<{ data_json: string }>();
  // Existing articles always submit their permanent key. A first save normally
  // keeps the familiar version URL; if that URL belongs to an article that has
  // since moved, allocate a new opaque URL rather than stealing the old link.
  let key=articleKey(proposed);
  let prior=await find(key);
  let stored=prior?JSON.parse(prior.data_json):null;
  if (!proposed.articleId && expectedRevision===0 && stored && !stored.deleted
    && articleVersionKey(normalizePatch(stored))!==articleVersionKey(proposed)) {
    key="article-"+crypto.randomUUID();
    prior=null;
    stored=null;
  }
  const deleted=stored?.deleted===true;
  const oldRevision=stored?Number(stored.revision)||0:0;
  if((deleted?0:oldRevision)!==expectedRevision)throw new ConflictError("This article was changed elsewhere. Reload before saving.");
  const bundled=WEBSITE_PATCHES.find(p=>p.version===key);
  if(proposed.articleId&&!prior&&!bundled)throw new ConflictError("This article no longer exists. Reload before saving.");
  const priorPatch=deleted?null:stored?normalizePatch({...stored,articleId:key}):bundled?defaultAsManaged(bundled):null;
  const patch={...proposed,articleId:key};
  const publicCopy=priorPatch?.status==="published"?priorPatch:stored?.live?normalizePatch({...stored.live,articleId:key}):undefined;
  const managed=await listManagedPatches(db);
  const published=await listPublishedPatches(db);
  const others=[...managed,...published].filter(item=>articleKey(item)!==key);
  if(others.some(item=>articleVersionKey(item)===articleVersionKey(patch)))throw new ConflictError("An article of this type already exists for that version.");
  // A new article without an identity cannot overwrite a bundled article.
  if(!proposed.articleId&&expectedRevision===0&&priorPatch)throw new ConflictError("An article of this type already exists for that version. Open it instead.");
  if(patch.articleType==="hotfix"){
    if(!others.some(p=>(p.articleType??"patch")==="patch"&&p.version===patch.parentVersion))throw new ValidationError("Parent Patch does not exist.");
    if(patch.status==="published"&&!published.some(p=>articleKey(p)!==key&&(p.articleType??"patch")==="patch"&&p.version===patch.parentVersion))throw new ValidationError("Parent Patch must be published before its Hotfix.");
  }
  // Do not silently orphan a hotfix when changing the version/type of its
  // parent. Administrators may reassign those hotfixes first.
  for(const previous of [priorPatch,publicCopy]){
    if(previous&&(previous.articleType??"patch")==="patch"&&articleVersionKey(previous)!==articleVersionKey(patch)
      && others.some(p=>p.articleType==="hotfix"&&p.parentVersion===previous.version))
      throw new ValidationError("Reassign this Patch's Hotfix articles before changing its version or type.");
  }
  const live=patch.status==="draft"?publicCopy:undefined;
  const now = Date.now();
  const next = {
    ...patch,
    revision: oldRevision + 1,
    updatedAt: now,
    updatedBy: administratorId,
    hasLive: patch.status === "published" || !!live,
    publishedAt:
      patch.status === "published" ? patch.publishedAt || publicCopy?.publishedAt || new Date(now).toISOString() : patch.publishedAt,
  };
  const data = JSON.stringify({ ...next, live });
  if (new TextEncoder().encode(data).length > 600000) throw new ValidationError("Article is too large.");
  const snapshot = (item: ManagedPatch) => ({
    articleId:item.articleId,
    version:item.version,
    articleType:item.articleType,
    parentVersion:item.parentVersion,
    cover:item.cover,
    relatedArticles:item.relatedArticles,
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
  // Check both the saved draft and its live snapshot atomically with the
  // write; neither semantic slot can be claimed by another article.
  const slotFree = `NOT EXISTS (SELECT 1 FROM admin_resources AS other
    WHERE other.resource_type=? AND other.resource_id<>?
    AND COALESCE(json_extract(other.data_json,'$.deleted'),0)=0
    AND ((json_extract(other.data_json,'$.version')=? AND COALESCE(json_extract(other.data_json,'$.articleType'),'patch')=?)
      OR (other.enabled=1 AND json_extract(other.data_json,'$.status')='draft'
        AND json_extract(other.data_json,'$.live.version')=? AND COALESCE(json_extract(other.data_json,'$.live.articleType'),'patch')=?)))`;
  const slotArgs=[RESOURCE,key,patch.version,patch.articleType??"patch",patch.version,patch.articleType??"patch"];
  if (prior) {
    const [result] = await db.batch([
      db
        .prepare(
          "UPDATE admin_resources SET data_json=?,enabled=?,updated_by=?,updated_at=? WHERE resource_type=? AND resource_id=? AND json_extract(data_json,'$.revision')=? AND "+slotFree,
        )
        .bind(data, next.hasLive ? 1 : 0, administratorId, now, RESOURCE, key, oldRevision, ...slotArgs),
      ...history,
      auditStatement(db, event, true),
    ]);
    if (!result.meta.changes) throw new ConflictError("A newer revision exists or another article claimed this version. Reload before saving.");
  } else {
    const [result] = await db.batch([
      db
        .prepare(
          "INSERT OR IGNORE INTO admin_resources (resource_type,resource_id,data_json,enabled,updated_by,updated_at) SELECT ?,?,?,?,?,? WHERE "+slotFree,
        )
        .bind(RESOURCE, key, data, next.hasLive ? 1 : 0, administratorId, now, ...slotArgs),
      ...history,
      auditStatement(db, event,true),
    ]);
    if(!result.meta.changes)throw new ConflictError("Another article claimed this version. Reload before saving.");
  }
  return next;
}

/** Tombstones prevent bundled articles from silently returning and keep stale
 * editors from recreating deleted content. Article data and revisions are removed. */
export async function deleteManagedArticle(db:AccountDatabase,key:string,expectedRevision:number,administratorId:string){
  if(!validArticleId(key)||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new ValidationError("Invalid article or revision.");
  await ensureAdministrationSchema(db);
  const row=await db.prepare("SELECT resource_id,data_json,enabled,updated_at,updated_by FROM admin_resources WHERE resource_type=? AND resource_id=?").bind(RESOURCE,key).first<Row>();
  const article=row?parseRow(row):null;
  if(!article||article.revision!==expectedRevision)throw new ConflictError("This article changed or no longer exists. Reload before deleting.");
  if(row!.enabled||article.status==="published")throw new ValidationError("Archive the published article before deleting it.");
  if(article.articleType==="patch"&&(await listManagedPatches(db)).some(p=>p.articleType==="hotfix"&&p.parentVersion===article.version))throw new ValidationError("Delete its Hotfix articles first.");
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
    return { patch: normalizePatch({...JSON.parse(row.data_json),articleId:version}) };
  }
  const result = await db
    .prepare(
      "SELECT CAST(resource_id AS INTEGER) AS revision, updated_at AS updatedAt, json_extract(data_json,'$.title') AS title, json_extract(data_json,'$.status') AS status FROM admin_resources WHERE resource_type=? ORDER BY revision DESC",
    )
    .bind(type)
    .all();
  return { history: result.results };
}
