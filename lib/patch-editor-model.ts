import type { ManagedPatch, PatchChange } from "./patch-notes-server";
import { legacyInline, paragraph, textNode, type ArticleComparison, type RichNode } from "./patch-rich-text";
export const newComparison=(mode:ArticleComparison["mode"]="text"):ArticleComparison=>({title:"",mode,before:"",after:"",beforeLabel:"Before",afterLabel:"After",highlight:true,...(mode==="image"?{images:[emptyImage(),emptyImage()]}:{})});
export const emptyImage=()=>({src:"",alt:"",caption:""});
export function makeArticleBlock(type:PatchChange["type"]):PatchChange {
  return {id:crypto.randomUUID(),type,title:"",elementId:"",before:"",after:"",explanation:"",classification:"adjustment",
    ...(type==="richText"?{rich:[]} : type==="media"?{images:[],columns:0,uniform:false}:type==="compare"?{comparisons:[newComparison()]}:
       {references:[],presentation:"list",showArt:true,showClassification:false,rich:[]})};
}
export function upgradeArticle(article:ManagedPatch):ManagedPatch {
  if(article.format===2)return article;
  return {...article,format:2,summaryRich:article.summary?[paragraph(article.summary)]:[],
    sections:article.sections.map(section=>({...section,changes:section.changes.map((c):PatchChange=>{
      if(c.type==="image")return {...c,type:"media",columns:1};
      if(c.type==="comparison")return {...c,type:"compare",images:undefined,comparisons:[{...newComparison("image"),images:c.images}]};
      if(c.type==="textComparison")return {...c,type:"compare",comparisons:[{...newComparison(),title:c.title,before:c.before||"—",after:c.after||"—",highlight:false}]};
      if((c.type==="card"||c.type==="bakugan"||c.type==="core") && c.elementId)return {...c,type:"catalogueChange",references:c.elementId?[{kind:c.type,id:c.elementId}]:[],showArt:true,showClassification:true,rich:c.explanation?[paragraph(c.explanation)]:[],comparisons:c.before||c.after?[{...newComparison(),before:c.before||"—",after:c.after||"—",highlight:false}]:[]};
      const rich:RichNode[]=[];
      if(c.type==="heading")rich.push({tag:"h3",children:[textNode(c.title)]});
      else if(c.type==="list")rich.push({tag:"ul",children:c.explanation.split("\n").filter(Boolean).map(t=>({tag:"li",children:legacyInline(t)}))});
      else if(c.type==="paragraph"||c.type==="notice")rich.push({tag:c.type==="notice"?"aside":"p",children:legacyInline(c.explanation)});
      else {
        if(c.before||c.after)return {...c,type:"compare",rich:c.explanation?[paragraph(c.explanation)]:[],comparisons:[{...newComparison(),title:c.title,before:c.before||"—",after:c.after||"—",highlight:false}]};
        if(c.title)rich.push(c.explanation?{tag:"h3",children:[textNode(c.title)]}:{tag:"ul",children:[{tag:"li",children:[textNode(c.title)]}]});
        if(c.explanation)rich.push(paragraph(c.explanation));
      }
      return {...c,type:"richText",rich};
    }).reduce<PatchChange[]>((blocks,c)=>{const prev=blocks.at(-1);if(prev?.type==="richText"&&c.type==="richText"&&JSON.stringify(prev.rich??[]).length+JSON.stringify(c.rich??[]).length<25000){prev.rich=[...(prev.rich??[]),...(c.rich??[])];}else blocks.push(c);return blocks;},[])})),
  };
}

/** A draft acknowledgement advances the write token without replacing local
 * content, including text or formatting entered while the request was pending. */
export function acknowledgeDraftSave(current: ManagedPatch, saved: ManagedPatch): ManagedPatch {
  return { ...current, articleId: saved.articleId, revision: saved.revision,
    status: saved.status, hasLive: saved.hasLive, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
}
