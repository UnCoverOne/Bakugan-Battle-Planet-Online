"use client";

import { useState } from "react";
import Link from "next/link";
import { LucideIcon } from "../design-system/LucideIcon";
import { matchesPatch, articleHref, articleKey, articleTypeLabel, type ArticleType } from "../../lib/patch-notes-presentation";
import styles from "../../app/(workspace)/updates/page.module.css";
import toolbar from "./CompendiumToolbar.module.css";

type Preview = { articleId?:string; articleType?:ArticleType; version: string; title: string; summary: string; date: string | null; latest: boolean; searchText: string };

export function PatchArchive({ patches }: { patches: readonly Preview[] }) {
  const [query, setQuery] = useState("");
  const [filter,setFilter]=useState<"all"|ArticleType>("all");
  const visible = patches.filter(patch => (filter==="all"||(patch.articleType??"patch")===filter)&&matchesPatch(patch.searchText, query));
  return <section aria-labelledby="patch-history-title">
    <div className={styles.archiveToolbar}>
      <h2 id="patch-history-title">Update History</h2>
      {patches.length > 1 && <label className={toolbar.search}>
        <span className="sr-only">Search updates</span>
        <LucideIcon name="search" />
        <input data-bb-control="field" type="search" placeholder="Search updates…" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button data-bb-control="button" type="button" aria-label="Clear search" onClick={() => setQuery("")}><LucideIcon name="x" size={17} /></button>}
      </label>}
    </div>
    <div className={styles.articleFilters} role="group" aria-label="Article type">{(["all","release","patch","hotfix"] as const).map(type=><button data-bb-control="button" type="button" key={type} aria-pressed={filter===type} onClick={()=>setFilter(type)}>{type==="all"?"All Updates":articleTypeLabel(type)}</button>)}</div>
    {query && <p className="sr-only" role="status">{visible.length} matching articles</p>}
    <div className={styles.patchList}>
      {visible.map(patch => <Link className={styles.patchEntry} data-type={patch.articleType??"patch"} data-latest={patch.latest} href={articleHref(patch)}
        key={articleKey(patch)} aria-label={`${articleTypeLabel(patch.articleType)} · v${patch.version} — ${patch.title}${patch.latest ? ", latest update" : ""}`}>
        <div className={styles.patchText}>
          <div className={styles.previewHeading}>
            <h3 title={`v${patch.version} — ${patch.title}`}>
              <span className={styles.version}>v{patch.version}</span><span className={styles.previewTitle}> — {patch.title}</span>
            </h3>
            {patch.latest && <span className={styles.latest}>Latest</span>}
          </div>
          {patch.summary && <p>{patch.summary}</p>}
          <span className={styles.date}>{articleTypeLabel(patch.articleType)} · {patch.date ?? "Development update"}</span>
        </div>
        <LucideIcon name="chevron-right" className={styles.arrow} />
      </Link>)}
    </div>
    {!visible.length && <div className={styles.empty}>
      <h3>{query ? "No matching articles" : "No articles in this view"}</h3>
      <p>{query ? "Try a different version, title or game element." : "Published articles of this type will appear here."}</p>
      {query && <button data-bb-control="button" className={toolbar.action} onClick={() => setQuery("")}>Clear search</button>}
    </div>}
  </section>;
}
