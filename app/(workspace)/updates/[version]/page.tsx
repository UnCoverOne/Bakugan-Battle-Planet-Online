import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicWebsitePatches } from "../../../../lib/patch-notes-public";
import { adjacentPatches, patchDate, patchHref } from "../../../../lib/patch-notes-presentation";
import {PatchManagementAction} from "../../../../components/routes/PatchManagementAction";
import { PatchArticleContents } from "../../../../components/routes/PatchArticleContents";
import { PatchArticleChange } from "../../../../components/routes/PatchArticleChange";
import { LucideIcon } from "../../../../components/design-system/LucideIcon";
import styles from "../page.module.css";

const redesignScreens: Record<string, string> = {
  "Home and navigation": "home",
  "Decks and Compendium": "compendium",
  "Play and matchmaking": "play",
};

function RedesignComparison({ title }: { title: string }) {
  const screen = redesignScreens[title];
  if (!screen) return null;
  return <div className={styles.comparisons}>
    {(["legacy", "redesign"] as const).map(edition => {
      const src = `/updates/1.0.0/${screen}-${edition}.webp`;
      return <a key={edition} href={src} target="_blank" rel="noopener noreferrer">
        <span>{edition === "legacy" ? "Before" : "After · v1.0.0"}</span>
        <img src={src} width={1440} height={900} loading="lazy" alt={`${screen} screen, ${edition} (opens full size in a new tab)`}/>
      </a>;
    })}
  </div>;
}

type Props = { params: Promise<{ version: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { version } = await params;
  const patch = (await publicWebsitePatches()).find(item => item.version === version);
  return { title: patch ? `v${patch.version} — ${patch.title}` : "Patch Not Found" };
}

export default async function WebsitePatchDetailPage({ params }: Props) {
  const { version } = await params;
  const patches = await publicWebsitePatches();
  const patch = patches.find(item => item.version === version);
  if (!patch) notFound();
  const date = patchDate(patch.publishedAt);
  const sections = patch.sections.filter(section => section.changes.length);
  const { older, newer } = adjacentPatches(patches, version);
  return <main className={`${styles.page} ${styles.detailPage}`}>
    <Link className={styles.back} href="/updates"><LucideIcon name="arrow-left" size={16} /> All patch notes</Link>
    <header className={styles.heading}>
      <div className={styles.metadata}><span>Patch v{patch.version}</span><span>{date ?? "Development update"}</span></div>
      <h1>{patch.title}</h1><PatchManagementAction version={patch.version}/>
      {patch.summary && <p>{patch.summary}</p>}
      {!date && <p className={styles.notice}>These are development notes; an official release date has not been announced.</p>}
    </header>
    <PatchArticleContents key={patch.version} items={sections.map(section => ({ id: `section-${section.id}`, label: section.title }))}>
      {sections.map(section => <section key={section.id} id={`section-${section.id}`} className={styles.notesSection}>
        <h2>{section.title}</h2>
        <div className={styles.sectionChanges}>{section.changes.map(change => <PatchArticleChange key={change.id} change={change} />)}</div>
        {version === "1.0.0" && <RedesignComparison title={section.title} />}
      </section>)}
      {!sections.length && <p className={styles.notice}>No detailed changes have been published for this patch.</p>}
    </PatchArticleContents>
    <nav className={styles.articleNavigation} aria-label="Patch navigation">
      <div className={styles.adjacent}>
        {older && <Link href={patchHref(older.version)} className={styles.older}><span>Older patch</span><strong><LucideIcon name="arrow-left" size={16} /> v{older.version} — {older.title}</strong></Link>}
        {newer && <Link href={patchHref(newer.version)} className={styles.newer}><span>Newer patch</span><strong>v{newer.version} — {newer.title} <LucideIcon name="arrow-up-right" size={16} /></strong></Link>}
      </div>
      <Link href="/updates" className={styles.back}>Return to all patch notes</Link>
    </nav>
  </main>;
}
