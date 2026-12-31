import { PatchRichContent } from "./PatchRichContent";
import { PatchCatalogueReference,PatchCatalogueChangeShell } from "./PatchCatalogueReference";
import {articleValueComparison,partitionArticleComparisons} from "../../lib/article-change-layout";
import { comparisonDiff, hasArticleContent, legacyInline, type ArticleComparison } from "../../lib/patch-rich-text";
import { GameEffectText, GameSymbol } from "../cards/GameEffectText";
import { ImageViewerTrigger, type ImageViewerItem } from "../media/ImageViewer";
import Link from "next/link";
import type { PatchChange } from "../../lib/patch-notes-server";
import { patchElement } from "../../lib/patch-notes-catalogue";
import { numericPatchComparison } from "../../lib/patch-notes-presentation";
import { ResponsiveCardImage } from "../cards/ResponsiveCardImage";
import { BakuCoreArt } from "../bakucore/BakuCoreArt";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "../../app/(workspace)/updates/page.module.css";

const labels = { buff: "Buff", nerf: "Nerf", adjustment: "Adjustment", fix: "Correction", new: "New" };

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
  return [...(change.images??[]).map((image,index)=>({...image,id:groupId+":"+index,
    caption:image.caption||(change.type==="comparison"?(index?"After":"Before"):"")})),...(change.comparisons??[]).flatMap((c,j)=>(c.images??[]).map((image,i)=>({...image,id:groupId+":comparison:"+j+":"+i,caption:image.caption||(i?c.afterLabel:c.beforeLabel)})))];
}
function ModernComparison({comparison:c,groupId,preview,catalogue=false}:{comparison:ArticleComparison;groupId:string;preview?:boolean;catalogue?:boolean}){
  const value=articleValueComparison(c);
  if(value)return <div className={styles.valueTransition} data-value-transition>
    {value.title&&<h4 className={styles.valueTitle}>{value.token&&<GameSymbol token={value.token}/>}<span>{value.title}</span></h4>}
    <div className={styles.valueNumbers}>
      <div className={styles.valuePrevious}><span className={c.beforeLabel==="Before"?styles.valueHiddenLabel:styles.valueSideLabel}>{c.beforeLabel||"Before"}</span><strong><GameEffectText text={value.before}/></strong></div>
      <LucideIcon name="arrow-right" size={18}/>
      <div className={styles.valueCurrent}><span className={c.afterLabel==="After"?styles.valueHiddenLabel:styles.valueSideLabel}>{c.afterLabel||"After"}</span><strong><GameEffectText text={value.after}/></strong></div>
    </div>
  </div>;
  // Catalogue effects are editorial before/after text, never an automatic
  // revision markup view. Preserve explicit formatting in authored rich text.
  const diff=!catalogue&&c.highlight&&c.mode==="text"&&!c.beforeRich&&!c.afterRich?comparisonDiff(c.before,c.after):null;
  return <div className={styles.modernComparison}>{c.title&&<h3>{c.title}</h3>}
    <div className={`${styles.comparison} ${catalogue?styles.catalogueEffectComparison:styles.editorialComparison}`} data-mode={c.mode} data-catalogue-comparison={catalogue||undefined}>
      {(["before","after"] as const).map((side,i)=><div key={side} data-side={side}><h4>{i?c.afterLabel:c.beforeLabel}</h4>
        {c.mode==="image"?(c.images?.[i]?.src?<ImageViewerTrigger className={styles.imageTrigger} image={{...c.images[i],id:groupId+":"+i}}/>:<span>Choose an image</span>):
          <div className={styles.comparisonText}>{c[side+"Rich" as "beforeRich"|"afterRich"]?<PatchRichContent nodes={c[side+"Rich" as "beforeRich"|"afterRich"]??[]} preview={preview} gameSymbols={catalogue}/>:diff?diff[side].map((part,k)=>part.changed?<mark key={k} data-side={side}><GameEffectText text={part.text}/></mark>:<GameEffectText key={k} text={part.text}/>):<GameEffectText text={c[side]||"—"}/>}</div>}
      </div>)}
    </div>
  </div>;
}
function CatalogueChange({change,id,imageGroupId,preview}:{change:PatchChange;id?:string;imageGroupId:string;preview?:boolean}){
  const {values,details}=partitionArticleComparisons(change.comparisons??[]);
  const renderComparison=({comparison,index}:{comparison:ArticleComparison;index:number})=><ModernComparison key={index} comparison={comparison} groupId={imageGroupId+":comparison:"+index} preview={preview} catalogue/>;
  const rich=hasArticleContent(change.rich??[]);
  const body=!!change.title.trim()||rich||details.length>0;
  return <PatchCatalogueChangeShell id={id} references={change.references??[]} art={change.showArt!==false} preview={preview}
    classification={change.showClassification?{kind:change.classification,label:labels[change.classification]}:undefined}
    values={values.length>0?<div className={styles.catalogueValues} data-count={values.length}>{values.map(renderComparison)}</div>:undefined}>
    {body?<>{change.title.trim()&&<h3 className={styles.catalogueChangeTitle}>{change.title}</h3>}
      {rich&&<PatchRichContent nodes={change.rich??[]} preview={preview} gameSymbols/>}
      {details.map(renderComparison)}</>:undefined}
  </PatchCatalogueChangeShell>;
}
export function PatchArticleChange({ change, preview, imageGroupId=change.id }: { change: PatchChange; preview?: boolean; imageGroupId?:string }) {
  const id = preview ? undefined : "change-" + change.id;
  if(change.type==="richText")return <div id={id}><PatchRichContent nodes={change.rich??[]} preview={preview}/></div>;
  if(change.type==="references")return <div id={id} className={styles.referenceGroup} data-presentation={change.presentation??"list"}>{(change.references??[]).map(r=><PatchCatalogueReference key={r.kind+r.id} reference={r} references={change.references} art={change.presentation==="artwork"} preview={preview}/>)}</div>;
  if(change.type==="media")return <figure id={id} className={styles.mediaFigure}>
    <div className={styles.responsiveGallery} data-columns={change.columns??0} data-uniform={!!change.uniform}>{patchArticleImages(change,imageGroupId).map(image=>image.src?<ImageViewerTrigger key={image.id} image={image} className={styles.imageTrigger}/>:<span key={image.id}>Choose an image</span>)}</div>
    {change.galleryCaption&&<figcaption>{change.galleryCaption}</figcaption>}</figure>;
  if(change.type==="catalogueChange")return <CatalogueChange change={change} id={id} preview={preview} imageGroupId={imageGroupId}/>;
  if(change.type==="compare")return <div id={id} className={styles.modernChange}>
    {hasArticleContent(change.rich??[])&&<PatchRichContent nodes={change.rich??[]} preview={preview}/>}
    {(change.comparisons??[]).map((c,i)=><ModernComparison key={i} comparison={c} groupId={imageGroupId+":comparison:"+i} preview={preview}/>)}
  </div>;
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

  // Historical catalogue blocks use the same presentation without rewriting
  // the stored article or changing its inspector target.
  if((change.type==="card"||change.type==="bakugan"||change.type==="core")&&change.elementId){
    const legacyElement=patchElement(change);
    if(legacyElement){
      const comparisons:ArticleComparison[]=change.before||change.after?[{title:"",mode:"text",before:change.before,after:change.after,beforeLabel:"Before",afterLabel:"After",highlight:false}]:[];
      return <CatalogueChange change={{...change,type:"catalogueChange",title:change.title===legacyElement.name?"":change.title,references:[{kind:change.type,id:change.elementId}],showArt:true,showClassification:true,rich:change.explanation?[{tag:"p",children:legacyInline(change.explanation)}]:[],comparisons}} id={id} preview={preview} imageGroupId={imageGroupId}/>;
    }
  }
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
              <PatchCatalogueReference reference={{kind:change.type==="core"?"core":change.type==="bakugan"?"bakugan":"card",id:change.elementId}} preview={preview}/>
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
