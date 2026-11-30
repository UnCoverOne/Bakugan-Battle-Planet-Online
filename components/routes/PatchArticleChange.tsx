import Link from "next/link";
import type { PatchChange } from "../../lib/patch-notes-server";
import { patchElement } from "../../lib/patch-notes-catalogue";
import { numericPatchComparison } from "../../lib/patch-notes-presentation";
import { ResponsiveCardImage } from "../cards/ResponsiveCardImage";
import { BakuCoreArt } from "../bakucore/BakuCoreArt";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "../../app/(workspace)/updates/page.module.css";

const labels = { buff: "Buff", nerf: "Nerf", adjustment: "Adjustment", fix: "Fix", new: "New" };

export function PatchArticleChange({ change }: { change: PatchChange }) {
  const element = patchElement(change);
  const comparison = Boolean(change.before || change.after);
  const numeric = numericPatchComparison(change.before, change.after);
  const detailed = comparison || Boolean(element) || change.classification === "buff" || change.classification === "nerf";
  if (!detailed) return <div id={`change-${change.id}`} className={styles.simpleChange}>
    {change.explanation ? <><h3>{change.title}</h3><p>{change.explanation}</p></> : <p className={styles.bullet}>{change.title}</p>}
  </div>;

  return <div id={`change-${change.id}`} className={styles.change}>
    <div className={styles.changeHeader}>
      {element && <Link href={element.href} className={styles.artLink} aria-label={`View ${element.name} in the Compendium`}>
        {element.kind === "core" ? <BakuCoreArt core={element.core} width={72} height={72} alt="" loading="lazy" />
          : <ResponsiveCardImage card={element.card} presentation="thumbnail" alt="" className={styles.cardArt} />}
      </Link>}
      <div className={styles.changeIdentity}>
        <div className={styles.changeHeading}>
          <h3>{change.title}</h3>
          <span className={styles.classification} data-classification={change.classification}>{labels[change.classification]}</span>
        </div>
        {element && <>
          <span className={styles.elementName}>{element.name}{element.kind === "card" ? ` · ${element.card.faction} · ${element.card.type === "Character" ? "Bakugan" : element.card.type}` : " · BakuCore"}</span>
          <Link className={styles.elementRef} href={element.href}>View in Compendium <LucideIcon name="arrow-up-right" size={14} /></Link>
        </>}
      </div>
    </div>
    {numeric ? <div className={styles.numericComparison} data-classification={change.classification}>
      {numeric.label && <span className={styles.numericLabel}>{numeric.label}</span>}
      <div><span>Before</span><strong>{numeric.before}</strong></div>
      <LucideIcon name="arrow-right" />
      <div><span>After</span><strong>{numeric.after}</strong></div>
    </div> : comparison && <div className={styles.comparison}>
      <div><h4>Before</h4><p>{change.before || "—"}</p></div>
      <div><h4>After</h4><p>{change.after || "—"}</p></div>
    </div>}
    {change.explanation && <p className={styles.explanation}>{change.explanation}</p>}
  </div>;
}
