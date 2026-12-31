import type {PatchChange} from "./patch-notes-server";
import {richPlainText,type ArticleComparison} from "./patch-rich-text";
import {numericPatchComparison} from "./patch-notes-presentation";

/** A plain, short value can be displayed as a transition, including old
 * articles that stored a numerical correction as an ability comparison.
 * Authored rich text and long values always retain the comparison columns. */
export function articleValueComparison(comparison:ArticleComparison) {
  if(comparison.mode==="image"||comparison.beforeRich!==undefined||comparison.afterRich!==undefined)return null;
  const numeric=numericPatchComparison(comparison.before,comparison.after);
  const before=numeric?.before??comparison.before.trim(),after=numeric?.after??comparison.after.trim();
  if(!before||!after||before.length>32||after.length>32||/[\r\n]/.test(before+after))return null;
  if(comparison.mode!=="value"&&!numeric)return null;
  const unit=numeric?.before.match(/\s(B|D)$/i)?.[1]?.toUpperCase();
  const title=comparison.title&&numeric?.label&&comparison.title.toLowerCase()!==numeric.label.toLowerCase()?comparison.title+" · "+numeric.label:comparison.title||numeric?.label;
  return {title:title||(unit==="B"?"B-Power":unit==="D"?"Damage":""),before,after};
}
export function isNumericalCatalogueChange(change:PatchChange) {
  return change.type==="catalogueChange"&&!!change.comparisons?.length&&change.comparisons.every(c=>!!articleValueComparison(c));
}
export function canGroupCatalogueChange(change:PatchChange) {
  return isNumericalCatalogueChange(change)&&change.references?.length===1&&(change.comparisons?.length??0)<=4
    &&(change.title?.length??0)<=100&&richPlainText(change.rich??[]).length<=180
    &&(change.rich??[]).every(n=>n.tag==="p");
}
export type ArticleChangeGroup={layout:"single"|"grid";entries:{change:PatchChange;index:number}[]};
/** Only group adjacent, compact entries. Retain the original change indices
 * so image-viewer groups and article anchors remain stable. */
export function groupArticleChanges(changes:readonly PatchChange[]):ArticleChangeGroup[] {
  const groups:ArticleChangeGroup[]=[];
  let run:ArticleChangeGroup["entries"]=[];
  const flush=()=>{if(run.length)groups.push({layout:run.length>1?"grid":"single",entries:run});run=[];};
  changes.forEach((change,index)=>{
    if(canGroupCatalogueChange(change))run.push({change,index});
    else{flush();groups.push({layout:"single",entries:[{change,index}]});}
  });
  flush();
  return groups;
}
