"use client";
import {useMemo,useState} from "react";
import {CORES} from "../../lib/data";
import {CORE_COMPENDIUM_PAGE_SIZE,DEFAULT_CORE_COMPENDIUM_STATE,filterAndSortCompendiumCores,type CoreCompendiumState} from "../../lib/compendium";
import {CoresGallery} from "../routes/CoresGallery";
import {CoreFilterControls} from "../routes/CatalogueFilters";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./TestCardCataloguePicker.module.css";

export function TestCoreCataloguePicker({mode,onSelect,onClose}:{mode:"add"|"replace";onSelect:(catalogId:string)=>Promise<boolean>;onClose:()=>void}){
 const [state,setState]=useState<CoreCompendiumState>({...DEFAULT_CORE_COMPENDIUM_STATE});
 const [filters,setFilters]=useState(false),[selected,setSelected]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const cores=useMemo(()=>filterAndSortCompendiumCores(CORES,state),[state]);
 const pages=Math.max(1,Math.ceil(cores.length/CORE_COMPENDIUM_PAGE_SIZE)),page=Math.min(state.page,pages);
 const patch=(update:Partial<CoreCompendiumState>)=>setState(old=>({...old,...update,page:1}));
 const apply=async()=>{if(!selected||busy)return;setBusy(true);setError("");try{if(await onSelect(selected))onClose();else setError("BakuCore could not be applied.");}catch(cause){setError(cause instanceof Error?cause.message:"BakuCore could not be applied.");}finally{setBusy(false);}};
 return <div className={styles.overlay} onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
  <dialog open className={styles.dialog} aria-modal="true" aria-label={mode==="add"?"Add BakuCore":"Replace BakuCore"} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();if(!busy)onClose();}}}>
   <header className={styles.header}><h2>{mode==="add"?"Add BakuCore":"Replace BakuCore"}</h2><button className="bb-button" aria-label="Close BakuCore catalogue" disabled={busy} onClick={onClose}><LucideIcon name="x"/></button></header>
   <div className={styles.toolbar}><input autoFocus type="search" aria-label="Search BakuCores" placeholder="Search catalogue…" value={state.q} onChange={e=>patch({q:e.target.value})}/><button type="button" className="bb-button" aria-expanded={filters} onClick={()=>setFilters(v=>!v)}>Filters &amp; sort</button><button type="button" className="bb-button" onClick={()=>patch(DEFAULT_CORE_COMPENDIUM_STATE)}>Reset</button></div>
   {filters&&<div className={styles.filters}><CoreFilterControls state={state} onChange={patch} onSortChange={sort=>patch({sort})}/></div>}
   <div className={styles.results}><CoresGallery cores={cores.slice((page-1)*CORE_COMPENDIUM_PAGE_SIZE,page*CORE_COMPENDIUM_PAGE_SIZE)} selectedSets={state.set} density={state.density} selectedId={CORES.find(c=>(c.catalogId??c.id)===selected)?.id} onSelect={core=>setSelected(core.catalogId??core.id)}/>{!cores.length&&<p>No BakuCores match.</p>}</div>
   <footer className={styles.footer}><button type="button" className="bb-button" disabled={page<=1} onClick={()=>setState(v=>({...v,page:page-1}))}>Previous</button><span>{page} / {pages}</span><button type="button" className="bb-button" disabled={page>=pages} onClick={()=>setState(v=>({...v,page:page+1}))}>Next</button>{error&&<span role="alert">{error}</span>}<button type="button" className="bb-button bb-button--primary" disabled={!selected||busy} onClick={()=>void apply()}>{mode==="add"?"Add":"Replace"}</button></footer>
  </dialog>
 </div>;
}
