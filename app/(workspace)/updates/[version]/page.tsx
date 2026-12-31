import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicWebsitePatches } from "../../../../lib/patch-notes-public";
import { adjacentPatches, articleHref, articleKey, articleTypeLabel, relatedPatches } from "../../../../lib/patch-notes-presentation";
import { PatchManagementAction } from "../../../../components/routes/PatchManagementAction";
import { PatchArticleContents } from "../../../../components/routes/PatchArticleContents";
import { PatchHeading, PatchBody } from "../../../../components/routes/PatchBody";
import { LucideIcon } from "../../../../components/design-system/LucideIcon";
import styles from "../page.module.css";
import { RelatedArticles } from "../../../../components/routes/RelatedArticles";

type Props = { params: Promise<{ version: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { version } = await params;
  const patch = (await publicWebsitePatches()).find((item) => articleKey(item) === version);
  return { title: patch ? `v${patch.version} — ${patch.title}` : "Article Not Found" };
}

export default async function WebsitePatchDetailPage({ params }: Props) {
  const { version } = await params;
  const patches = await publicWebsitePatches();
  const patch = patches.find((item) => articleKey(item) === version);
  if (!patch) notFound();

  const sections = patch.sections.filter((section) => section.changes.length);
  const { older, newer } = adjacentPatches(patches, version);
  const parent=patch.articleType==="hotfix"?patches.find(item=>(item.articleType??"patch")==="patch"&&item.version===patch.parentVersion):undefined;
  const companion=patch.articleType==="hotfix"?undefined:patches.find(item=>item.version===patch.version&&articleKey(item)!==articleKey(patch));
  return (
    <main className={`${styles.page} ${styles.detailPage}`} data-article-type={patch.articleType??"patch"}>
      <Link className={styles.back} href="/updates">
        <LucideIcon name="arrow-left" size={16} /> All updates
      </Link>
      <PatchHeading patch={patch}>
        <PatchManagementAction version={articleKey(patch)} />
        {parent&&<Link className={styles.elementRef} href={articleHref(parent)}>Parent Patch · v{parent.version} — {parent.title}</Link>}
        {companion&&<Link className={styles.elementRef} href={articleHref(companion)}>View accompanying {articleTypeLabel(companion.articleType)}</Link>}
      </PatchHeading>
      <PatchArticleContents
        key={articleKey(patch)}
        items={sections.map((section) => ({ id: `section-${section.id}`, label: section.title }))}
      >
        <PatchBody patch={patch} />
      </PatchArticleContents>
      <RelatedArticles articles={relatedPatches(patches,patch).map(p=>({key:articleKey(p),href:articleHref(p),title:p.title,version:p.version,type:articleTypeLabel(p.articleType),date:p.publishedAt,cover:p.cover?.src,bannerPosition:p.bannerPosition,bannerPositionX:p.bannerPositionX,bannerZoom:p.bannerZoom,thumbnailFraming:p.thumbnailFraming}))} />
      <nav className={styles.articleNavigation} aria-label="Update navigation">
        <div className={styles.adjacent}>
          {older && (
            <Link href={articleHref(older)} className={styles.older}>
              <span>Older update</span>
              <strong>
                <LucideIcon name="arrow-left" size={16} /> v{older.version} — {older.title}
              </strong>
            </Link>
          )}
          {newer && (
            <Link href={articleHref(newer)} className={styles.newer}>
              <span>Newer update</span>
              <strong>
                v{newer.version} — {newer.title} <LucideIcon name="arrow-up-right" size={16} />
              </strong>
            </Link>
          )}
        </div>
        <Link href="/updates" className={styles.back}>
          Return to all updates
        </Link>
      </nav>
    </main>
  );
}
