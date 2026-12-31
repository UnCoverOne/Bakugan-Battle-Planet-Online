import type { ManagedPatch } from "../../lib/patch-notes-server";
import { patchDate, articleTypeLabel } from "../../lib/patch-notes-presentation";
import { PatchArticleChange, patchArticleImages } from "./PatchArticleChange";
import {groupArticleChanges} from "../../lib/article-change-layout";
import { PatchRichContent } from "./PatchRichContent";
import { ImageViewerGallery, ImageViewerTrigger } from "../media/ImageViewer";
import styles from "../../app/(workspace)/updates/page.module.css";
import framed from "./ArticleFramedImage.module.css";
import { OriginalImage } from "../media/OriginalImage";
import {coverFraming,framingVariables} from "../../lib/article-framing";
import type {CSSProperties} from "react";

export function PatchHeading({ patch, children, framingPreview=false }: { patch: ManagedPatch; children?: React.ReactNode; framingPreview?:boolean }) {
  const date = patchDate(patch.publishedAt);
  const mode=patch.bannerMode??"separate",banner=patch.cover?.src&&mode!=="cover";
  const identity=<div className={styles.articleIdentity}><div className={styles.metadata}><span>{articleTypeLabel(patch.articleType)} · v{patch.version}</span><span>{date??"Development update"}</span></div><h1>{patch.title}</h1></div>;
  return <header className={styles.heading} data-heading-type={patch.articleType??"patch"} data-framing-preview={framingPreview||undefined}>
    {banner?<div className={styles.banner} data-mode={mode}><div data-article-image-frame className={`${styles.bannerImage} ${framed.framingImage}`} style={framingVariables(coverFraming(patch)) as CSSProperties}>{framingPreview?<OriginalImage src={patch.cover!.src} alt={patch.cover!.alt}/>:<ImageViewerTrigger className={styles.imageTrigger} image={{...patch.cover!,id:"article-cover",caption:undefined}}/>}</div>{identity}</div>:identity}
    {!framingPreview&&<>
    {banner&&patch.cover?.caption&&<p className={styles.bannerCaption}>{patch.cover.caption}</p>}
    {children}
    {patch.summaryRich?<PatchRichContent nodes={patch.summaryRich}/>:patch.summary&&<p>{patch.summary}</p>}
    {!date&&<p className={styles.notice}>These are development notes. An official release date has not been announced.</p>}
    </>}
  </header>;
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
            {groupArticleChanges(section.changes).map(group=>group.layout==="grid"?
              <div key={group.entries[0].change.id} className={styles.catalogueChangeGrid} data-catalogue-change-grid data-count={group.entries.length}>
                {group.entries.map(({change,index})=><PatchArticleChange key={change.id} change={change} preview={preview} imageGroupId={sectionIndex+":"+index} catalogueLayout="grid"/>)}
              </div>:
              group.entries.map(({change,index})=><PatchArticleChange key={change.id} change={change} preview={preview} imageGroupId={sectionIndex+":"+index}/>)
            )}
          </div>
        </section>
      ))}
      {!sections.length && (
        <p className={styles.notice}>No detailed changes have been published for this article.</p>
      )}
    </ImageViewerGallery>
  );
}
