import {createElement,Fragment} from "react";
import type {RichNode} from "../../lib/patch-rich-text";
import {safeArticleHref} from "../../lib/patch-rich-text";
import {PatchCatalogueReference} from "./PatchCatalogueReference";
import styles from "../../app/(workspace)/updates/page.module.css";

export function PatchRichContent({nodes,preview=false}:{nodes:readonly RichNode[];preview?:boolean}){
  return <div className={styles.richContent}>{nodes.map((node,i)=><RichElement key={i} node={node} preview={preview}/>)}</div>;
}
function RichElement({node,preview}:{node:RichNode;preview:boolean}){
  if(node.tag==="text")return <>{node.text}</>;
  if(node.tag==="reference")return <PatchCatalogueReference reference={node.reference} preview={preview}/>;
  if(node.tag==="hr"||node.tag==="br")return createElement(node.tag);
  const children=node.children.map((n,i)=><RichElement node={n} key={i} preview={preview}/>);
  if(node.tag==="a"){const href=safeArticleHref(node.href);return href?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<Fragment>{children}</Fragment>;}
  return createElement(node.tag==="aside"?"aside":node.tag,node.tag==="aside"?{className:styles.richNotice}:undefined,children);
}
