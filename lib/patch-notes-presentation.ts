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

export type ArticleType="patch"|"release";
export const articleTypeLabel=(type?:ArticleType)=>type==="release"?"Release Notes":"Patch Notes";
/** Legacy patch identifiers remain bare semantic versions. */
export const articleKey=(article:{version:string;articleType?:ArticleType})=>article.articleType==="release"?"release-"+article.version:article.version;
export const patchHref = (key: string) => "/updates/" + encodeURIComponent(key);
export const articleHref=(article:{version:string;articleType?:ArticleType})=>patchHref(articleKey(article));

export function patchSearchText(
  patch: ManagedPatch,
  elementName: (change: PatchChange) => string = () => "",
) {
  return [
    patch.version,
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
