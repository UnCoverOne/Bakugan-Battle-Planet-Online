"use client";

import { useState } from "react";
import Link from "next/link";
import { LucideIcon } from "../design-system/LucideIcon";
import { matchesPatch, patchHref } from "../../lib/patch-notes-presentation";
import styles from "../../app/(workspace)/updates/page.module.css";
import toolbar from "./CompendiumToolbar.module.css";

type Preview = { version: string; title: string; summary: string; date: string | null; latest: boolean; searchText: string };

export function PatchArchive({ patches }: { patches: readonly Preview[] }) {
  const [query, setQuery] = useState("");
  const visible = patches.filter(patch => matchesPatch(patch.searchText, query));
  return <section aria-labelledby="patch-history-title">
    <div className={styles.archiveToolbar}>
      <h2 id="patch-history-title">Patch History</h2>
      {patches.length > 1 && <label className={toolbar.search}>
        <span className="sr-only">Search patch notes</span>
        <LucideIcon name="search" />
        <input type="search" placeholder="Search patches…" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><LucideIcon name="x" size={17} /></button>}
      </label>}
    </div>
    {query && <p className="sr-only" role="status">{visible.length} matching patches</p>}
    <div className={styles.patchList}>
      {visible.map(patch => <Link className={styles.patchEntry} data-latest={patch.latest} href={patchHref(patch.version)}
        key={patch.version} aria-label={`v${patch.version} — ${patch.title}${patch.latest ? ", latest patch" : ""}`}>
        <div className={styles.patchText}>
          <div className={styles.previewHeading}>
            <h3 title={`v${patch.version} — ${patch.title}`}>
              <span className={styles.version}>v{patch.version}</span><span className={styles.previewTitle}> — {patch.title}</span>
            </h3>
            {patch.latest && <span className={styles.latest}>Latest</span>}
          </div>
          {patch.summary && <p>{patch.summary}</p>}
          <span className={styles.date}>{patch.date ?? "Development update"}</span>
        </div>
        <LucideIcon name="chevron-right" className={styles.arrow} />
      </Link>)}
    </div>
    {!visible.length && <div className={styles.empty}>
      <h3>{query ? "No matching patches" : "No patch notes yet"}</h3>
      <p>{query ? "Try a different version, title or game element." : "Published patch notes will appear here."}</p>
      {query && <button className={toolbar.action} onClick={() => setQuery("")}>Clear search</button>}
    </div>}
  </section>;
}
