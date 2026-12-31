"use client";
import {useState,type DragEvent} from "react";
import type {PatchChange,PatchElement,PatchImage} from "../../lib/patch-notes-server";
import {paragraph,richPlainText,type ArticleComparison,type CatalogueReference} from "../../lib/patch-rich-text";
import {emptyImage,newComparison} from "../../lib/patch-editor-model";
import {OriginalImage} from "../media/OriginalImage";
import {GameEffectText} from "../cards/GameEffectText";
import {PatchRichEditor} from "./PatchRichEditor";
import styles from "./AdminPatchEditor.module.css";

export const modernBlocks=[{value:"richText",label:"Rich text"},{value:"media",label:"Media"},{value:"compare",label:"Comparison"},{value:"references",label:"Catalogue references"},{value:"catalogueChange",label:"Catalogue change"}] as const;
export type MediaUpload=(files:File[],index:number,comparison?:number)=>Promise<void>;
function reorder<T>(items:T[],i:number,j:number):T[]{const result=[...items];if(j<0||j>=result.length)return items;result.splice(j,0,...result.splice(i,1));return result;}
function ImageEditor({image,onChange,onReplace,onRemove}:{image:PatchImage;onChange:(p:Partial<PatchImage>)=>void;onReplace:(file:File)=>void;onRemove?:()=>void}){
  return <div className={styles.mediaItem}>{image.src&&<OriginalImage src={image.src} alt={image.alt}/>}
    <label>{image.src?"Replace":"Upload"} image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)onReplace(f);}}/></label>
    <label>Alternative text<input data-bb-control="field" maxLength={250} value={image.alt} onChange={e=>onChange({alt:e.target.value})}/></label>
    <label>Caption<input data-bb-control="field" maxLength={250} value={image.caption} onChange={e=>onChange({caption:e.target.value})}/></label>
    {onRemove&&<button data-bb-control="button" type="button" onClick={onRemove}>Remove image</button>}
  </div>;
}
function References({references,elements,onChange,single=false}:{references:CatalogueReference[];elements:PatchElement[];onChange:(r:CatalogueReference[])=>void;single?:boolean}){
  const [query,setQuery]=useState(""),[kind,setKind]=useState("all");
  const matches=elements.filter(e=>(kind==="all"||e.kind===kind)&&(e.name+" "+e.id).toLowerCase().includes(query.toLowerCase())).slice(0,30);
  return <div className={styles.referencePicker}>
    <div className={styles.two}><input data-bb-control="field" aria-label="Search catalogue" placeholder="Search catalogue…" value={query} onChange={e=>setQuery(e.target.value)}/><select data-bb-control="field" aria-label="Catalogue type" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">All elements</option><option value="card">Cards</option><option value="bakugan">Bakugan</option><option value="core">BakuCores</option></select></div>
    <div className={styles.catalogResults}>{matches.map(e=>{const selected=references.some(r=>r.id===e.id&&r.kind===e.kind);return <button data-bb-control="button" type="button" key={e.kind+e.id} aria-pressed={selected} disabled={!selected&&!single&&references.length>=200} onClick={()=>onChange(selected?references.filter(r=>r.id!==e.id||r.kind!==e.kind):single?[{id:e.id,kind:e.kind}]:[...references,{id:e.id,kind:e.kind}])}>{e.art&&<OriginalImage src={e.art} alt="" loading="lazy"/>}<span>{e.name}<small>{e.id}</small></span><strong>{selected?"✓":"+"}</strong></button>;})}</div>
    <div className={styles.selectedReferences}>{references.map((ref,i)=><div key={ref.kind+ref.id}><span>{elements.find(e=>e.id===ref.id&&e.kind===ref.kind)?.name??ref.id} · {ref.id}</span><button data-bb-control="button" type="button" aria-label="Move reference up" disabled={!i} onClick={()=>onChange(reorder(references,i,i-1))}>↑</button><button data-bb-control="button" type="button" aria-label="Move reference down" disabled={i===references.length-1} onClick={()=>onChange(reorder(references,i,i+1))}>↓</button><button data-bb-control="button" type="button" aria-label="Remove reference" onClick={()=>onChange(references.filter((_,j)=>j!==i))}>×</button></div>)}</div>
  </div>;
}
function ComparisonEditor({value,onChange,upload,effect,reference,catalogue=false}:{value:ArticleComparison;onChange:(c:ArticleComparison)=>void;upload:(file:File,index:number)=>void;effect?:string;reference?:CatalogueReference;catalogue?:boolean}){
  const [revisions,setRevisions]=useState<{revision:number}[]|null>(null),[revisionError,setRevisionError]=useState("");
  async function loadRevisions(){if(!reference)return;try{const res=await fetch("/api/admin/patch-notes?card="+encodeURIComponent(reference.id));const data=await res.json() as {revisions?:{revision:number}[];error?:string};if(!res.ok)throw Error(data.error||"Unable to load card revisions.");setRevisions(data.revisions??[]);}catch(e){setRevisionError(e instanceof Error?e.message:"Unable to load revisions.");}}
  async function loadEffect(side:"before"|"after",revision:string){if(!reference||!revision)return;try{const res=await fetch("/api/admin/patch-notes?card="+encodeURIComponent(reference.id)+"&cardRevision="+encodeURIComponent(revision));const data=await res.json() as {effect?:string;error?:string};if(!res.ok||typeof data.effect!=="string")throw Error(data.error||"Unable to load ability text.");change({[side]:data.effect,...(value[side+"Rich" as "beforeRich"|"afterRich"]?{[side+"Rich"]:[paragraph(data.effect)]}:{})});}catch(e){setRevisionError(e instanceof Error?e.message:"Unable to load revision.");}}
  const change=(p:Partial<ArticleComparison>)=>onChange({...value,...p});
  const formatted=value.beforeRich!==undefined||value.afterRich!==undefined;
  const setText=(side:"before"|"after",text:string)=>change({[side]:text,...(formatted?{[side+"Rich"]:[paragraph(text)]}:{})});
  return <div className={styles.comparisonEditor}>
    <div className={styles.two}><label>Comparison title<input data-bb-control="field" value={value.title} maxLength={160} onChange={e=>change({title:e.target.value})}/></label><label>Presentation<select data-bb-control="field" value={value.mode} onChange={e=>{const mode=e.target.value as ArticleComparison["mode"];change({mode,beforeRich:mode==="text"?value.beforeRich:undefined,afterRich:mode==="text"?value.afterRich:undefined,images:mode==="image"?value.images??[emptyImage(),emptyImage()]:undefined});}}><option value="text">Ability / text</option><option value="value">Numerical value</option><option value="image">Images</option></select></label></div>
    {value.mode==="text"&&<label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={formatted} onChange={e=>change(e.target.checked?{beforeRich:[paragraph(value.before)],afterRich:[paragraph(value.after)],highlight:false}:{beforeRich:undefined,afterRich:undefined})}/> Format comparison text</label>}
    {value.mode==="text"&&reference&&reference.kind!=="core"&&<div className={styles.inlineTools}><button data-bb-control="button" type="button" onClick={()=>void loadRevisions()}>Load saved card revisions</button>{revisions?.length===0&&<small>No saved revisions.</small>}{revisionError&&<small role="alert">{revisionError}</small>}</div>}
    <div className={styles.two}>{(["before","after"] as const).map((side,i)=><div key={side} className={styles.comparisonField}><label>Column label<input data-bb-control="field" maxLength={80} value={value[side+"Label" as "beforeLabel"|"afterLabel"]} onChange={e=>change({[side+"Label"]:e.target.value})}/></label>
      {value.mode==="image"?<ImageEditor image={value.images?.[i]??emptyImage()} onChange={p=>change({images:[0,1].map(j=>j===i?{...(value.images?.[j]??emptyImage()),...p}:value.images?.[j]??emptyImage())})} onReplace={file=>upload(file,i)}/>:<>{formatted&&value.mode==="text"?<PatchRichEditor compact label={side==="before"?"Before text":"After text"} value={value[side+"Rich" as "beforeRich"|"afterRich"]??[paragraph(value[side])]} onChange={nodes=>change({[side+"Rich"]:nodes,[side]:richPlainText(nodes)})}/>:<label>{side==="before"?"Before":"After"}<textarea data-bb-control="field" rows={value.mode==="value"?2:4} maxLength={4000} value={value[side]} onChange={e=>setText(side,e.target.value)}/></label>}{effect!==undefined&&<button data-bb-control="button" type="button" onClick={()=>setText(side,effect)}>Use current ability text</button>}{value.mode==="text"&&!!revisions?.length&&<select data-bb-control="field" aria-label={"Import "+side+" revision"} value="" onChange={e=>void loadEffect(side,e.target.value)}><option value="">Import saved revision…</option>{revisions.map(r=><option key={r.revision} value={r.revision}>Revision {r.revision}</option>)}</select>}<div className={styles.symbolPreview}><GameEffectText text={value[side]}/></div></>}
    </div>)}</div>
    {!catalogue&&value.mode==="text"&&!formatted&&<label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={value.highlight} onChange={e=>change({highlight:e.target.checked})}/> Highlight differences</label>}
  </div>;
}
export function PatchModernBlock({block,edit,upload,elements,busy}:{block:PatchChange;edit:(fields:Partial<PatchChange>)=>void;upload:MediaUpload;elements:PatchElement[];busy:boolean}){
  const [drag,setDrag]=useState<number|null>(null);
  const images=block.images??[],references=block.references??[],comparisons=block.comparisons??[];
  function add(files:File[]){if(!busy&&files.length)void upload(files.slice(0,24-images.length),images.length);}
  function drop(event:DragEvent){event.preventDefault();if(!busy)add(Array.from(event.dataTransfer.files));}
  const description=<PatchRichEditor label={block.type==="richText"?"Section text":"Description"} value={block.rich??[]} onChange={rich=>edit({rich})} elements={elements} disabled={busy}/>;
  if(block.type==="richText")return description;
  if(block.type==="media")return <div className={styles.media}>
    <div className={styles.two}><label>Maximum columns<select data-bb-control="field" value={block.columns??0} onChange={e=>edit({columns:Number(e.target.value)})}>{[0,1,2,3,4].map(n=><option key={n} value={n}>{n||"Auto"}</option>)}</select></label><label>Thumbnail proportions<select data-bb-control="field" value={block.uniform?"uniform":"original"} onChange={e=>edit({uniform:e.target.value==="uniform"})}><option value="original">Original</option><option value="uniform">Uniform 16:9</option></select></label></div>
    <div className={styles.mediaGrid}>{images.map((image,i)=><div key={i} draggable={!busy} onDragStart={e=>{setDrag(i);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(i));}} onDragOver={e=>e.preventDefault()} onDrop={e=>{if(drag!==null){e.preventDefault();e.stopPropagation();edit({images:reorder(images,drag,i)});setDrag(null);}}} onDragEnd={()=>setDrag(null)}>
      <div className={styles.inlineTools}><button data-bb-control="button" type="button" disabled={!i||busy} onClick={()=>edit({images:reorder(images,i,i-1)})}>↑</button><button data-bb-control="button" type="button" disabled={i===images.length-1||busy} onClick={()=>edit({images:reorder(images,i,i+1)})}>↓</button></div>
      <ImageEditor image={image} onChange={p=>edit({images:images.map((x,j)=>i===j?{...x,...p}:x)})} onReplace={file=>void upload([file],i)} onRemove={()=>edit({images:images.filter((_,j)=>i!==j)})}/>
    </div>)}</div>
    <div className={styles.dropzone} onDragOver={e=>e.preventDefault()} onDrop={drop} onPaste={e=>{const files=Array.from(e.clipboardData.files);if(files.length){e.preventDefault();add(files);}}} tabIndex={0}><label>Add images · drop or paste files<input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy||images.length>=24} onChange={e=>{add(Array.from(e.target.files??[]));e.target.value="";}}/></label></div>
    <label>Gallery caption<input data-bb-control="field" maxLength={1000} value={block.galleryCaption??""} onChange={e=>edit({galleryCaption:e.target.value})}/></label>
  </div>;
  if(block.type==="references")return <><References references={references} elements={elements} onChange={references=>edit({references})}/><label>Presentation<select data-bb-control="field" value={block.presentation??"list"} onChange={e=>edit({presentation:e.target.value as PatchChange["presentation"]})}><option value="inline">Inline</option><option value="list">Text list</option><option value="artwork">Artwork gallery</option></select></label></>;
  const catalogue=block.type==="catalogueChange";
  return <>
    {catalogue&&<><References references={references} elements={elements} onChange={references=>edit({references})} single/><label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={block.showArt!==false} onChange={e=>edit({showArt:e.target.checked})}/> Show artwork</label><label>Classification<select data-bb-control="field" value={block.showClassification?block.classification:"none"} onChange={e=>edit({showClassification:e.target.value!=="none",classification:e.target.value==="none"?"adjustment":e.target.value as PatchChange["classification"]})}>{["none","fix","buff","nerf","adjustment","new"].map(c=><option key={c} value={c}>{c==="fix"?"Correction":c.charAt(0).toUpperCase()+c.slice(1)}</option>)}</select></label></>}
    {catalogue&&<label>Change title (optional)<input data-bb-control="field" maxLength={160} value={block.title} onChange={e=>edit({title:e.target.value})}/></label>}
    {description}
    {comparisons.map((c,i)=><div key={i}><ComparisonEditor key={references[0]?.id??"comparison"} value={c} catalogue={catalogue} reference={catalogue?references[0]:undefined} effect={catalogue?elements.find(e=>e.id===references[0]?.id)?.effect:undefined} onChange={value=>edit({comparisons:comparisons.map((x,j)=>j===i?value:x)})} upload={(file,index)=>void upload([file],index,i)}/><div className={styles.inlineTools}><button data-bb-control="button" type="button" disabled={!i} onClick={()=>edit({comparisons:reorder(comparisons,i,i-1)})}>↑</button><button data-bb-control="button" type="button" disabled={i===comparisons.length-1} onClick={()=>edit({comparisons:reorder(comparisons,i,i+1)})}>↓</button><button data-bb-control="button" type="button" onClick={()=>edit({comparisons:comparisons.filter((_,j)=>j!==i)})}>Remove comparison</button></div></div>)}
    <button data-bb-control="button" type="button" disabled={comparisons.length>=20} onClick={()=>edit({comparisons:[...comparisons,newComparison()]})}>+ Add comparison</button>
  </>;
}
