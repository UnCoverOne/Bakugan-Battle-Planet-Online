"use client";

import { OrderedList } from "../design-system/OrderedList";
import { SkeletonRows } from "../design-system/Skeleton";

import {SystemState} from "../application/SystemState";

import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import { useEffect, useRef, useState } from "react";
import { LucideIcon } from "../design-system/LucideIcon";
import { PlayerPreview } from "../profile/PlayerPreview";
import { ProfileAvatar } from "../profile/ProfileAvatar";
import { OriginalImage } from "../media/OriginalImage";
import { FACTION_SYMBOLS } from "../../lib/card-filters";
import styles from "./LeaderboardScreen.module.css";

type Entry = { position: number; userId: string; displayName: string; faction: string; rank: string; bp: number; wins: number; losses: number; winRate: number };
type Standings = { entries: Entry[]; total: number; page: number; pageSize: number; viewerPosition: number | null; viewerUserId: string | null; viewerHidden?: boolean };
function isEntry(value: unknown): value is Entry {
  const entry = jsonObject(value);
  return ["position", "bp", "wins", "losses", "winRate"].every(key => typeof entry[key] === "number" && Number.isFinite(entry[key]))
    && ["userId", "displayName", "faction", "rank"].every(key => typeof entry[key] === "string");
}
function isStandings(value: unknown): value is Standings {
  const data = jsonObject(value);
  return Array.isArray(data.entries) && data.entries.every(isEntry)
    && ["total", "page", "pageSize"].every(key => typeof data[key] === "number" && Number.isFinite(data[key]))
    && (data.viewerPosition === null || typeof data.viewerPosition === "number")
    && (data.viewerUserId === null || typeof data.viewerUserId === "string")
    && (data.viewerHidden === undefined || typeof data.viewerHidden === "boolean");
}
const PAGE_SIZE = 25;

