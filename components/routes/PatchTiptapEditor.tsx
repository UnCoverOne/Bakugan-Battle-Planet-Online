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
import {anchorFor,anchorPoint,CommandItems,EditorPopover,PatchEditorToolbar,type EditorCommand,type EditorCommands,type MenuAnchor} from "./PatchRichToolbar";
import articleStyles from "../../app/(workspace)/updates/page.module.css";

const emptyElements=[] as const;
const colors=["#ffffff","#b8c2ce","#808080","#303030","#000000","#e94b4b","#f18c38","#f2cd45","#65b85a","#39b7bd","#4389e8","#9461c9","#e979af","#8c6245"];
const factions=[["Pyrus","#e60012"],["Aquos","#00aeef"],["Ventus","#58c76c"],["Aurelus","#d6a83f"],["Darkus","#9e64d7"],["Haos","#f3e7b8"]];
type Menu="style"|"family"|"size"|"alignment"|"more"|"paragraph"|"insert"|"link"|"reference"|"table"|"find"|"color"|"highlight"|"notice"|"symbols"|"inspect";
type Context={anchor:MenuAnchor;kind:"text"|"link"|"table"|"reference"|"bubble"};
type OpenMenu={kind:Menu;anchor:MenuAnchor};
const menuTitles:Record<Menu,string>={style:"Text style",family:"Font family",size:"Font size",alignment:"Alignment",more:"More formatting",paragraph:"Paragraph settings",insert:"Insert content",link:"Link",reference:"Catalogue reference",table:"Table",find:"Find and replace",color:"Text colour",highlight:"Highlight",notice:"Insert notice",symbols:"Special characters",inspect:"Catalogue reference"};
const familyNames:Record<string,string>={"":"Default font","sans-serif":"Sans-serif",serif:"Serif",monospace:"Monospace"};
const alignmentNames:Record<string,string>={left:"Align left",center:"Centre",right:"Align right",justify:"Justify"};

