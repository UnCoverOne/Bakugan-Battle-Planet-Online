import {cleanRichText,cleanRichAttributes,type RichNode} from "./patch-rich-text";
import type {JSONContent} from "@tiptap/core";

type ElementNode=Extract<RichNode,{children:RichNode[]}>;
const marks:Record<string,string>={strong:"bold",em:"italic",u:"underline",s:"strike",code:"code",sup:"superscript",sub:"subscript",a:"link",span:"textStyle",mark:"highlight"};
const names:Record<string,string>={p:"paragraph",h3:"heading",h4:"heading",h5:"heading",ul:"bulletList",ol:"orderedList",li:"listItem",blockquote:"blockquote",aside:"notice",hr:"horizontalRule",br:"hardBreak",table:"table",tr:"tableRow",td:"tableCell",th:"tableHeader"};
const blockTypes=new Set(["paragraph","heading","bulletList","orderedList","blockquote","notice","horizontalRule","table"]);
function blocks(nodes:JSONContent[]):JSONContent[]{
  const out:JSONContent[]=[];let inline:JSONContent[]=[];
  const flush=()=>{if(inline.length){out.push({type:"paragraph",content:inline});inline=[];}};
  for(const node of nodes){if(blockTypes.has(node.type??"")){flush();out.push(node);}else inline.push(node);}
  flush();return out.length?out:[{type:"paragraph"}];
}
function toNodes(nodes:RichNode[],active:JSONContent["marks"]=[]):JSONContent[]{
  return nodes.flatMap(n=>{
    if(n.tag==="text")return n.text?[{type:"text",text:n.text,...(active.length?{marks:active}:{})}]:[];
    if(n.tag==="reference")return [{type:"catalogueReference",attrs:n.reference}];
    const a=cleanRichAttributes(n.attrs,n.tag);
    if(marks[n.tag]){
      const attrs=n.tag==="a"?{href:n.href}:n.tag==="span"?{color:a.color,fontSize:a.fontSize?String(a.fontSize)+"px":null,fontFamily:a.fontFamily}:n.tag==="mark"?{color:a.background}:undefined;
      return toNodes(n.children,[...active,{type:marks[n.tag],...(attrs?{attrs}:{})}]);
    }
    if(n.tag==="tbody")return toNodes(n.children,active);
    const type=names[n.tag];if(!type)return toNodes(n.children,active);
    let content=toNodes(n.children,active);
    const attrs={...a,...(type==="heading"?{level:Number(n.tag[1])}:{}),...(a.align?{textAlign:a.align}:{}),...(type==="notice"?{notice:a.notice??"info"}:{})};
    if(["blockquote","notice","listItem","tableCell","tableHeader"].includes(type))content=blocks(content);
    if(type==="listItem"&&content[0]?.type!=="paragraph")content.unshift({type:"paragraph"});
    if(type==="bulletList"||type==="orderedList")content=content.map(c=>c.type==="listItem"?c:{type:"listItem",content:blocks([c])});
    return [{type,attrs,...(content.length?{content}:{})}];
  });
}
export function toTiptapDocument(nodes:RichNode[]):JSONContent{return {type:"doc",content:blocks(toNodes(cleanRichText(nodes)))};}
const tags:Record<string,ElementNode["tag"]>={paragraph:"p",bulletList:"ul",orderedList:"ol",listItem:"li",blockquote:"blockquote",notice:"aside",horizontalRule:"hr",hardBreak:"br",table:"table",tableRow:"tr",tableCell:"td",tableHeader:"th"};
const markTags:Record<string,ElementNode["tag"]>={bold:"strong",italic:"em",underline:"u",strike:"s",code:"code",superscript:"sup",subscript:"sub",link:"a",textStyle:"span",highlight:"mark"};
function fromNode(n:JSONContent):RichNode[]{
  if(n.type==="catalogueReference")return [{tag:"reference",reference:{kind:n.attrs?.kind,id:n.attrs?.id}}];
  if(n.type==="text"){
    let children:RichNode[]=[{tag:"text",text:n.text??""}];
    for(const m of [...(n.marks??[])].reverse()){
      const tag=markTags[m.type];if(!tag)continue;
      const a=m.attrs??{};
      const attrs=tag==="span"?{color:a.color,fontSize:typeof a.fontSize==="string"?Number.parseFloat(a.fontSize):a.fontSize,fontFamily:a.fontFamily}:tag==="mark"?{background:a.color}:undefined;
      children=[{tag,children,...(tag==="a"?{href:a.href}:{}),...(attrs?{attrs}:{})}];
    }
    return children;
  }
  const children=(n.content??[]).flatMap(fromNode);
  const tag=n.type==="heading"?({3:"h3",4:"h4",5:"h5"} as const)[n.attrs?.level as 3|4|5]??"h3":tags[n.type??""];
  if(!tag)return children;
  const a=n.attrs??{};
  const attrs=cleanRichAttributes({...a,align:a.textAlign},tag);
  return [{tag,children:tag==="table"?[{tag:"tbody",children}]:children,...(Object.keys(attrs).length?{attrs}:{})}];
}
export function fromTiptapDocument(doc:JSONContent):RichNode[]{return cleanRichText((doc.content??[]).flatMap(fromNode));}
