import {Extension,Node,mergeAttributes} from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {TextStyle,Color,FontFamily,FontSize} from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import {TableKit} from "@tiptap/extension-table";
import type {PatchElement} from "../../lib/patch-notes-server";
import {cleanReference,safeArticleHref} from "../../lib/patch-rich-text";

const ParagraphOptions=Extension.create({
  name:"patchParagraphOptions",
  addGlobalAttributes(){return [
    {types:["paragraph","heading","tableCell","tableHeader"],attributes:{
      lineHeight:{default:null,parseHTML:e=>Number.parseFloat(e.style.lineHeight)||null,renderHTML:a=>a.lineHeight?{style:"line-height:"+a.lineHeight}:{}},
      spaceBefore:{default:null,parseHTML:e=>e.style.marginTop?Number.parseFloat(e.style.marginTop):null,renderHTML:a=>a.spaceBefore!==null?{style:"margin-block-start:"+a.spaceBefore+"px"}:{}},
      spaceAfter:{default:null,parseHTML:e=>e.style.marginBottom?Number.parseFloat(e.style.marginBottom):null,renderHTML:a=>a.spaceAfter!==null?{style:"margin-block-end:"+a.spaceAfter+"px"}:{}},
      indent:{default:null,parseHTML:e=>Number(e.dataset.indent)||null,renderHTML:a=>a.indent?{"data-indent":a.indent,style:"padding-inline-start:min("+a.indent*1.25+"em, 15vw)"}:{}}
    }},
    {types:["bulletList","orderedList"],attributes:{listStyle:{default:null,parseHTML:e=>e.style.listStyleType||null,renderHTML:a=>a.listStyle?{style:"list-style-type:"+a.listStyle}:{}}}}
  ];},
});
const Notice=Node.create({
  name:"notice",group:"block",content:"block+",defining:true,
  addAttributes(){return {notice:{default:"info",parseHTML:e=>e.getAttribute("data-notice")??"info",renderHTML:a=>({"data-notice":a.notice})}};},
  parseHTML(){return [{tag:"aside"}];},
  renderHTML({HTMLAttributes}){return ["aside",HTMLAttributes,0];},
});
function reference(elements:readonly PatchElement[]){return Node.create({
  name:"catalogueReference",inline:true,group:"inline",atom:true,selectable:true,
  addAttributes(){return {kind:{default:null,rendered:false},id:{default:null,rendered:false}};},
  parseHTML(){return [{tag:"span[data-reference-id]",getAttrs:node=>{if(typeof node==="string")return false;return cleanReference({kind:node.getAttribute("data-reference-kind"),id:node.getAttribute("data-reference-id")})??false;}}];},
  renderHTML({node,HTMLAttributes}){const {kind,id}=node.attrs;return ["span",mergeAttributes(HTMLAttributes,{"data-reference-kind":kind,"data-reference-id":id,contenteditable:"false"}),elements.find(e=>e.id===id&&e.kind===kind)?.name??id??"Reference"];},
  renderText({node}){return elements.find(e=>e.id===node.attrs.id&&e.kind===node.attrs.kind)?.name??node.attrs.id??"";},
});}
export function patchExtensions(elements:readonly PatchElement[]){
  return [StarterKit.configure({heading:{levels:[3,4,5]},codeBlock:false,link:{openOnClick:false,isAllowedUri:url=>!!safeArticleHref(url),HTMLAttributes:{rel:"noopener noreferrer"}}}),TextStyle,Color,FontFamily,FontSize,Highlight.configure({multicolor:true}),TextAlign.configure({types:["heading","paragraph","tableCell","tableHeader"]}),Subscript,Superscript,TableKit.configure({table:{resizable:false}}),ParagraphOptions,Notice,reference(elements)];
}
