import type {ArticleComparison} from "./patch-rich-text";
import {numericPatchComparison} from "./patch-notes-presentation";

const statDefinitions = [
  { title:"B-Power", token:"[B]", names:["b","bpower","bp","power"], suffix:/\s*(?:B(?:-?Power)?|\[B\])$/i },
  { title:"Damage", token:"[Damage Rating]", names:["d","damage","damagerating","damagepower"], suffix:/\s*(?:D(?:amage(?:\s+Rating)?)?|\[(?:D|Damage(?: Rating)?)\])$/i },
  { title:"Energy cost", token:"[Energy]", names:["energy","energycost","cost"], suffix:/\s*(?:Energy|\[Energy\])$/i },
] as const;
const statNumber=/^[+-]?\d+(?:\.\d+)?$/;
const normalizedStatName=(value:string)=>value.toLowerCase().replace(/[^a-z]/g,"");

/** Preserve explicit rich text and images. Numeric legacy text and short
 * explicit values can share the compact transition renderer. Values with a
 * recognized unit use the game's native symbol once, beside the stat label. */
export function articleValueComparison(comparison:ArticleComparison) {
  if(comparison.mode==="image"||comparison.beforeRich!==undefined||comparison.afterRich!==undefined)return null;
  const beforeRaw=comparison.before.trim(),afterRaw=comparison.after.trim();
  if(!beforeRaw||!afterRaw||/[\r\n]/.test(beforeRaw+afterRaw))return null;
  const numeric=numericPatchComparison(beforeRaw,afterRaw);
  const title=comparison.title.trim()||numeric?.label||"";
  const named=statDefinitions.find(stat=>stat.names.some(name=>name===normalizedStatName(title)));
  const strip=(value:string,stat:typeof statDefinitions[number])=>value.replace(stat.suffix,"").trim();
  const byUnit=statDefinitions.find(stat=>stat.suffix.test(beforeRaw)&&stat.suffix.test(afterRaw)&&statNumber.test(strip(beforeRaw,stat))&&statNumber.test(strip(afterRaw,stat)));
  const stat=named??byUnit;
  if(stat){
    const before=strip(numeric?.label?numeric.before:beforeRaw,stat),after=strip(numeric?.label?numeric.after:afterRaw,stat);
    if(statNumber.test(before)&&statNumber.test(after)&&before.length<=32&&after.length<=32)
      return {title:named||!title?stat.title:title,before,after,token:stat.token};
  }
  const before=numeric?.before??beforeRaw,after=numeric?.after??afterRaw;
  if(before.length>32||after.length>32||comparison.mode!=="value"&&!numeric)return null;
  return {title:comparison.title&&numeric?.label&&normalizedStatName(comparison.title)!==normalizedStatName(numeric.label)?comparison.title+" · "+numeric.label:title,before,after,token:undefined};
}

/** Separate scalar transitions from text/image comparisons so the identity
 * header can contain the changed stats. Keep original indices for image IDs. */
export function partitionArticleComparisons(comparisons:readonly ArticleComparison[]) {
  const values:{comparison:ArticleComparison;index:number}[]=[];
  const details:{comparison:ArticleComparison;index:number}[]=[];
  comparisons.forEach((comparison,index)=>(articleValueComparison(comparison)?values:details).push({comparison,index}));
  return {values,details};
}
