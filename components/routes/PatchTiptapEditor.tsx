"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {EditorContent,useEditor,useEditorState} from "@tiptap/react";
import type {Editor} from "@tiptap/core";
import {NodeSelection,TextSelection} from "@tiptap/pm/state";
import {patchExtensions} from "./PatchTiptapExtensions";
import {toTiptapDocument,fromTiptapDocument} from "../../lib/patch-tiptap-format";
import {safeArticleHref,richPlainText,cleanReference} from "../../lib/patch-rich-text";
import type {PatchRichEditorProps} from "./PatchRichEditor";
import styles from "./PatchRichEditor.module.css";
import {PatchCatalogueReference} from "./PatchCatalogueReference";
import {LucideIcon} from "../design-system/LucideIcon";
import articleStyles from "../../app/(workspace)/updates/page.module.css";

const emptyElements=[] as const;
const colors=["#ffffff","#b8c2ce","#808080","#303030","#000000","#e94b4b","#f18c38","#f2cd45","#65b85a","#39b7bd","#4389e8","#9461c9","#e979af","#8c6245"];
const factions=[["Pyrus","#e60012"],["Aquos","#00aeef"],["Ventus","#58c76c"],["Aurelus","#d6a83f"],["Darkus","#9e64d7"],["Haos","#f3e7b8"]];
type Menu="text"|"paragraph"|"insert"|"link"|"reference"|"table"|"find"|"color"|"highlight"|null;
type Context={x:number;y:number;kind:"text"|"link"|"table"|"reference"};
export function PatchTiptapEditor({value,onChange,elements=emptyElements,label="Article text",disabled=false}:PatchRichEditorProps){
  const [menu,setMenu]=useState<Menu>(null),[context,setContext]=useState<Context|null>(null),[expanded,setExpanded]=useState(false);
  const [inspect,setInspect]=useState(false);
  const [url,setUrl]=useState(""),[linkText,setLinkText]=useState(""),[query,setQuery]=useState(""),[replace,setReplace]=useState(""),[rows,setRows]=useState(3),[cols,setCols]=useState(2),[color,setColor]=useState("#4389e8"),[error,setError]=useState("");
  const latest=useRef(onChange),last=useRef(JSON.stringify(value)),root=useRef<HTMLDivElement>(null),touch=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),replaceReference=useRef<number|null>(null);
  useEffect(()=>{latest.current=onChange;},[onChange,value]);
  const editor=useEditor({
    extensions:patchExtensions(elements),content:toTiptapDocument(value),immediatelyRender:false,autofocus:"end",editable:!disabled,
    editorProps:{attributes:{role:"textbox","aria-label":label,"aria-multiline":"true",class:styles.doc+" "+articleStyles.richTypography},
      handleDOMEvents:{contextmenu:(view,event)=>{if(!view.editable||touch.current||window.matchMedia("(pointer: coarse)").matches)return false;event.preventDefault();const pos=view.posAtCoords({left:event.clientX,top:event.clientY})?.pos;if(pos!==undefined&&(view.state.selection.empty||pos<view.state.selection.from||pos>view.state.selection.to))view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));const target=event.target as HTMLElement;const reference=target.closest("[data-reference-id]");if(reference){const at=view.posAtDOM(reference,0);const node=view.state.doc.nodeAt(at);if(node?.type.name==="catalogueReference")view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,at)));}setContext({x:event.clientX,y:event.clientY,kind:target.closest("[data-reference-id]")?"reference":target.closest("a")?"link":target.closest("td,th")?"table":"text"});return true;}}},
    onSelectionUpdate:({editor})=>{if(touch.current&&!editor.state.selection.empty){setContext({x:0,y:0,kind:editor.isActive("catalogueReference")?"reference":editor.isActive("table")?"table":editor.isActive("link")?"link":"text"});}else if(touch.current)setContext(null);},
    onUpdate:({editor})=>{try{const next=fromTiptapDocument(editor.getJSON());last.current=JSON.stringify(next);latest.current(next);setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid text.");}},
  });
  const state=useEditorState({editor,selector:({editor:e})=>e?{bold:e.isActive("bold"),italic:e.isActive("italic"),underline:e.isActive("underline"),strike:e.isActive("strike"),style:e.isActive("heading",{level:3})?"3":e.isActive("heading",{level:4})?"4":e.isActive("heading",{level:5})?"5":"p",undo:e.can().undo(),redo:e.can().redo(),size:e.getAttributes("textStyle").fontSize??"",family:e.getAttributes("textStyle").fontFamily??"",align:e.getAttributes("paragraph").textAlign??"left",table:e.isActive("table"),link:e.isActive("link"),reference:e.isActive("catalogueReference"),selected:!e.state.selection.empty,paragraph:e.getAttributes("paragraph")}:null});
  useEffect(()=>{if(!editor)return;const next=JSON.stringify(value);if(next!==last.current){const current=JSON.stringify(fromTiptapDocument(editor.getJSON()));if(next!==current)editor.commands.setContent(toTiptapDocument(value),{emitUpdate:false});last.current=next;}},[editor,value]);
  useEffect(()=>{editor?.setEditable(!disabled);},[editor,disabled]);
  useEffect(()=>{if(!expanded)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setExpanded(false);};window.addEventListener("keydown",key);return()=>{document.body.style.overflow=previous;window.removeEventListener("keydown",key);};},[expanded]);
  useEffect(()=>{if(!context)return;const close=(e:PointerEvent)=>{if(!(e.target as HTMLElement).closest("[data-patch-context]"))setContext(null);};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setContext(null);};document.addEventListener("pointerdown",close);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",key);};},[context]);
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
  if(!editor||!state)return <div role="status">Loading editor…</div>;
  const run=(action:(e:Editor)=>unknown)=>{if(disabled)return;action(editor);setContext(null);};
  const btn=(title:string,content:ReactNode,action:()=>void,active=false,off=false)=><button data-bb-control="button" type="button" title={title} aria-label={title} aria-pressed={active} disabled={disabled||off} onMouseDown={e=>e.preventDefault()} onClick={action}>{content}</button>;
  const cmd=(title:string,content:ReactNode,action:(e:Editor)=>unknown,active=false,off=false)=>btn(title,content,()=>run(action),active,off);
  const open=(m:Menu)=>{setContext(null);setMenu(old=>old===m?null:m);};
  const openLink=()=>{setUrl(editor.getAttributes("link").href??"");setLinkText(editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to," "));setMenu("link");setContext(null);};
  const openReference=(replaceCurrent=false)=>{replaceReference.current=replaceCurrent?editor.state.selection.from:null;setQuery("");setMenu("reference");setContext(null);};
  const paragraphAttr=(key:string,v:number)=>{const chain=editor.chain().focus();for(const type of ["paragraph","heading","tableCell","tableHeader"])chain.updateAttributes(type,{[key]:v});chain.run();};
  const textControls=<>
    <select data-select-compact="" aria-label="Text style" data-bb-control="field" disabled={disabled} value={state.style} onChange={e=>{const v=e.target.value;run(x=>v==="p"?x.chain().focus().setParagraph().run():x.chain().focus().setHeading({level:Number(v) as 3|4|5}).run());}}><option value="p">Paragraph</option><option value="3">Heading 1</option><option value="4">Heading 2</option><option value="5">Heading 3</option></select>
    <select data-select-compact="" aria-label="Font size" data-bb-control="field" disabled={disabled} value={state.size} onChange={e=>run(x=>e.target.value?x.chain().focus().setFontSize(e.target.value).run():x.chain().focus().unsetFontSize().run())}><option value="">Size</option>{[12,14,15,16,18,20,24,28,32].map(n=><option key={n} value={n+"px"}>{n} px</option>)}</select>
    <select data-select-compact="" aria-label="Font family" data-bb-control="field" disabled={disabled} value={state.family} onChange={e=>run(x=>e.target.value?x.chain().focus().setFontFamily(e.target.value).run():x.chain().focus().unsetFontFamily().run())}><option value="">Default font</option><option value="sans-serif">Sans-serif</option><option value="serif">Serif</option><option value="monospace">Monospace</option></select>
    {cmd("Strikethrough",<s>S</s>,e=>e.chain().focus().toggleStrike().run(),state.strike)}
    {cmd("Superscript","x²",e=>e.chain().focus().toggleSuperscript().run(),editor.isActive("superscript"))}{cmd("Subscript","x₂",e=>e.chain().focus().toggleSubscript().run(),editor.isActive("subscript"))}
    {cmd("Inline code","</>",e=>e.chain().focus().toggleCode().run(),editor.isActive("code"))}
    {btn("Text colour","A ▾",()=>open("color"))}{btn("Highlight","▧ ▾",()=>open("highlight"))}
    {cmd("Clear formatting","Clear",e=>e.chain().focus().unsetAllMarks().clearNodes().run())}
  </>;
  const paragraphControls=<>
    <select data-select-compact="" data-bb-control="field" aria-label="Alignment" disabled={disabled} value={state.align} onChange={e=>run(x=>x.chain().focus().setTextAlign(e.target.value).run())}>{["left","center","right","justify"].map(v=><option key={v} value={v}>{v}</option>)}</select>
    {cmd("Bulleted list","• List",e=>e.chain().focus().toggleBulletList().run(),editor.isActive("bulletList"))}{cmd("Numbered list","1. List",e=>e.chain().focus().toggleOrderedList().run(),editor.isActive("orderedList"))}
    <select data-select-compact="" data-bb-control="field" aria-label="List style" disabled={disabled} value={editor.getAttributes(editor.isActive("orderedList")?"orderedList":"bulletList").listStyle??""} onChange={e=>{const list=editor.isActive("orderedList")?"orderedList":"bulletList";if(editor.isActive(list))run(x=>x.chain().focus().updateAttributes(list,{listStyle:e.target.value}).run());}}><option value="">List style</option>{(editor.isActive("orderedList")?["decimal","lower-alpha","upper-alpha","lower-roman","upper-roman"]:["disc","circle","square"]).map(v=><option key={v}>{v}</option>)}</select>
    {cmd("Decrease indent","←",e=>e.isActive("listItem")?e.chain().focus().liftListItem("listItem").run():paragraphAttr("indent",Math.max(0,(state.paragraph.indent??0)-1)))}
    {cmd("Increase indent","→",e=>e.isActive("listItem")?e.chain().focus().sinkListItem("listItem").run():paragraphAttr("indent",Math.min(4,(state.paragraph.indent??0)+1)))}
    {(["lineHeight","spaceBefore","spaceAfter"] as const).map(key=><label key={key} className={styles.field}>{key==="lineHeight"?"Line spacing":key==="spaceBefore"?"Space before":"Space after"}<select data-select-compact="" data-bb-control="field" value={state.paragraph[key]??(key==="lineHeight"?1.5:0)} disabled={disabled} onChange={e=>paragraphAttr(key,Number(e.target.value))}>{(key==="lineHeight"?[1,1.15,1.5,2]:[0,4,8,12,16,24,32]).map(n=><option key={n} value={n}>{n}</option>)}</select></label>)}
  </>;
  const insertControls=<>
    {btn("Insert or edit link","Link",openLink)}{btn("Insert table","Table",()=>open("table"))}
    {!!elements.length&&btn("Insert catalogue reference","Reference",()=>openReference())}
    {cmd("Divider","Divider",e=>e.chain().focus().setHorizontalRule().run())}{cmd("Quote","Quote",e=>e.chain().focus().toggleBlockquote().run())}
    <select data-select-compact="" data-bb-control="field" aria-label="Insert notice" value="" disabled={disabled} onChange={e=>run(x=>x.chain().focus().insertContent({type:"notice",attrs:{notice:e.target.value},content:[{type:"paragraph",content:[{type:"text",text:"Notice"}]}]}).run())}><option value="">Notice</option>{["info","success","warning","important"].map(v=><option key={v}>{v}</option>)}</select>
    <select data-select-compact="" data-bb-control="field" aria-label="Insert special character" value="" disabled={disabled} onChange={e=>run(x=>x.chain().focus().insertContent(e.target.value).run())}><option value="">Symbols</option>{["→","←","↔","±","×","÷","≥","≤","•","—","©","™"].map(v=><option key={v}>{v}</option>)}</select>
  </>;
  const tableControls=<>{cmd("Insert row above","Row ↑",e=>e.chain().focus().addRowBefore().run())}{cmd("Insert row below","Row ↓",e=>e.chain().focus().addRowAfter().run())}{cmd("Insert column left","Column ←",e=>e.chain().focus().addColumnBefore().run())}{cmd("Insert column right","Column →",e=>e.chain().focus().addColumnAfter().run())}{cmd("Merge cells","Merge",e=>e.chain().focus().mergeCells().run(),false,!editor.can().mergeCells())}{cmd("Split cell","Split",e=>e.chain().focus().splitCell().run(),false,!editor.can().splitCell())}{cmd("Toggle header row","Header",e=>e.chain().focus().toggleHeaderRow().run())}{cmd("Delete row","Delete row",e=>e.chain().focus().deleteRow().run())}{cmd("Delete column","Delete column",e=>e.chain().focus().deleteColumn().run())}{cmd("Delete table","Delete table",e=>e.chain().focus().deleteTable().run())}</>;
  async function copy(cut=false){
    try{
      const {from,to}=editor!.state.selection;
      const {dom,text}=editor!.view.serializeForClipboard(editor!.state.selection.content());
      if(typeof ClipboardItem!=="undefined"&&navigator.clipboard.write){
        await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([dom.innerHTML],{type:"text/html"}),"text/plain":new Blob([text],{type:"text/plain"})})]);
      }else await navigator.clipboard.writeText(text);
      if(cut&&editor!.state.selection.from===from&&editor!.state.selection.to===to)editor!.chain().focus().deleteSelection().run();
    }catch{setError("Use your device’s native clipboard shortcuts.");}
    setContext(null);
  }
  async function paste(plain=false){
    try{
      if(!plain&&navigator.clipboard.read){
        const items=await navigator.clipboard.read();
        const html=items.find(item=>item.types.includes("text/html"));
        if(html){editor!.view.focus();editor!.view.pasteHTML(await (await html.getType("text/html")).text());setContext(null);return;}
      }
      const text=await navigator.clipboard.readText();
      if(text){editor!.view.focus();editor!.view.pasteText(text);}
    }catch{setError("Use your device’s native Paste command.");}
    setContext(null);
  }
  function findReplace(all=false){
    if(!query)return;
    const matches:{from:number;to:number}[]=[];
    editor!.state.doc.descendants((node,pos)=>{
      if(!node.isTextblock)return;
      // Preserve positions across adjacent text marks; do not match through an atomic reference.
      const text=node.textBetween(0,node.content.size,"","\u0000").toLowerCase();
      let at=0;while((at=text.indexOf(query.toLowerCase(),at))>=0){matches.push({from:pos+1+at,to:pos+1+at+query.length});at+=query.length;}
      return false;
    });
    if(!matches.length){setError("No matching text.");return;}
    if(all){const tr=editor!.state.tr;for(const m of matches.reverse())tr.insertText(replace,m.from,m.to);editor!.view.dispatch(tr);setError("");}
    else{const target=matches.find(m=>m.from>=editor!.state.selection.to)??matches[0];editor!.chain().focus().setTextSelection(target).run();}
  }
  const changeColor=(c:string)=>{if(!/^#[0-9a-f]{6}$/i.test(c))return;run(e=>menu==="highlight"?e.chain().focus().setHighlight({color:c}).run():e.chain().focus().setColor(c).run());setMenu(null);};
  const words=richPlainText(value).trim();
  return <div ref={root} className={styles.editor+(expanded?" "+styles.expanded:"")}>
    <div className={styles.toolbar} role="toolbar" aria-label="Text formatting">
      <div className={styles.row}>
        {cmd("Undo",<LucideIcon name="undo-2" size={18}/>,e=>e.chain().focus().undo().run(),false,!state.undo)}{cmd("Redo","↷",e=>e.chain().focus().redo().run(),false,!state.redo)}
        {cmd("Bold",<b>B</b>,e=>e.chain().focus().toggleBold().run(),state.bold)}{cmd("Italic",<i>I</i>,e=>e.chain().focus().toggleItalic().run(),state.italic)}{cmd("Underline",<u>U</u>,e=>e.chain().focus().toggleUnderline().run(),state.underline)}
        <span className={styles.spacer}/>{btn("Find and replace","Find",()=>open("find"))}{btn(expanded?"Exit expanded editor":"Expand editor",expanded?"Exit":<LucideIcon name="maximize" size={18}/>,()=>setExpanded(!expanded))}
      </div>
      <div className={styles.tabs}>{btn("Text options","Text ▾",()=>open("text"),menu==="text")}{btn("Paragraph options","Paragraph ▾",()=>open("paragraph"),menu==="paragraph")}{btn("Insert content","Insert ▾",()=>open("insert"),menu==="insert")}{state.table&&btn("Table actions","Table ▾",()=>open("table"))}</div>
      <div className={styles.desktop}><div className={styles.row}>{textControls}</div><div className={styles.row}>{paragraphControls}{insertControls}</div>{state.table&&btn("Table actions","Table actions ▾",()=>open("table"))}</div>
      {menu&&<div className={styles.panel}>
        {menu==="text"&&textControls}{menu==="paragraph"&&paragraphControls}{menu==="insert"&&insertControls}
        {menu==="link"&&<><label className={styles.field}>Link address<input data-bb-control="field" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>{editor.state.selection.empty&&!state.link&&<label className={styles.field}>Display text<input data-bb-control="field" value={linkText} onChange={e=>setLinkText(e.target.value)}/></label>}{btn("Apply link","Apply",()=>{const href=safeArticleHref(url);if(!href){setError("Enter a valid HTTP(S) or internal URL.");return;}if(editor.state.selection.empty&&!state.link)editor.chain().focus().insertContent({type:"text",text:linkText||href,marks:[{type:"link",attrs:{href}}]}).run();else editor.chain().focus().extendMarkRange("link").setLink({href}).run();setMenu(null);setError("");})}{state.link&&cmd("Remove link","Remove",e=>{e.chain().focus().extendMarkRange("link").unsetLink().run();setMenu(null);})}</>}
        {menu==="reference"&&<><input data-bb-control="field" aria-label="Find catalogue element" placeholder="Search catalogue…" value={query} onChange={e=>setQuery(e.target.value)}/><div className={styles.results}>{elements.filter(e=>(e.name+" "+e.id).toLowerCase().includes(query.toLowerCase())).slice(0,20).map(e=><button data-bb-control="button" key={e.kind+e.id} onClick={()=>{const ref=cleanReference(e);if(!ref)return;const chain=editor.chain().focus();if(replaceReference.current!==null){const pos=replaceReference.current;const node=editor.state.doc.nodeAt(pos);if(node?.type.name==="catalogueReference")chain.deleteRange({from:pos,to:pos+node.nodeSize});}chain.insertContent([{type:"catalogueReference",attrs:ref},{type:"text",text:" "}]).run();setMenu(null);}}>{e.name} · {e.id}</button>)}</div></>}
        {menu==="table"&&(state.table?tableControls:<><div className={styles.tablePicker} aria-label="Choose table size">{Array.from({length:48},(_,i)=>{const r=Math.floor(i/8)+1,c=i%8+1;return <button key={i} type="button" aria-label={c+" columns, "+r+" rows"} aria-pressed={r<=rows&&c<=cols} onMouseDown={e=>e.preventDefault()} onClick={()=>{setRows(r);setCols(c);}}/>;})}</div><label className={styles.field}>Columns<input data-bb-control="field" type="number" min={1} max={12} value={cols} onChange={e=>setCols(Math.max(1,Math.min(12,Number(e.target.value)||1)))}/></label><label className={styles.field}>Rows<input data-bb-control="field" type="number" min={1} max={30} value={rows} onChange={e=>setRows(Math.max(1,Math.min(30,Number(e.target.value)||1)))}/></label>{cmd("Insert table","Insert",e=>{e.chain().focus().insertTable({rows,cols,withHeaderRow:true}).run();setMenu(null);})}</>)}
        {(menu==="color"||menu==="highlight")&&<><div className={styles.palette}>{[...colors.map(c=>[c,c]),...factions].map(([name,c],i)=><button key={i} type="button" title={name} aria-label={name} style={{backgroundColor:c}} onMouseDown={e=>e.preventDefault()} onClick={()=>changeColor(c)}/>)}</div><input type="color" aria-label="Custom colour" value={color} onChange={e=>setColor(e.target.value)}/>{btn("Apply custom colour","Apply",()=>changeColor(color))}{cmd("Remove colour","Default",e=>{if(menu==="highlight")e.chain().focus().unsetHighlight().run();else e.chain().focus().unsetColor().run();setMenu(null);})}</>}
        {menu==="find"&&<><input data-bb-control="field" aria-label="Find text" placeholder="Find…" value={query} onChange={e=>setQuery(e.target.value)}/><input data-bb-control="field" aria-label="Replace with" placeholder="Replace with…" value={replace} onChange={e=>setReplace(e.target.value)}/>{btn("Find next","Find next",()=>findReplace())}{btn("Replace all","Replace all",()=>findReplace(true))}</>}
        {btn("Close options","Close",()=>setMenu(null))}
      </div>}
    </div>
    <div className={styles.canvas} onPointerDown={e=>{touch.current=e.pointerType==="touch";}} onTouchStart={()=>{touch.current=true;if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{if(!editor.state.selection.empty)setContext({x:0,y:0,kind:editor.isActive("table")?"table":editor.isActive("link")?"link":"text"});},650);}} onTouchMove={()=>{if(timer.current)clearTimeout(timer.current);}} onTouchEnd={()=>{if(timer.current)clearTimeout(timer.current);if(touch.current&&!editor.state.selection.empty)setContext({x:0,y:0,kind:editor.isActive("table")?"table":editor.isActive("link")?"link":"text"});}}>
      <EditorContent editor={editor}/>
    </div>
    {inspect&&state.reference&&<div className={styles.panel}>{(() => {const ref=cleanReference(editor.getAttributes("catalogueReference"));return ref?<PatchCatalogueReference reference={ref} preview/>:null;})()}{btn("Close reference inspector","Close",()=>setInspect(false))}</div>}
    {context&&<div data-patch-context className={styles.context} style={context.x||context.y?{left:Math.max(8,Math.min(context.x,window.innerWidth-260)),top:Math.max(8,Math.min(context.y,window.innerHeight-280))}:undefined} role="group" aria-label="Contextual editing actions">
      {context.kind==="table"?tableControls:context.kind==="link"?<>{btn("Edit link","Edit link",openLink)}{btn("Open link","Open link",()=>{const href=safeArticleHref(editor.getAttributes("link").href);if(href)window.open(href,"_blank","noopener,noreferrer");setContext(null);})}{btn("Copy link address","Copy link address",()=>{const href=safeArticleHref(editor.getAttributes("link").href);if(href)void navigator.clipboard.writeText(href).catch(()=>setError("Use your device’s native clipboard shortcuts."));setContext(null);})}{cmd("Remove link","Remove link",e=>e.chain().focus().extendMarkRange("link").unsetLink().run())}</>:context.kind==="reference"?<>{btn("Replace reference","Replace reference",()=>openReference(true))}{btn("Copy reference","Copy reference",()=>void copy())}{btn("Inspect reference","Inspect reference",()=>{setInspect(true);setContext(null);})}{cmd("Remove reference","Remove reference",e=>e.chain().focus().deleteSelection().run())}</>:<>
        {btn("Cut","Cut",()=>void copy(true),false,!state.selected)}{btn("Copy","Copy",()=>void copy(),false,!state.selected)}{btn("Paste","Paste",()=>void paste())}{btn("Paste as plain text","Paste text",()=>void paste(true))}{cmd("Bold","Bold",e=>e.chain().focus().toggleBold().run(),state.bold)}{cmd("Italic","Italic",e=>e.chain().focus().toggleItalic().run(),state.italic)}{cmd("Underline","Underline",e=>e.chain().focus().toggleUnderline().run(),state.underline)}{btn("Text colour","Colour",()=>open("color"))}{btn("Highlight","Highlight",()=>open("highlight"))}{btn("Paragraph options","Paragraph",()=>open("paragraph"))}{btn("Insert link","Link",openLink)}{cmd("Clear formatting","Clear formatting",e=>e.chain().focus().unsetAllMarks().clearNodes().run())}</>}
      {btn("Close context menu","Close",()=>setContext(null))}
    </div>}
    <div className={styles.status}><small>{words?words.split(/\s+/).length:0} words · {words.length} characters</small>{error&&<small role="alert">{error}</small>}</div>
  </div>;
}
