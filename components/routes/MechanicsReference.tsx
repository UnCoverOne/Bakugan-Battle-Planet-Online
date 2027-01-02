"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MECHANICS_INTRO, selectMechanics, type MechanicsTopic } from "../../lib/mechanics-reference";
import { OriginalImage } from "../media/OriginalImage";
import { CompendiumSidebar } from "./CompendiumSidebar";
import { ContentsNavigation } from "./ContentsNavigation";
import { DeviationIllustration, ContestIllustration } from "./MechanicsIllustrations";
import styles from "./MechanicsReference.module.css";

function highlight(value: string, query: string): ReactNode {
  const needle = query.trim().toLowerCase();
  if (!needle) return value;
  const lower = value.toLowerCase();
  const parts: ReactNode[] = [];
  let start = 0;
  let index = lower.indexOf(needle);
  while (index >= 0) {
    parts.push(value.slice(start, index), <mark className={styles.highlight} key={index}>{value.slice(index, index + needle.length)}</mark>);
    start = index + needle.length;
    index = lower.indexOf(needle, start);
  }
  return parts.length ? [...parts, value.slice(start)] : value;
}

function Topic({ topic, query }: { topic: MechanicsTopic; query: string }) {
  const [first, ...rest] = topic.paragraphs;
  return <section className={styles.topic} id={topic.id} aria-labelledby={topic.id + "-heading"}>
    <h3 id={topic.id + "-heading"}><a href={"#" + topic.id}>{highlight(topic.title, query)}</a></h3>
    <p>{highlight(first, query)}</p>
    {topic.table && <table className={styles.weights} aria-label="Roll deviation base weights">
      <thead><tr><th scope="col">Outcome</th><th scope="col">Base Weight</th></tr></thead>
      <tbody>{topic.table.map(row => <tr key={row.outcome}><th scope="row">{highlight(row.outcome, query)}</th><td>{highlight(row.weight + "%", query)}</td></tr>)}</tbody>
    </table>}
    {rest.map(paragraph => <p key={paragraph}>{highlight(paragraph, query)}</p>)}
    {topic.illustrations?.map(illustration => <OriginalImage key={illustration.file} className={styles.diagram}
      src={"/assets/compendium/mechanics/" + illustration.file} alt={illustration.alt}
      width={illustration.width} height={illustration.height} loading="lazy" decoding="async" />)}
    {topic.schematic === "deviation" && <DeviationIllustration />}
    {topic.schematic === "contested" && <ContestIllustration />}
  </section>;
}

export function MechanicsReference({ query = "", sidebarOpen, desktopSidebarVisible, onSidebarClose }: {
  query?: string; sidebarOpen: boolean; desktopSidebarVisible: boolean; onSidebarClose: () => void;
}) {
  const [anchor, setAnchor] = useState("");
  useEffect(() => {
    const readHash = () => setAnchor(window.location.hash.slice(1));
    readHash();
    window.addEventListener("hashchange", readHash);
    window.addEventListener("popstate", readHash);
    return () => {
      window.removeEventListener("hashchange", readHash);
      window.removeEventListener("popstate", readHash);
    };
  }, []);
  const chapters = useMemo(() => selectMechanics(query, anchor), [query, anchor]);
  const contents = useMemo(() => chapters.map(chapter => ({
    id: chapter.id, label: chapter.title, children: chapter.topics.map(topic => ({ id: topic.id, label: topic.title })),
  })), [chapters]);
  useEffect(() => {
    if (!anchor.startsWith("mechanics-")) return;
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [anchor]);

  return <div className={styles.reader} data-compendium-reference-layout>
    <CompendiumSidebar as="nav" label="Contents" open={sidebarOpen}
      desktopVisible={desktopSidebarVisible} onClose={onSidebarClose}>
      <ContentsNavigation items={contents} onNavigate={sidebarOpen ? onSidebarClose : undefined}/>
    </CompendiumSidebar>
    <main className={styles.main}>
      <header className={styles.intro}>
        <h2>Mechanics</h2>
        <p>{MECHANICS_INTRO}</p>
      </header>
      {chapters.map(chapter => <section id={chapter.id} className={styles.chapter} key={chapter.id} aria-labelledby={chapter.id + "-heading"}>
        <h2 id={chapter.id + "-heading"}><a href={"#" + chapter.id}>{highlight(chapter.title, query)}</a></h2>
        {chapter.topics.map(topic => <Topic key={topic.id} topic={topic} query={query}/>)}
      </section>)}
      {!chapters.length && <section role="status" className={styles.empty}>
        <h2>No matching mechanics</h2><p>Try a different search.</p>
      </section>}
    </main>
  </div>;
}
