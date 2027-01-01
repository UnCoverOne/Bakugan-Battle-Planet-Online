"use client";
import {TestingWindow} from "./TestingWindow";
import {useMemo,useState} from "react";
import type {GameCard,Bakugan} from "../../lib/game";
import {catalogueSourceLabel,useTestingCatalogue,type CatalogueSource} from "./TestingCatalogueContext";
import {DEFAULT_COMPENDIUM_STATE,COMPENDIUM_PAGE_SIZE,filterAndSortCompendiumCards} from "../../lib/compendium";
import {createCardFilterOptionCatalogue} from "../../lib/card-filters";
import {CardsGallery} from "../routes/CardsGallery";
import {FilterControls} from "../routes/CatalogueFilters";
import type {TestCardLocation} from "../../lib/testing/intervention";
import {evoCanTarget} from "../../lib/evo";
import styles from "./TestCardCataloguePicker.module.css";
import dynamic from "next/dynamic";
import type {CardInspectorTab} from "../../lib/compendium";
const CardInspector=dynamic(()=>import("../cards/CardInspector").then(m=>m.CardInspector),{ssr:false});

type PickerMode="add"|"replace"|"character";
export type TestCardSelection={card:GameCard;quantity:number};
export function TestCardCataloguePicker({mode,zone,bakugan,onSelect,onClose,maxSelections=32}:{
 mode:PickerMode;zone:TestCardLocation;bakugan?:Bakugan;onSelect:(selection:TestCardSelection[])=>void;onClose:()=>void;maxSelections?:number;
}){
 const {cards:catalogue,sources,statuses}=useTestingCatalogue();
 const [sourceFilter,setSourceFilter]=useState<"all"|CatalogueSource>("all");
 const [state,setState]=useState({...DEFAULT_COMPENDIUM_STATE,type:mode==="character"?["Character"]:[] as string[]});
 const [page,setPage]=useState(1);
 const [counts,setCounts]=useState<Record<string,number>>({});
 const [showFilters,setShowFilters]=useState(false);
 const [inspected,setInspected]=useState<GameCard|null>(null),[inspectorTab,setInspectorTab]=useState<CardInspectorTab>("overview");
 const allowed=useMemo(()=>catalogue.filter(card=>{
  if(mode==="character")return card.type==="Character";
  if(card.type==="Character")return false;
  if(zone.zone==="heroes")return card.type==="Hero"||card.type==="Flip Hero";
  if(zone.zone==="evo")return card.type==="Evo"&&Boolean(bakugan&&evoCanTarget(card,bakugan));
  if(zone.zone==="gear")return card.type==="Baku-Gear";
  return true;
 }),[catalogue,mode,zone.zone,bakugan]);
 const filters=useMemo(()=>createCardFilterOptionCatalogue(allowed),[allowed]);
 const results=useMemo(()=>filterAndSortCompendiumCards(allowed.filter(card=>sourceFilter==="all"||(sources.get(card.catalogId)??"live")===sourceFilter||statuses.get(card.catalogId)===sourceFilter),state,{includeFusionBack:mode==="character"}),[allowed,state,sourceFilter,sources,statuses,mode]);
 const pages=Math.max(1,Math.ceil(results.length/COMPENDIUM_PAGE_SIZE));
 const visible=results.slice((page-1)*COMPENDIUM_PAGE_SIZE,page*COMPENDIUM_PAGE_SIZE);
 const selection=useMemo(()=>allowed.filter(card=>(counts[card.catalogId]??0)>0).map(card=>({card,quantity:counts[card.catalogId]})),[allowed,counts]);
 const total=selection.reduce((count,entry)=>count+entry.quantity,0);
 const patch=(update:Partial<typeof state>)=>{setState(current=>({...current,...update}));setPage(1);};
 const pick=(card:GameCard)=>{
  const id=card.catalogId;
  setCounts(previous=>{
   if(mode!=="add")return {[id]:1};
   if(previous[id])return {...previous,[id]:0};
   if(selection.length>=maxSelections)return previous;
   return {...previous,[id]:1};
  });
 };
 const changeCount=(card:GameCard,delta:number)=>{
  setCounts(previous=>{
   const current=previous[card.catalogId]??0;
   const next=Math.max(0,Math.min(32,current+delta));
   if(!current&&next&&selection.length>=maxSelections)return previous;
   return {...previous,[card.catalogId]:next};
  });
 };
 const confirm=()=>{if(selection.length)onSelect(selection);};
 return <><TestingWindow label={mode==="add"?"Add cards":"Replace card"} size="expanded" className={styles.dialog} onClose={onClose}>
   <header className={styles.header}>
    <h2>{mode==="add"?"Add cards":mode==="character"?"Replace Character":"Replace card"}</h2>
    <button className="bb-button" type="button" onClick={onClose} aria-label="Close card catalogue">×</button>
   </header>
   <div className={styles.toolbar}>
    <input data-bb-control="field" autoFocus type="search" aria-label="Search card catalogue" placeholder="Search catalogue…" value={state.q} onChange={event=>patch({q:event.target.value})}/>
    <button className="bb-button" type="button" aria-expanded={showFilters} onClick={()=>setShowFilters(current=>!current)}>Filters & sort</button>
    <button className="bb-button" type="button" onClick={()=>{setSourceFilter("all");patch({...DEFAULT_COMPENDIUM_STATE,type:mode==="character"?["Character"]:[]});}}>Reset filters</button>
    {sources.size>0&&<select data-bb-control="field" aria-label="Card version" value={sourceFilter} onChange={event=>{setSourceFilter(event.target.value as "all"|CatalogueSource);setPage(1);}}><option value="all">All cards</option>{Object.entries(catalogueSourceLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>}
   </div>
   {showFilters&&<div className={styles.filters}><FilterControls state={state} filterOptions={filters} onChange={(key,values)=>patch({[key]:values})} onFusionChange={fusionOnly=>patch({fusionOnly})} onSortChange={sort=>patch({sort})}/></div>}
   <div className={styles.results}>
    <p aria-live="polite">{results.length.toLocaleString()} matching cards · {selection.length} printing{selection.length===1?"":"s"} selected</p>
    <CardsGallery cards={visible} density="gallery" selectedIds={selection.map(item=>item.card.catalogId)} onSelect={card=>pick(card)} onInspect={card=>{setInspectorTab("overview");setInspected(card);}} renderControls={mode==="add"||sources.size?card=><>{sources.has(card.catalogId)&&<span className={styles.version} data-source={sources.get(card.catalogId)}>{catalogueSourceLabel[sources.get(card.catalogId)!]}{statuses.get(card.catalogId)&&statuses.get(card.catalogId)!=="live"&&statuses.get(card.catalogId)!==sources.get(card.catalogId)?" · "+catalogueSourceLabel[statuses.get(card.catalogId)!]:""}</span>}{mode==="add"&&<div className={styles.quantity}>
      <button type="button" aria-label={`Remove one ${card.displayName}`} disabled={!counts[card.catalogId]} onClick={()=>changeCount(card,-1)}>−</button>
      <span aria-label={`Quantity of ${card.displayName}`}>{counts[card.catalogId]??0}</span>
      <button type="button" aria-label={`Add one ${card.displayName}`} disabled={(counts[card.catalogId]??0)>=32||!counts[card.catalogId]&&selection.length>=maxSelections} onClick={()=>changeCount(card,1)}>+</button>
    </div>}</>:undefined}/>
   </div>
   <footer className={styles.footer}>
    <button className="bb-button" type="button" disabled={page<=1} onClick={()=>setPage(value=>value-1)}>Previous</button>
    <span>Page {page} / {pages}</span>
    <button className="bb-button" type="button" disabled={page>=pages} onClick={()=>setPage(value=>value+1)}>Next</button>
    <span className={styles.selection}>{mode==="add"?`${total} cards · ${selection.length} printings`:selection[0]?.card.displayName??"Select a card"}</span>
    <button type="button" className="bb-button bb-button--primary" disabled={!selection.length} onClick={confirm}>{mode==="add"?"Add selected cards":"Choose card"}</button>
   </footer>
 </TestingWindow>{inspected&&<CardInspector readOnly card={inspected} allCards={catalogue} browseCards={results} onBrowseCard={setInspected} tab={inspectorTab} onTabChange={setInspectorTab} onClose={()=>setInspected(null)}/>}</>;
}
