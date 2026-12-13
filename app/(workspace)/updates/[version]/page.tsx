import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicWebsitePatches } from "../../../../lib/patch-notes-public";
import { adjacentPatches, patchHref } from "../../../../lib/patch-notes-presentation";
import { PatchManagementAction } from "../../../../components/routes/PatchManagementAction";
import { PatchArticleContents } from "../../../../components/routes/PatchArticleContents";
import { PatchHeading, PatchBody } from "../../../../components/routes/PatchBody";
import { LucideIcon } from "../../../../components/design-system/LucideIcon";
import styles from "../page.module.css";

type Props = { params: Promise<{ version: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { version } = await params;
  const patch = (await publicWebsitePatches()).find((item) => item.version === version);
  return { title: patch ? `v${patch.version} — ${patch.title}` : "Patch Not Found" };
}

export default async function WebsitePatchDetailPage({ params }: Props) {
  const { version } = await params;
  const patches = await publicWebsitePatches();
  const patch = patches.find((item) => item.version === version);
  if (!patch) notFound();

  const sections = patch.sections.filter((section) => section.changes.length);
  const { older, newer } = adjacentPatches(patches, version);
  return (
    <main className={`${styles.page} ${styles.detailPage}`}>
      <Link className={styles.back} href="/updates">
        <LucideIcon name="arrow-left" size={16} /> All patch notes
      </Link>
      <PatchHeading patch={patch}>
        <PatchManagementAction version={patch.version} />
      </PatchHeading>
      <PatchArticleContents
        key={patch.version}
        items={sections.map((section) => ({ id: `section-${section.id}`, label: section.title }))}
      >
        <PatchBody patch={patch} />
      </PatchArticleContents>
      <nav className={styles.articleNavigation} aria-label="Patch navigation">
        <div className={styles.adjacent}>
          {older && (
            <Link href={patchHref(older.version)} className={styles.older}>
              <span>Older patch</span>
              <strong>
                <LucideIcon name="arrow-left" size={16} /> v{older.version} — {older.title}
              </strong>
            </Link>
          )}
          {newer && (
            <Link href={patchHref(newer.version)} className={styles.newer}>
              <span>Newer patch</span>
              <strong>
                v{newer.version} — {newer.title} <LucideIcon name="arrow-up-right" size={16} />
              </strong>
            </Link>
          )}
        </div>
        <Link href="/updates" className={styles.back}>
          Return to all patch notes
        </Link>
      </nav>
    </main>
  );
}