export function LeaderboardScreen() {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Standings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedRequest, setLoadedRequest] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [locating, setLocating] = useState(false);
  const viewerRow = useRef<HTMLTableRowElement>(null);
  const rules = useRef<HTMLDialogElement>(null);
  const infoButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (query.trim() !== search) { setPage(1); setSearch(query.trim()); }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  const requestKey = JSON.stringify([page, search, retry]);
  const pending = loading || loadedRequest !== requestKey;
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch("/api/ranked?" + new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), search }), { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !isStandings(result)) throw new Error(jsonErrorMessage(jsonObject(result).error, "Leaderboard unavailable."));
        if (!controller.signal.aborted) { setData(result); setLoadedRequest(requestKey); setLoading(false); }
      })
      .catch(() => {
        if (!controller.signal.aborted) { setError("Leaderboard unavailable."); setLoadedRequest(requestKey); setLoading(false); setLocating(false); }
      });
    return () => controller.abort();
  }, [page, search, retry, requestKey]);

  useEffect(() => {
    if (!locating || pending || error || search || query.trim()) return;
    if (viewerRow.current) {
      viewerRow.current.focus({ preventScroll: true });
      viewerRow.current.scrollIntoView({ block: "center" });
      setLocating(false);
    } else if (data?.viewerPosition) {
      const target = Math.ceil(data.viewerPosition / PAGE_SIZE);
      if (target !== page) setPage(target);
      else setLocating(false);
    } else setLocating(false);
  }, [locating, pending, error, search, query, data, page]);

  const currentPage = data?.page ?? page;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const findMe = () => {
    if (!data?.viewerPosition) return;
    setQuery(""); setSearch(""); setPage(Math.ceil(data.viewerPosition / PAGE_SIZE)); setLocating(true);
  };
  const changePage = (next: number) => { setLocating(false); setPage(next); };
  const pageNumbers = Array.from(new Set([1, currentPage - 1, currentPage, currentPage + 1, pages])).filter(n => n >= 1 && n <= pages).sort((a,b) => a-b);

  return <div className={styles.route}>
    <header className={styles.header}>
      <h1>Leaderboard</h1>
      <button data-bb-control="button" ref={infoButton} type="button" className={styles.iconButton} aria-label="Ranking rules" title="Ranking rules" onClick={() => rules.current?.showModal()}><LucideIcon name="info" size={22}/></button>
    </header>
    <dialog data-bb-control="dialog" ref={rules} className={styles.rules} aria-labelledby="leaderboard-rules-title" onClose={() => infoButton.current?.focus()}>
      <header><h2 id="leaderboard-rules-title">Ranking Rules</h2><button data-bb-control="button" type="button" className={styles.iconButton} aria-label="Close ranking rules" onClick={() => rules.current?.close()}><LucideIcon name="x"/></button></header>
      <p>Brawler Points (BP) are transferred zero-sum after each completed Best-of-Three Ranked series. Public standings exclude hidden accounts and are ordered by BP, wins, then earliest achievement of the rating.</p>
    </dialog>
    <div className={styles.toolbar}>
      <div data-bb-control="search" className={styles.search}>
        <LucideIcon name="search" size={18}/>
        <input data-bb-control="field" aria-label="Search Brawlers" placeholder="Search Brawlers" value={query} maxLength={40} onChange={event => { setLocating(false); setQuery(event.target.value); }}/>
        {query && <button data-bb-control="button" type="button" className={styles.iconButton} aria-label="Clear search" onClick={() => { setQuery(""); setSearch(""); setPage(1); }}><LucideIcon name="x" size={16}/></button>}
      </div>
      {!pending && !error && data?.viewerPosition != null ? <button data-bb-control="button" type="button" className={styles.locate} aria-label="Find my position" title="Find my position" onClick={findMe} disabled={pending}><span>#{data.viewerPosition.toLocaleString("en-GB")}</span><LucideIcon name="locate-fixed" size={18}/></button> : !pending && !error && data?.viewerUserId ? <span className={styles.unranked} title={data.viewerHidden ? "Your account is hidden from the public leaderboard." : undefined}>{data.viewerHidden ? "Hidden" : "Unranked"}</span> : null}
    </div>
    <section className={styles.standings} aria-label="Ranked standings" aria-busy={pending}>
      <table className={styles.table}>
        <thead><tr><th scope="col">#</th><th scope="col">Brawler</th><th scope="col" className={styles.rankColumn}>Rank</th><th scope="col" className={styles.number}>BP</th><th scope="col" className={styles.record}>W–L</th><th scope="col" className={styles.rate}>Win %</th></tr></thead>
        <OrderedList as="tbody">
          {!pending && !error && data?.entries.map(entry => {
            const own = entry.userId === data.viewerUserId;
            return <tr key={entry.userId} ref={own ? viewerRow : undefined} tabIndex={own ? -1 : undefined} data-viewer={own || undefined}>
              <td className={styles.position} data-position={entry.position}>{entry.position.toLocaleString("en-GB")}</td>
              <td className={styles.brawler}>
                <PlayerPreview userId={entry.userId} displayName={entry.displayName} rankedStats>
                  <span className={styles.identity}>
                    <ProfileAvatar profile={{ name: entry.displayName, avatar: "" }} className={styles.avatar}/>
                    {FACTION_SYMBOLS[entry.faction] && <OriginalImage src={FACTION_SYMBOLS[entry.faction]} alt={entry.faction} width="18" height="18" className={styles.faction}/>}
                    <span className={styles.nameBlock}><strong>{entry.displayName}</strong><small className={styles.mobileRank} data-rank={entry.rank}>{entry.rank}</small></span>
                  </span>
                </PlayerPreview>
              </td>
              <td className={styles.rankColumn} data-rank={entry.rank}>{entry.rank}</td>
              <td className={styles.number}><strong>{entry.bp.toLocaleString("en-GB")}</strong><small className={styles.mobileRate} aria-label={"Ranked win rate "+entry.winRate+" percent"}>{entry.winRate}%</small></td>
              <td className={styles.record}>{entry.wins}–{entry.losses}</td>
              <td className={styles.rate}>{entry.winRate}%</td>
            </tr>;
          })}
        </OrderedList>
      </table>
      {pending ? <div role="status" aria-label="Loading standings…"><SkeletonRows height={57} count={8}/></div> : error ? <SystemState variant="section" tone="error" title="Standings unavailable" description={error} actions={<button className="bb-button bb-button--primary" type="button" onClick={()=>setRetry(value=>value+1)}>Retry</button>}/> : !data?.entries.length ? <SystemState variant="section" tone="empty" icon="trophy" title={search?"No matching Brawlers":"No ranked Brawlers yet"}/> : null}
      {!pending && !error && !!data?.total && <footer className={styles.footer}>
        <span>{((currentPage - 1) * PAGE_SIZE + 1).toLocaleString("en-GB")}–{Math.min(currentPage * PAGE_SIZE, data.total).toLocaleString("en-GB")} of {data.total.toLocaleString("en-GB")}</span>
        <nav aria-label="Leaderboard pages">
          <button data-bb-control="button" type="button" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => changePage(currentPage - 1)}><LucideIcon name="chevron-left" size={18}/></button>
          {pageNumbers.map((n,i) => <span className={styles.pageItem} key={n}>{i > 0 && n - pageNumbers[i-1] > 1 && <span aria-hidden="true">…</span>}<button data-bb-control="button" type="button" aria-label={"Page " + n} aria-current={n === currentPage ? "page" : undefined} onClick={() => changePage(n)}>{n}</button></span>)}
          <span className={styles.mobilePage}>{currentPage} / {pages}</span>
          <button data-bb-control="button" type="button" aria-label="Next page" disabled={currentPage >= pages} onClick={() => changePage(currentPage + 1)}><LucideIcon name="chevron-right" size={18}/></button>
        </nav>
      </footer>}
    </section>
  </div>;
}
