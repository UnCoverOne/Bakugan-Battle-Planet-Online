"use client";
import {useMemo,useState} from "react";
import type {GameCard,Bakugan} from "../../lib/game";
import {CARDS} from "../../lib/data";
import {DEFAULT_COMPENDIUM_STATE,COMPENDIUM_PAGE_SIZE,filterAndSortCompendiumCards} from "../../lib/compendium";
import {createCardFilterOptionCatalogue} from "../../lib/card-filters";
import {CardsGallery} from "../routes/CardsGallery";
import {FilterControls} from "../routes/CatalogueFilters";
import type {TestCardLocation} from "../../lib/testing/intervention";
import {evoCanTarget} from "../../lib/evo";
import styles from "./TestCardCataloguePicker.module.css";

type PickerMode="add"|"replace"|"character";
export function TestCardCataloguePicker({mode,zone,bakugan,onSelect,onClose}:{
 mode:PickerMode;zone:TestCardLocation;bakugan?:Bakugan;onSelect:(card:GameCard)=>void;onClose:()=>void;
}){
 const [state,setState]=useState({...DEFAULT_COMPENDIUM_STATE,type:mode==="character"?["Character"]:[] as string[]});
 const [page,setPage]=useState(1);
 const [selected,setSelected]=useState<GameCard|null>(null);
 const [showFilters,setShowFilters]=useState(false);
 const allowed=useMemo(()=>CARDS.filter(card=>{
  if(mode==="character")return card.type==="Character";
  if(card.type==="Character")return false;
  if(mode==="replace")return true;
  if(zone.zone==="heroes")return card.type==="Hero"||card.type==="Flip Hero";
  if(zone.zone==="evo")return card.type==="Evo"&&Boolean(bakugan&&evoCanTarget(card,bakugan));
  if(zone.zone==="gear")return card.type==="Baku-Gear";
  return true;
 }),[mode,zone.zone,bakugan]);
 const filters=useMemo(()=>createCardFilterOptionCatalogue(allowed),[allowed]);
 const results=useMemo(()=>filterAndSortCompendiumCards(allowed,state,{includeFusionBack:mode==="character"}),[allowed,state,mode]);
 const pages=Math.max(1,Math.ceil(results.length/COMPENDIUM_PAGE_SIZE));
 const visible=results.slice((page-1)*COMPENDIUM_PAGE_SIZE,page*COMPENDIUM_PAGE_SIZE);
 const patch=(update:Partial<typeof state>)=>{setState(s=>({...s,...update}));setPage(1);setSelected(null);};
 return <div className={styles.overlay} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Test card catalogue" onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();onClose();}}}>
   <header className={styles.header}>
    <h2>{mode==="add"?"Add card":mode==="character"?"Replace Character":"Replace card"}</h2>
    <button className="bb-button" type="button" onClick={onClose} aria-label="Close card catalogue">Close</button>
   </header>
   <div className={styles.toolbar}>
    <input autoFocus type="search" aria-label="Search card catalogue" placeholder="Search catalogue…" value={state.q} onChange={event=>patch({q:event.target.value})}/>
    <button className="bb-button" type="button" aria-expanded={showFilters} onClick={()=>setShowFilters(s=>!s)}>Filters & sort</button>
    <button className="bb-button" type="button" onClick={()=>patch({...DEFAULT_COMPENDIUM_STATE,type:mode==="character"?["Character"]:[]})}>Reset</button>
   </div>
   {showFilters&&<div className={styles.filters}><FilterControls state={state} filterOptions={filters} onChange={(key,values)=>patch({[key]:values})} onFusionChange={fusionOnly=>patch({fusionOnly})} onSortChange={sort=>patch({sort})}/></div>}
   <div className={styles.results}><p aria-live="polite">{results.length.toLocaleString()} matching cards</p><CardsGallery cards={visible} density="compact" selectedId={selected?.catalogId} onSelect={card=>setSelected(card)}/></div>
   <footer className={styles.footer}>
    <button className="bb-button" disabled={page<=1} onClick={()=>{setPage(p=>p-1);setSelected(null);}}>Previous</button>
    <span>Page {page} / {pages}</span>
    <button className="bb-button" disabled={page>=pages} onClick={()=>{setPage(p=>p+1);setSelected(null);}}>Next</button>
    <span className={styles.selection}>{selected?.displayName??"Select a card"}</span>
    <button className="bb-button bb-button--primary" disabled={!selected} onClick={()=>{if(selected)onSelect(selected);}}>Choose card</button>
   </footer>
  </section>
 </div>;
}
