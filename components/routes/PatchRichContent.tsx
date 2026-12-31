import {createElement,Fragment} from "react";
import type {RichNode} from "../../lib/patch-rich-text";
import {safeArticleHref,cleanRichAttributes,richAttributeStyle} from "../../lib/patch-rich-text";
import {GameEffectText} from "../cards/GameEffectText";
import {PatchCatalogueReference} from "./PatchCatalogueReference";
import styles from "../../app/(workspace)/updates/page.module.css";

export function PatchRichContent({nodes,preview=false,gameSymbols=false}:{nodes:readonly RichNode[];preview?:boolean;gameSymbols?:boolean}){
  return <div className={`${styles.richContent} ${styles.richTypography}`}>{nodes.map((node,i)=><RichElement key={i} node={node} preview={preview} gameSymbols={gameSymbols}/>)}</div>;
}
function RichElement({node,preview,gameSymbols}:{node:RichNode;preview:boolean;gameSymbols:boolean}){
  if(node.tag==="text")return gameSymbols?<GameEffectText text={node.text}/>:<>{node.text}</>;
  if(node.tag==="reference")return <PatchCatalogueReference reference={node.reference} preview={preview}/>;
  if(node.tag==="hr"||node.tag==="br")return createElement(node.tag);
  const children=node.children.map((n,i)=><RichElement node={n} key={i} preview={preview} gameSymbols={gameSymbols}/>);
  if(node.tag==="a"){const href=safeArticleHref(node.href);return href?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<Fragment>{children}</Fragment>;}
  const attrs=cleanRichAttributes(node.attrs,node.tag);
  return createElement(node.tag,{style:richAttributeStyle(attrs),...(node.tag==="aside"?{"data-notice":attrs.notice??"info"}:{}),...(node.tag==="ol"?{start:attrs.start}:{}),...(node.tag==="td"||node.tag==="th"?{colSpan:attrs.colspan,rowSpan:attrs.rowspan}:{})},children);
}
