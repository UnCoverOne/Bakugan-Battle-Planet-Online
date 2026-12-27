import {richPlainText} from "./patch-rich-text";
import type { ManagedPatch, PatchChange } from "./patch-notes-server";

export function patchDate(value: string | null) {
  const stamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(stamp)
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(stamp)
    : null;
}

export type ArticleType="patch"|"release"|"hotfix";
export const articleTypeLabel=(type?:ArticleType)=>type==="release"?"Release Notes":type==="hotfix"?"Hotfix":"Patch Notes";
type ArticleIdentity = {version:string;articleType?:ArticleType;articleId?:string};
/** Semantic slot: distinct article types may share a version. */
export const articleVersionKey=(article:ArticleIdentity)=>article.articleType==="release"?"release-"+article.version:article.articleType==="hotfix"?"hotfix-"+article.version:article.version;
/** The permanent resource/URL key survives version and type changes.
 * Older records use their original semantic key until the first save. */
export const articleKey=(article:ArticleIdentity)=>article.articleId??articleVersionKey(article);
export const patchHref = (key: string) => "/updates/" + encodeURIComponent(key);
export const articleHref=(article:ArticleIdentity)=>patchHref(articleKey(article));

export function patchSearchText(
  patch: ManagedPatch,
  elementName: (change: PatchChange) => string = () => "",
) {
  return [
    patch.version,
    patch.parentVersion,
    articleTypeLabel(patch.articleType),
    patch.cover?.alt, patch.cover?.caption,
    "v" + patch.version,
    patch.title,
    patch.summary,
    patchDate(patch.publishedAt),
    ...patch.sections.flatMap((section) => [
      section.title,
      ...section.changes.flatMap((change) => [
        change.title,
        change.type,
        change.classification,
        change.before,
        change.after,
        change.explanation,
        richPlainText(change.rich??[]),
        ...(change.references??[]).map(r=>r.id),
        ...(change.comparisons??[]).flatMap(c=>[c.title,c.before,c.after,...(c.images??[]).flatMap(i=>[i.alt,i.caption])]),
        change.galleryCaption,
        ...(change.images ?? []).flatMap((image) => [image.alt, image.caption]),
        elementName(change),
      ]),
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function matchesPatch(searchText: string, query: string) {
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((term) => searchText.includes(term));
}

export function adjacentPatches(patches: readonly ManagedPatch[], version: string) {
  const index = patches.findIndex((patch) => articleKey(patch) === version);
  return index < 0 ? {} : { newer: patches[index - 1], older: patches[index + 1] };
}

// Only interpret explicitly comparable scalar values; preserve arbitrary effect
// text verbatim rather than guessing which numbers or rules have changed.
export function numericPatchComparison(before: string, after: string) {
  const pattern = /^(?:([A-Za-z][A-Za-z -]{0,40}):\s*)?([+-]?\d+(?:\.\d+)?)\s*([A-Za-z%]{0,12})$/;
  const previous = before.trim().match(pattern);
  const next = after.trim().match(pattern);
  if (!previous || !next || previous[1] !== next[1] || previous[3] !== next[3]) return null;
  return {
    label: previous[1] || "",
    before: [previous[2], previous[3]].filter(Boolean).join(" "),
    after: [next[2], next[3]].filter(Boolean).join(" "),
  };
}

export const hotfixParentVersion=(version:string)=>/^\d+\.\d+\.\d+\.[1-9]\d*$/.test(version)?version.slice(0,version.lastIndexOf(".")):null;
export const compareArticleVersions=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true});
export const nextHotfixVersion=(parent:string,articles:readonly {version:string;articleType?:ArticleType}[])=>parent+"."+(1+Math.max(0,...articles.filter(a=>a.articleType==="hotfix"&&hotfixParentVersion(a.version)===parent).map(a=>Number(a.version.slice(parent.length+1)))));

export function relatedPatches(patches: readonly ManagedPatch[], current: ManagedPatch) {
  const available = patches.filter(p => p.status === "published" && articleKey(p) !== articleKey(current)).sort((a,b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0) || compareArticleVersions(b.version,a.version));
  const chosen = (current.relatedArticles ?? []).flatMap(key => available.filter(p => articleKey(p) === key));
  return [...new Map([...chosen,...available].map(p => [articleKey(p),p])).values()].slice(0,5);
}
