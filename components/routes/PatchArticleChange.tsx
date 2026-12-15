import { ImageViewerTrigger, type ImageViewerItem } from "../media/ImageViewer";
import Link from "next/link";
import type { PatchChange } from "../../lib/patch-notes-server";
import { patchElement } from "../../lib/patch-notes-catalogue";
import { numericPatchComparison } from "../../lib/patch-notes-presentation";
import { ResponsiveCardImage } from "../cards/ResponsiveCardImage";
import { BakuCoreArt } from "../bakucore/BakuCoreArt";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "../../app/(workspace)/updates/page.module.css";

const labels = { buff: "Buff", nerf: "Nerf", adjustment: "Adjustment", fix: "Fix", new: "New" };

function Inline({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https?:\/\/|\/(?!\/))[^\s)]+\))/g)
        .map((part, i) => {
          if (i % 2 === 0) return part;
          if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
          if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
          const at = part.indexOf("](");
          const href = part.slice(at + 2, -1);
          return href.includes("\\") ? (
            part
          ) : (
            <a key={i} href={href} target="_blank" rel="noopener noreferrer">
              {part.slice(1, at)}
            </a>
          );
        })}
    </>
  );
}
export function patchArticleImages(change:PatchChange,groupId:string):ImageViewerItem[]{
  return (change.images??[]).map((image,index)=>({...image,id:groupId+":"+index,
    caption:image.caption||(change.type==="comparison"?(index?"After":"Before"):"")}));
}
export function PatchArticleChange({ change, preview, imageGroupId=change.id }: { change: PatchChange; preview?: boolean; imageGroupId?:string }) {
  const id = preview ? undefined : "change-" + change.id;
  if (change.images)
    return (
      <div id={id} className={styles.comparisons}>
        {patchArticleImages(change,imageGroupId).map(image=>
          image.src?<ImageViewerTrigger key={image.id} image={image} className={styles.imageTrigger}/>:<span key={image.id}>Choose an image</span>
        )}
      </div>
    );
  if (change.type === "heading") return <h3 id={id}>{change.title}</h3>;
  if (change.type === "list")
    return (
      <ul className={styles.prose} id={id}>
        {change.explanation
          .split("\n")
          .filter(Boolean)
          .map((line, i) => (
            <li key={i}>
              <Inline text={line} />
            </li>
          ))}
      </ul>
    );
  if (change.type === "notice" || change.type === "paragraph")
    return (
      <p id={id} className={styles.prose + " " + (change.type === "notice" ? styles.notice : "")}>
        <Inline text={change.explanation} />
      </p>
    );

  const element = patchElement(change);
  const comparison = Boolean(change.before || change.after);
  const numeric = numericPatchComparison(change.before, change.after);
  const detailed =
    comparison || Boolean(element) || change.classification === "buff" || change.classification === "nerf";
  if (!detailed)
    return (
      <div id={id} className={styles.simpleChange}>
        {change.explanation ? (
          <>
            <h3>{change.title}</h3>
            <p>{change.explanation}</p>
          </>
        ) : (
          <p className={styles.bullet}>{change.title}</p>
        )}
      </div>
    );

  return (
    <div id={id} className={styles.change}>
      <div className={styles.changeHeader}>
        {element && (
          <Link
            href={element.href}
            className={styles.artLink}
            aria-label={`View ${element.name} in the Compendium`}
          >
            {element.kind === "core" ? (
              <BakuCoreArt core={element.core} width={72} height={72} alt="" loading="lazy" />
            ) : (
              <ResponsiveCardImage
                card={element.card}
                presentation="thumbnail"
                alt=""
                className={styles.cardArt}
              />
            )}
          </Link>
        )}
        <div className={styles.changeIdentity}>
          <div className={styles.changeHeading}>
            <h3>{change.title}</h3>
            {change.type !== "textComparison" && (
              <span className={styles.classification} data-classification={change.classification}>
                {labels[change.classification]}
              </span>
            )}
          </div>
          {element && (
            <>
              <span className={styles.elementName}>
                {element.name}
                {element.kind === "card"
                  ? ` · ${element.card.faction} · ${element.card.type === "Character" ? "Bakugan" : element.card.type}`
                  : " · BakuCore"}
              </span>
              <Link className={styles.elementRef} href={element.href}>
                View in Compendium <LucideIcon name="arrow-up-right" size={14} />
              </Link>
            </>
          )}
        </div>
      </div>
      {numeric ? (
        <div className={styles.numericComparison} data-classification={change.classification}>
          {numeric.label && <span className={styles.numericLabel}>{numeric.label}</span>}
          <div>
            <span>Before</span>
            <strong>{numeric.before}</strong>
          </div>
          <LucideIcon name="arrow-right" />
          <div>
            <span>After</span>
            <strong>{numeric.after}</strong>
          </div>
        </div>
      ) : (
        comparison && (
          <div className={styles.comparison}>
            <div>
              <h4>Before</h4>
              <p>{change.before || "—"}</p>
            </div>
            <div>
              <h4>After</h4>
              <p>{change.after || "—"}</p>
            </div>
          </div>
        )
      )}
      {change.explanation && <p className={styles.explanation}>{change.explanation}</p>}
    </div>
  );
}
