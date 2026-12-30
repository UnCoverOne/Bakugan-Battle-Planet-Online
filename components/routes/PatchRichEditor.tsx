"use client";
import {useEffect,useRef,useState,type ClipboardEvent} from "react";
import {cleanReference,cleanRichText,safeArticleHref,type RichNode} from "../../lib/patch-rich-text";
import type {PatchElement} from "../../lib/patch-notes-server";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./AdminPatchEditor.module.css";
import articleStyles from "../../app/(workspace)/updates/page.module.css";

const aliases:Record<string,string>={b:"strong",i:"em",strike:"s",div:"p",h1:"h3",h2:"h3",h5:"h4",h6:"h4",thead:"tbody",tfoot:"tbody"};
function readDOM(parent:Pick<Node,"childNodes">):RichNode[]{
  const walk=(node:Node):RichNode[]=>{
    if(node.nodeType===Node.TEXT_NODE)return [{tag:"text",text:node.textContent??""}];
    if(!(node instanceof HTMLElement))return [];
    if(["SCRIPT","STYLE","IFRAME","OBJECT","IMG","SVG","VIDEO"].includes(node.tagName))return [];
    const reference=cleanReference({kind:node.dataset.referenceKind,id:node.dataset.referenceId});
    if(reference)return [{tag:"reference",reference}];
    const children=Array.from(node.childNodes).flatMap(walk);
    const raw=node.tagName.toLowerCase(),tag=aliases[raw]??raw;
    if(tag==="span"||tag==="font"){
      let content=children;
      if(node.style.fontWeight==="bold"||Number(node.style.fontWeight)>=600)content=[{tag:"strong",children:content}];
      if(node.style.fontStyle==="italic")content=[{tag:"em",children:content}];
      if(node.style.textDecoration.includes("underline"))content=[{tag:"u",children:content}];
      if(node.style.textDecoration.includes("line-through"))content=[{tag:"s",children:content}];
      return content;
    }
    const href=tag==="a"?safeArticleHref(node.getAttribute("href")):undefined;
    if(tag==="a"&&!href)return children;
    if(!["p","h3","h4","strong","em","u","s","ul","ol","li","blockquote","aside","hr","br","table","tbody","tr","td","th","a"].includes(tag))return children;
    return [{tag:tag as Exclude<RichNode,{tag:"text"}|{tag:"reference"}>["tag"],children,...(href?{href}:{})}];
  };
  return cleanRichText(Array.from(parent.childNodes).flatMap(walk));
}
function makeDOM(nodes:RichNode[],elements:readonly PatchElement[]):DocumentFragment{
  const result=document.createDocumentFragment();
  for(const n of nodes){
    if(n.tag==="text"){result.append(document.createTextNode(n.text));continue;}
    if(n.tag==="reference"){
      const el=document.createElement("span");el.dataset.referenceId=n.reference.id;el.dataset.referenceKind=n.reference.kind;el.contentEditable="false";el.className=styles.inlineReference;
      el.textContent=elements.find(e=>e.id===n.reference.id&&e.kind===n.reference.kind)?.name??n.reference.id;result.append(el);continue;
    }
    const el=document.createElement(n.tag);if(n.tag==="a"&&n.href)el.setAttribute("href",n.href);
    el.appendChild(makeDOM(n.children,elements));result.append(el);
  }
  return result;
}
export function PatchRichEditor({value,onChange,elements=[],label="Article text",compact=false,disabled=false}:{value:RichNode[];onChange:(nodes:RichNode[])=>void;elements?:readonly PatchElement[];label?:string;compact?:boolean;disabled?:boolean}){
  const area=useRef<HTMLDivElement>(null),last=useRef(""),range=useRef<Range|null>(null);
  const [query,setQuery]=useState(""),[picker,setPicker]=useState(false),[link,setLink]=useState<string|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    const next=JSON.stringify(value);
    if(area.current&&next!==last.current){area.current.replaceChildren(makeDOM(value,elements));last.current=next;}
  },[value,elements]);
  function remember(){const s=window.getSelection();if(s?.rangeCount&&area.current?.contains(s.anchorNode))range.current=s.getRangeAt(0).cloneRange();}
  function focus(){area.current?.focus();const s=window.getSelection();if(range.current&&area.current?.contains(range.current.commonAncestorContainer)){s?.removeAllRanges();s?.addRange(range.current);}}
  function emit(){if(!area.current)return;try{const nodes=readDOM(area.current);last.current=JSON.stringify(nodes);onChange(nodes);setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid text.");}}
  function command(name:string,arg?:string){focus();document.execCommand(name,false,arg);remember();emit();}
  function insert(nodes:RichNode[]){focus();const wrapper=document.createElement("div");wrapper.appendChild(makeDOM(nodes,elements));document.execCommand("insertHTML",false,wrapper.innerHTML);remember();emit();}
  function paste(event:ClipboardEvent<HTMLDivElement>){
    event.preventDefault();
    const html=event.clipboardData.getData("text/html");
    if(html){const template=document.createElement("template");template.innerHTML=html;try{insert(readDOM(template.content));return;}catch{}}
    document.execCommand("insertText",false,event.clipboardData.getData("text/plain"));emit();
  }
  const action=(icon:string,title:string,cmd:string,arg?:string)=><button data-bb-control="button" type="button" disabled={disabled} title={title} aria-label={title} onMouseDown={e=>e.preventDefault()} onClick={()=>command(cmd,arg)}>{({bold:"B",italic:"I",underline:"U",strikethrough:"S","list-ordered":"1.",indent:"→",outdent:"←","redo-2":"↻"} as Record<string,string>)[icon]??<LucideIcon name={icon as Parameters<typeof LucideIcon>[0]["name"]} size={16}/>}</button>;
  return <div className={styles.richEditor}>
    <div className={styles.richToolbar} role="toolbar" aria-label="Text formatting">
      <select data-bb-control="field" aria-label="Text style" value="" disabled={disabled} onMouseDown={remember} onChange={e=>{if(e.target.value==="aside"){insert([{tag:"aside",children:[{tag:"text",text:"Notice"}]}]);}else command("formatBlock",e.target.value);}}><option value="" disabled>Text style</option><option value="p">Paragraph</option><option value="h3">Heading</option><option value="h4">Subheading</option><option value="blockquote">Quote</option><option value="aside">Notice</option></select>
      {action("bold","Bold","bold")}{action("italic","Italic","italic")}{action("underline","Underline","underline")}{action("strikethrough","Strikethrough","strikeThrough")}
      {!compact&&<>{action("list","Bulleted list","insertUnorderedList")}{action("list-ordered","Numbered list","insertOrderedList")}{action("indent","Indent","indent")}{action("outdent","Outdent","outdent")}{action("minus","Divider","insertHorizontalRule")}<button data-bb-control="button" type="button" disabled={disabled} title="Insert table" onMouseDown={e=>e.preventDefault()} onClick={()=>insert([{tag:"table",children:[{tag:"tbody",children:Array.from({length:3},(_,i)=>({tag:"tr",children:Array.from({length:2},()=>({tag:i===0?"th":"td",children:[{tag:"text",text:i===0?"Heading":"Value"}]}))}))}]}])}>Table</button></>}
      <button data-bb-control="button" type="button" disabled={disabled} title="Insert link" onMouseDown={e=>{e.preventDefault();remember();}} onClick={()=>setLink("")}><LucideIcon name="link" size={16}/></button>
      {elements.length>0&&<button data-bb-control="button" type="button" disabled={disabled} title="Insert catalogue reference" onMouseDown={e=>{e.preventDefault();remember();}} onClick={()=>setPicker(v=>!v)}><LucideIcon name="layers" size={16}/></button>}
      {action("undo-2","Undo","undo")}{action("redo-2","Redo","redo")}
    </div>
    {link!==null&&<div className={styles.inlineTools}><input data-bb-control="field" aria-label="Link destination" placeholder="https://…" value={link} onChange={e=>setLink(e.target.value)}/><button data-bb-control="button" type="button" onClick={()=>{const href=safeArticleHref(link);if(!href){setError("Enter a valid HTTP(S) or internal URL.");return;}if(range.current&&!range.current.collapsed)command("createLink",href);else insert([{tag:"a",href,children:[{tag:"text",text:href}]}]);setLink(null);}}>Insert</button><button data-bb-control="button" type="button" onClick={()=>setLink(null)}>Cancel</button></div>}
    {picker&&<div className={styles.inlinePicker}><input data-bb-control="field" aria-label="Find catalogue element" placeholder="Search catalogue…" value={query} onChange={e=>setQuery(e.target.value)}/>{elements.filter(e=>(e.name+" "+e.id).toLowerCase().includes(query.toLowerCase())).slice(0,20).map(e=><button data-bb-control="button" type="button" key={e.kind+e.id} onClick={()=>{insert([{tag:"reference",reference:{kind:e.kind,id:e.id}},{tag:"text",text:" "}]);setPicker(false);setQuery("");}}>{e.name} · {e.id}</button>)}<button data-bb-control="button" type="button" onClick={()=>setPicker(false)}>Close</button></div>}
    <div ref={area} className={`${styles.richInput} ${articleStyles.richTypography}`} contentEditable={!disabled} role="textbox" aria-label={label} aria-multiline="true" suppressContentEditableWarning data-placeholder="Write here…" onInput={emit} onBlur={remember} onKeyUp={remember} onMouseUp={remember} onPaste={paste}/>
    {error&&<small role="alert">{error}</small>}
  </div>;
}
