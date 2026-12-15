import type { ManagedPatch } from "../../lib/patch-notes-server";
import { patchDate } from "../../lib/patch-notes-presentation";
import { PatchArticleChange, patchArticleImages } from "./PatchArticleChange";
import { ImageViewerGallery } from "../media/ImageViewer";
import styles from "../../app/(workspace)/updates/page.module.css";

export function PatchHeading({ patch, children }: { patch: ManagedPatch; children?: React.ReactNode }) {
  const date = patchDate(patch.publishedAt);
  return (
    <header className={styles.heading}>
      <div className={styles.metadata}>
        <span>Patch v{patch.version}</span>
        <span>{date ?? "Development update"}</span>
      </div>
      <h1>{patch.title}</h1>
      {children}
      {patch.summary && <p>{patch.summary}</p>}
      {!date && (
        <p className={styles.notice}>
          These are development notes. An official release date has not been announced.
        </p>
      )}
    </header>
  );
}
export function PatchBody({ patch, preview = false }: { patch: ManagedPatch; preview?: boolean }) {
  const sections = patch.sections.filter((s) => s.changes.length);
  const images=sections.flatMap((section,sectionIndex)=>section.changes.flatMap((change,changeIndex)=>patchArticleImages(change,sectionIndex+":"+changeIndex)));
  return (
    <ImageViewerGallery images={images}>
      {sections.map((section,sectionIndex) => (
        <section
          key={section.id}
          id={preview ? undefined : "section-" + section.id}
          className={styles.notesSection}
        >
          <h2>{section.title}</h2>
          <div className={styles.sectionChanges}>
            {section.changes.map((change,changeIndex) => (
              <PatchArticleChange key={change.id} change={change} preview={preview} imageGroupId={sectionIndex+":"+changeIndex} />
            ))}
          </div>
        </section>
      ))}
      {!sections.length && (
        <p className={styles.notice}>No detailed changes have been published for this patch.</p>
      )}
    </ImageViewerGallery>
  );
}