export function PatchTiptapEditor({value,onChange,elements=emptyElements,label="Article text",compact=false,disabled=false}:PatchRichEditorProps){
  const [menu,setMenu]=useState<OpenMenu|null>(null),[context,setContext]=useState<Context|null>(null),[expanded,setExpanded]=useState(false);
  const [url,setUrl]=useState(""),[linkText,setLinkText]=useState(""),[query,setQuery]=useState(""),[replace,setReplace]=useState(""),[rows,setRows]=useState(3),[cols,setCols]=useState(2),[color,setColor]=useState("#4389e8"),[error,setError]=useState("");
  const latest=useRef(onChange),last=useRef(JSON.stringify(value)),root=useRef<HTMLDivElement>(null),touch=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),replaceReference=useRef<number|null>(null);
  useEffect(()=>{latest.current=onChange;},[onChange,value]);
  const editor=useEditor({
    extensions:patchExtensions(elements),content:toTiptapDocument(value),immediatelyRender:false,autofocus:"end",editable:!disabled,
    editorProps:{attributes:{role:"textbox","aria-label":label,"aria-multiline":"true",class:styles.doc+" "+articleStyles.richTypography},
      handleDOMEvents:{contextmenu:(view,event)=>{if(!view.editable||touch.current||window.matchMedia("(pointer: coarse)").matches)return false;event.preventDefault();const pos=view.posAtCoords({left:event.clientX,top:event.clientY})?.pos;if(pos!==undefined&&(view.state.selection.empty||pos<view.state.selection.from||pos>view.state.selection.to))view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));const target=event.target as HTMLElement;const reference=target.closest("[data-reference-id]");if(reference){const at=view.posAtDOM(reference,0);const node=view.state.doc.nodeAt(at);if(node?.type.name==="catalogueReference")view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,at)));}setMenu(null);setContext({anchor:anchorPoint(event.clientX,event.clientY),kind:target.closest("[data-reference-id]")?"reference":target.closest("a")?"link":target.closest("td,th")?"table":"text"});return true;}}},
    onSelectionUpdate:({editor})=>{if(editor.state.selection.empty){setContext(null);return;}if(touch.current&&!menu&&editor.isFocused){const start=editor.view.coordsAtPos(editor.state.selection.from);setContext({anchor:anchorPoint(start.left,start.bottom),kind:editor.isActive("catalogueReference")?"reference":editor.isActive("table")?"table":editor.isActive("link")?"link":"text"});}},
    onUpdate:({editor})=>{try{const next=fromTiptapDocument(editor.getJSON());last.current=JSON.stringify(next);latest.current(next);setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid text.");}},
  });
  const state=useEditorState({editor,selector:({editor:e})=>e?{bold:e.isActive("bold"),italic:e.isActive("italic"),underline:e.isActive("underline"),strike:e.isActive("strike"),superscript:e.isActive("superscript"),subscript:e.isActive("subscript"),code:e.isActive("code"),bullet:e.isActive("bulletList"),numbered:e.isActive("orderedList"),quote:e.isActive("blockquote"),color:e.getAttributes("textStyle").color??"",highlight:e.getAttributes("highlight").color??"",style:e.isActive("heading",{level:3})?"3":e.isActive("heading",{level:4})?"4":e.isActive("heading",{level:5})?"5":"p",undo:e.can().undo(),redo:e.can().redo(),size:e.getAttributes("textStyle").fontSize??"",family:e.getAttributes("textStyle").fontFamily??"",align:(e.isActive("heading")?e.getAttributes("heading"):e.getAttributes("paragraph")).textAlign??"left",table:e.isActive("table"),link:e.isActive("link"),reference:e.isActive("catalogueReference"),selected:!e.state.selection.empty,paragraph:e.isActive("heading")?e.getAttributes("heading"):e.getAttributes("paragraph"),listStyle:e.getAttributes(e.isActive("orderedList")?"orderedList":"bulletList").listStyle??"",merge:e.can().mergeCells(),split:e.can().splitCell()}:null});
  useEffect(()=>{if(!editor)return;const next=JSON.stringify(value);if(next!==last.current){const current=JSON.stringify(fromTiptapDocument(editor.getJSON()));if(next!==current)editor.commands.setContent(toTiptapDocument(value),{emitUpdate:false});last.current=next;}},[editor,value]);
  useEffect(()=>{editor?.setEditable(!disabled);if(disabled){setMenu(null);setContext(null);}},[editor,disabled]);
  useEffect(()=>{
    if(!expanded)return;
    const previous=document.body.style.overflow;document.body.style.overflow="hidden";
    const node=root.current,v=window.visualViewport;
    const resize=()=>{node?.style.setProperty("--editor-viewport-height",(v?.height??window.innerHeight)+"px");node?.style.setProperty("--editor-viewport-top",(v?.offsetTop??0)+"px");node?.style.setProperty("--editor-viewport-left",(v?.offsetLeft??0)+"px");node?.style.setProperty("--editor-viewport-width",(v?.width??window.innerWidth)+"px");};
    resize();window.addEventListener("resize",resize);v?.addEventListener("resize",resize);v?.addEventListener("scroll",resize);
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!e.defaultPrevented)setExpanded(false);};window.addEventListener("keydown",key);
    return()=>{document.body.style.overflow=previous;window.removeEventListener("keydown",key);window.removeEventListener("resize",resize);v?.removeEventListener("resize",resize);v?.removeEventListener("scroll",resize);for(const name of ["height","top","left","width"])node?.style.removeProperty("--editor-viewport-"+name);};
  },[expanded]);
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
  if(!editor||!state)return <div role="status">Loading editor…</div>;
  const run=(action:(e:Editor)=>unknown,close=true)=>{if(disabled)return;action(editor);setContext(null);if(close)setMenu(null);};
  const open=(kind:Menu,trigger:HTMLElement)=>{
    if(disabled)return;
    const anchor=menu?.anchor??anchorFor(trigger);
    setContext(null);
    setMenu(menu?.kind===kind?null:{kind,anchor});
  };
  const openLink=(trigger:HTMLElement)=>{setUrl(editor.getAttributes("link").href??"");setLinkText(editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to," "));open("link",trigger);};
  const openReference=(trigger:HTMLElement,replaceCurrent=false)=>{replaceReference.current=replaceCurrent?editor.state.selection.from:null;setQuery("");open("reference",trigger);};
  const paragraphAttr=(key:string,v:number)=>{if(disabled)return;const chain=editor.chain().focus();for(const type of ["paragraph","heading","tableCell","tableHeader"])chain.updateAttributes(type,{[key]:v});chain.run();};
  const cmd=(label:string,icon:ReactNode,action:(e:Editor)=>unknown,active?:boolean,off=false,shortcut?:string):EditorCommand=>({label,icon,action:()=>run(action),active,disabled:disabled||off,shortcut});
  const direct=(label:string,icon:ReactNode,action:(trigger:HTMLElement)=>void,off=false):EditorCommand=>({label,icon,action,disabled:disabled||off});
  const menuCommand=(kind:Menu,label:string,icon:ReactNode,action?:(trigger:HTMLElement)=>void):EditorCommand=>({label,icon,action:action??(trigger=>open(kind,trigger)),expanded:menu?.kind===kind,disabled});
  const dropdown=(label:ReactNode)=><span className={styles.dropdown}>{label}<LucideIcon name="chevron-down" size={12}/></span>;
  const mark=(text:string,className?:string)=><span className={className}>{text}</span>;
  const glyph=(name:Parameters<typeof LucideIcon>[0]["name"])=><LucideIcon name={name} size={17}/>;
  const commands:EditorCommands={
    undo:cmd("Undo",glyph("undo-2"),e=>e.chain().focus().undo().run(),undefined,!state.undo,"Ctrl+Z"),
    redo:cmd("Redo",<span className={styles.mirror}>{glyph("undo-2")}</span>,e=>e.chain().focus().redo().run(),undefined,!state.redo,"Ctrl+Shift+Z"),
    style:{...menuCommand("style","Text style",dropdown(state.style==="p"?"Paragraph":"Heading "+(Number(state.style)-2))),menuValue:state.style==="p"?"Paragraph":"Heading "+(Number(state.style)-2)},
    family:{...menuCommand("family","Font family",dropdown(familyNames[state.family]??state.family)),menuValue:familyNames[state.family]??state.family},
    size:{...menuCommand("size","Font size",dropdown(state.size?String(state.size).replace("px",""):"Default")),menuValue:state.size||"Default"},
    bold:cmd("Bold",<b>B</b>,e=>e.chain().focus().toggleBold().run(),state.bold,false,"Ctrl+B"),
    italic:cmd("Italic",<i>I</i>,e=>e.chain().focus().toggleItalic().run(),state.italic,false,"Ctrl+I"),
    underline:cmd("Underline",<u>U</u>,e=>e.chain().focus().toggleUnderline().run(),state.underline,false,"Ctrl+U"),
    strike:cmd("Strikethrough",<s>S</s>,e=>e.chain().focus().toggleStrike().run(),state.strike),
    superscript:cmd("Superscript","x²",e=>e.chain().focus().toggleSuperscript().run(),state.superscript),
    subscript:cmd("Subscript","x₂",e=>e.chain().focus().toggleSubscript().run(),state.subscript),
    code:cmd("Inline code","</>",e=>e.chain().focus().toggleCode().run(),state.code),
    color:menuCommand("color","Text colour",<span className={styles.colourMark} style={{borderColor:state.color||"currentColor"}}>A</span>),
    highlight:menuCommand("highlight","Highlight",<span className={styles.highlightMark} style={{backgroundColor:state.highlight||"transparent"}}>▧</span>),
    clear:cmd("Clear formatting",mark("Tx"),e=>e.chain().focus().unsetAllMarks().clearNodes().run()),
    alignment:menuCommand("alignment","Alignment",dropdown(state.align==="center"?glyph("align-center"):state.align==="right"?<span className={styles.mirror}>{glyph("align-left")}</span>:state.align==="justify"?glyph("menu"):glyph("align-left"))),
    bullet:cmd("Bulleted list",glyph("list"),e=>e.chain().focus().toggleBulletList().run(),state.bullet),
    numbered:cmd("Numbered list",<span className={styles.numberedGlyph}>1.<i></i>2.<i></i></span>,e=>e.chain().focus().toggleOrderedList().run(),state.numbered),
    outdent:cmd("Decrease indent","⇤",e=>e.isActive("listItem")?e.chain().focus().liftListItem("listItem").run():paragraphAttr("indent",Math.max(0,(state.paragraph.indent??0)-1))),
    indent:cmd("Increase indent","⇥",e=>e.isActive("listItem")?e.chain().focus().sinkListItem("listItem").run():paragraphAttr("indent",Math.min(4,(state.paragraph.indent??0)+1))),
    paragraph:menuCommand("paragraph","Paragraph settings",glyph("sliders-horizontal")),
    link:menuCommand("link","Insert or edit link",glyph("link"),openLink),
    insert:menuCommand("insert","Insert content",dropdown(glyph("plus"))),
    table:menuCommand("table",state.table?"Table actions":"Insert table",glyph("layout-grid")),
    reference:menuCommand("reference","Insert catalogue reference",glyph("layers"),trigger=>openReference(trigger)),
    divider:cmd("Divider",glyph("minus"),e=>e.chain().focus().setHorizontalRule().run()),
    quote:cmd("Quote","❝",e=>e.chain().focus().toggleBlockquote().run(),state.quote),
    notice:menuCommand("notice","Insert notice",glyph("info")),
    symbols:menuCommand("symbols","Special characters","Ω"),
    find:menuCommand("find","Find and replace",glyph("search")),
    expand:direct(expanded?"Exit expanded editor":"Expand editor",glyph(expanded?"x":"maximize"),()=>{setContext(null);setMenu(null);setExpanded(!expanded);}),
    more:menuCommand("more","More formatting",glyph("ellipsis")),
    rowBefore:cmd("Insert row above","↑",e=>e.chain().focus().addRowBefore().run()),
    rowAfter:cmd("Insert row below","↓",e=>e.chain().focus().addRowAfter().run()),
    colBefore:cmd("Insert column left","←",e=>e.chain().focus().addColumnBefore().run()),
    colAfter:cmd("Insert column right","→",e=>e.chain().focus().addColumnAfter().run()),
    merge:cmd("Merge cells",glyph("layout-grid"),e=>e.chain().focus().mergeCells().run(),undefined,!state.merge),
    split:cmd("Split cell",glyph("layout-grid"),e=>e.chain().focus().splitCell().run(),undefined,!state.split),
    header:cmd("Toggle header row",glyph("layout-list"),e=>e.chain().focus().toggleHeaderRow().run()),
    deleteRow:cmd("Delete row",glyph("trash-2"),e=>e.chain().focus().deleteRow().run()),
    deleteCol:cmd("Delete column",glyph("trash-2"),e=>e.chain().focus().deleteColumn().run()),
    deleteTable:cmd("Delete table",glyph("trash-2"),e=>e.chain().focus().deleteTable().run()),
    cut:direct("Cut","✂",()=>void copy(true),!state.selected),
    copy:direct("Copy",glyph("copy"),()=>void copy(),!state.selected),
    paste:direct("Paste",glyph("files"),()=>void paste()),
    pastePlain:direct("Paste as plain text",glyph("file-text"),()=>void paste(true)),
    editLink:menuCommand("link","Edit link",glyph("link"),openLink),
    openLink:direct("Open link",glyph("arrow-up-right"),()=>{const href=safeArticleHref(editor.getAttributes("link").href);if(href)window.open(href,"_blank","noopener,noreferrer");setContext(null);}),
    copyLink:direct("Copy link address",glyph("copy"),()=>{const href=safeArticleHref(editor.getAttributes("link").href);if(href)void navigator.clipboard.writeText(href).catch(()=>setError("Use your device’s native clipboard shortcuts."));setContext(null);}),
    removeLink:cmd("Remove link",glyph("x"),e=>e.chain().focus().extendMarkRange("link").unsetLink().run()),
    replaceReference:menuCommand("reference","Replace reference",glyph("pencil"),trigger=>openReference(trigger,true)),
    copyReference:direct("Copy reference",glyph("copy"),()=>void copy()),
    inspectReference:menuCommand("inspect","Inspect reference",glyph("eye")),
    removeReference:cmd("Remove reference",glyph("trash-2"),e=>e.chain().focus().deleteSelection().run()),
  };
  const tableIds=["rowBefore","rowAfter","colBefore","colAfter","merge","split","header","deleteRow","deleteCol","deleteTable"];
  const insertIds=["link","table",...(elements.length?["reference"]:[]),"quote","notice","divider","symbols"];
  const items=(ids:readonly string[],labels=true)=><CommandItems commands={commands} ids={ids} labels={labels}/>;
  const option=(label:ReactNode,action:()=>void,selected=false,key?:string)=><button type="button" className={styles.option} key={key} aria-pressed={selected} onMouseDown={e=>e.preventDefault()} onClick={action}><span>{label}</span>{selected&&glyph("check")}</button>;
  const apply=(label:string,action:()=>void,off=false)=><button type="button" className={styles.apply} disabled={disabled||off} onMouseDown={event=>event.preventDefault()} onClick={action}>{label}</button>;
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
    if(disabled||!query)return;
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
  const changeColor=(c:string)=>{if(!/^#[0-9a-f]{6}$/i.test(c))return;run(e=>menu?.kind==="highlight"?e.chain().focus().setHighlight({color:c}).run():e.chain().focus().setColor(c).run());};
  const words=richPlainText(value).trim();
  const kind=menu?.kind;
  const showSelection=(mobile=false,allowCollapsed=false)=>{
    if(disabled||menu||editor.isDestroyed)return;
    const reference=editor.isActive("catalogueReference"),table=editor.isActive("table"),link=editor.isActive("link");
    if(editor.state.selection.empty&&!(mobile&&allowCollapsed&&(reference||table||link)))return;
    const {from,to}=editor.state.selection;
    const start=editor.view.coordsAtPos(from),end=editor.view.coordsAtPos(to);
    if(mobile)setContext({anchor:anchorPoint(start.left,start.bottom),kind:reference?"reference":table?"table":link?"link":"text"});
    else if(!reference&&!table&&!link&&editor.state.selection instanceof TextSelection)setContext({anchor:{rect:new DOMRect(Math.min(start.left,end.left),Math.min(start.top,end.top),Math.abs(start.left-end.left),Math.max(start.bottom,end.bottom)-Math.min(start.top,end.top))},kind:"bubble"});
  };
  return <div ref={root} data-patch-editor-surface="" className={styles.editor+(expanded?" "+styles.expanded:"")} data-editor-compact={compact||undefined}
    onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="f"){event.preventDefault();const trigger=root.current?.querySelector<HTMLElement>('[data-editor-command="find"]');if(trigger)open("find",trigger);}}}>
    <PatchEditorToolbar commands={commands} compact={compact} table={state.table}/>
    <div className={styles.canvas} onPointerDown={e=>{touch.current=e.pointerType==="touch";if(context?.kind==="bubble")setContext(null);}}
      onMouseUp={e=>{if(e.button===0&&!touch.current)requestAnimationFrame(()=>showSelection());}}
      onTouchStart={()=>{touch.current=true;if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>showSelection(true,true),650);}}
      onTouchMove={()=>{if(timer.current)clearTimeout(timer.current);}}
      onTouchEnd={()=>{if(timer.current)clearTimeout(timer.current);if(touch.current)requestAnimationFrame(()=>showSelection(true));}}>
      <EditorContent editor={editor}/>
    </div>
    {menu&&root.current&&<EditorPopover key={kind} owner={root.current} anchor={menu.anchor} title={menuTitles[menu.kind]} onClose={()=>setMenu(null)}>
      <div className={styles.menuBody}>
      {kind==="style"&&["p","3","4","5"].map((style,i)=>option(<span className={styles.headingOption} style={{fontSize:i?22-i*2:14,fontWeight:i?700:400}}>{i?"Heading "+i:"Paragraph"}</span>,()=>run(e=>style==="p"?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(style) as 3|4|5}).run()),state.style===style,style))}
      {kind==="family"&&Object.entries(familyNames).map(([v,name])=>option(<span style={{fontFamily:v||undefined}}>{name}</span>,()=>run(e=>v?e.chain().focus().setFontFamily(v).run():e.chain().focus().unsetFontFamily().run()),state.family===v,v))}
      {kind==="size"&&["",...[12,14,15,16,18,20,24,28,32].map(n=>n+"px")].map(v=>option(v||"Default",()=>run(e=>v?e.chain().focus().setFontSize(v).run():e.chain().focus().unsetFontSize().run()),state.size===v,v))}
      {kind==="alignment"&&Object.entries(alignmentNames).map(([v,name])=>option(name,()=>run(e=>e.chain().focus().setTextAlign(v).run()),state.align===v,v))}
      {kind==="insert"&&items(insertIds)}
      {kind==="more"&&<><div className={styles.menuSection}>Typography</div>{items(["style","family","size","strike","color","highlight","superscript","subscript","code","clear"])}<div className={styles.menuSection}>Paragraph</div>{items(["alignment","bullet","numbered","outdent","indent","paragraph"])}{state.table&&items(["table"])}<div className={styles.menuSection}>Document</div>{items(["insert","find","expand"])}</>}
      {kind==="paragraph"&&<>
        {items(["alignment","bullet","numbered","outdent","indent"])}
        {(state.bullet||state.numbered)&&<label className={styles.field}>List style<select data-select-compact="" value={state.listStyle} onChange={event=>{const style=event.target.value;run(e=>e.chain().focus().updateAttributes(state.numbered?"orderedList":"bulletList",{listStyle:style}).run(),false);}}><option value="">Default</option>{(state.numbered?["decimal","lower-alpha","upper-alpha","lower-roman","upper-roman"]:["disc","circle","square"]).map(v=><option key={v}>{v}</option>)}</select></label>}
        {(["lineHeight","spaceBefore","spaceAfter"] as const).map(key=><label key={key} className={styles.field}>{key==="lineHeight"?"Line spacing":key==="spaceBefore"?"Space before":"Space after"}<select data-select-compact="" value={state.paragraph[key]??(key==="lineHeight"?1.5:0)} onChange={event=>paragraphAttr(key,Number(event.target.value))}>{(key==="lineHeight"?[1,1.15,1.5,2]:[0,4,8,12,16,24,32]).map(n=><option key={n} value={n}>{n}{key==="lineHeight"?"":" px"}</option>)}</select></label>)}
      </>}
      {kind==="link"&&<><label className={styles.field}>Link address<input data-menu-autofocus="" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>{editor.state.selection.empty&&!state.link&&<label className={styles.field}>Display text<input value={linkText} onChange={e=>setLinkText(e.target.value)}/></label>}{apply("Apply link",()=>{const href=safeArticleHref(url);if(!href){setError("Enter a valid HTTP(S) or internal URL.");return;}run(e=>{if(e.state.selection.empty&&!state.link)e.chain().focus().insertContent({type:"text",text:linkText||href,marks:[{type:"link",attrs:{href}}]}).run();else e.chain().focus().extendMarkRange("link").setLink({href}).run();});setError("");})}{state.link&&items(["removeLink"])}</>}
      {kind==="reference"&&<><input data-menu-autofocus="" aria-label="Find catalogue element" placeholder="Search catalogue…" value={query} onChange={e=>setQuery(e.target.value)}/><div className={styles.results}>{elements.filter(e=>(e.name+" "+e.id).toLowerCase().includes(query.toLowerCase())).slice(0,20).map(e=><button type="button" className={styles.option} key={e.kind+e.id} onMouseDown={event=>event.preventDefault()} onClick={()=>{const ref=cleanReference(e);if(!ref)return;run(editor=>{const chain=editor.chain().focus();if(replaceReference.current!==null){const pos=replaceReference.current;const node=editor.state.doc.nodeAt(pos);if(node?.type.name==="catalogueReference")chain.deleteRange({from:pos,to:pos+node.nodeSize});}chain.insertContent([{type:"catalogueReference",attrs:ref},{type:"text",text:" "}]).run();});}}>{e.name} · {e.id}</button>)}</div></>}
      {kind==="table"&&(state.table?items(tableIds):<><div className={styles.tablePicker} aria-label="Choose table size">{Array.from({length:48},(_,i)=>{const r=Math.floor(i/8)+1,c=i%8+1;return <button key={i} type="button" aria-label={c+" columns, "+r+" rows"} aria-pressed={r<=rows&&c<=cols} onMouseDown={e=>e.preventDefault()} onClick={()=>{setRows(r);setCols(c);}}/>;})}</div><p className={styles.tableSize}>{cols} × {rows}</p><label className={styles.field}>Columns<input type="number" min={1} max={12} value={cols} onChange={e=>setCols(Math.max(1,Math.min(12,Number(e.target.value)||1)))}/></label><label className={styles.field}>Rows<input type="number" min={1} max={30} value={rows} onChange={e=>setRows(Math.max(1,Math.min(30,Number(e.target.value)||1)))}/></label>{apply("Insert table",()=>run(e=>e.chain().focus().insertTable({rows,cols,withHeaderRow:true}).run()))}</>)}
      {(kind==="color"||kind==="highlight")&&<><div className={styles.palette}>{[...colors.map(c=>[c,c]),...factions].map(([name,c],i)=><button key={i} type="button" title={name} aria-label={name} aria-pressed={(kind==="color"?state.color:state.highlight)===c} style={{backgroundColor:c}} onMouseDown={e=>e.preventDefault()} onClick={()=>changeColor(c)}/>)}</div><label className={styles.field}>Custom colour<input type="color" aria-label="Custom colour" value={color} onChange={e=>setColor(e.target.value)}/></label>{apply("Apply colour",()=>changeColor(color))}{option("Default",()=>run(e=>kind==="highlight"?e.chain().focus().unsetHighlight().run():e.chain().focus().unsetColor().run()))}</>}
      {kind==="notice"&&["info","success","warning","important"].map(v=>option(v[0].toUpperCase()+v.slice(1),()=>run(e=>e.chain().focus().insertContent({type:"notice",attrs:{notice:v},content:[{type:"paragraph",content:[{type:"text",text:"Notice"}]}]}).run()),false,v))}
      {kind==="symbols"&&<div className={styles.symbols}>{["→","←","↔","±","×","÷","≥","≤","•","—","©","™"].map(v=><button type="button" key={v} className={styles.option} onMouseDown={e=>e.preventDefault()} onClick={()=>run(e=>e.chain().focus().insertContent(v).run())}>{v}</button>)}</div>}
      {kind==="find"&&<><input data-menu-autofocus="" aria-label="Find text" placeholder="Find…" value={query} onChange={e=>setQuery(e.target.value)}/><input aria-label="Replace with" placeholder="Replace with…" value={replace} onChange={e=>setReplace(e.target.value)}/>{apply("Find next",()=>findReplace(),!query)}{apply("Replace all",()=>findReplace(true),!query)}</>}
      {kind==="inspect"&&state.reference&&(()=>{const ref=cleanReference(editor.getAttributes("catalogueReference"));return ref?<PatchCatalogueReference reference={ref} preview/>:null;})()}
      {error&&<small role="alert" className={styles.menuError}>{error}</small>}
      </div>
    </EditorPopover>}
    {context&&root.current&&!menu&&<EditorPopover key={context.kind} owner={root.current} anchor={context.anchor} kind={context.kind==="bubble"?"bubble":"context"} title="Contextual editing actions" focus={context.kind!=="bubble"&&!touch.current} onClose={()=>setContext(null)}>
      {context.kind==="bubble"?items(["bold","italic","underline","color","highlight","link","more"],false):<div className={styles.menuBody}>{context.kind==="table"?items(tableIds):context.kind==="link"?items(["editLink","openLink","copyLink","removeLink"]):context.kind==="reference"?items(["replaceReference","copyReference","inspectReference","removeReference"]):<>{items(["cut","copy","paste","pastePlain"])}<div className={styles.menuSection}>Formatting</div>{items(["bold","italic","underline","color","highlight","paragraph","link","clear"])}</>}</div>}
    </EditorPopover>}
    <div className={styles.status}><small>{words?words.split(/\s+/).length:0} words · {words.length} characters</small>{error&&!menu&&<small role="alert">{error}</small>}</div>
  </div>;
}
