"use client";
import {useMemo,useState,useEffect,useRef,useId} from "react";
import {useSearchParams} from "next/navigation";
import {CARDS} from "../../lib/data";
import type {GameCard} from "../../lib/game";
import {DEFAULT_COMPENDIUM_STATE,COMPENDIUM_PAGE_SIZE,filterAndSortCompendiumCards,type CompendiumState} from "../../lib/compendium";
import {createCardFilterOptionCatalogue,activeCardFilterCount} from "../../lib/card-filters";
import {useAppFields} from "../application/AppProvider";
import {ActionButton,Field} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {CardInspector} from "../cards/CardInspector";
import {CardsGallery} from "./CardsGallery";
import {FilterControls} from "./CatalogueFilters";
import {CompendiumPagination} from "./CompendiumPagination";
import {AdminModal} from "./AdminModal";
import toolbar from "./CompendiumToolbar.module.css";
import styles from "./AdminScreen.module.css";

export type RankedRestriction={catalogId?:string;constructionIdentity:string;limit:number;reason?:string};
type Eligible={catalogId:string;name:string;constructionIdentity:string};
type Entry={card:GameCard;identity:string};
function Gallery({entries,onSelect,metadata,restricted=false}:{entries:Entry[];onSelect:(entry:Entry)=>void;metadata?:(entry:Entry)=>string;restricted?:boolean}){
  const [state,setState]=useState<CompendiumState>(DEFAULT_COMPENDIUM_STATE);
  const [filters,setFilters]=useState(false);
  const filtersId=useId();
  const [restrictionFilter,setRestrictionFilter]=useState("all");
  const restrictionOptions = [...new Set(entries.map(entry=>metadata?.(entry)).filter((value): value is string=>Boolean(value)))];
  const selectedRestriction = restrictionOptions.includes(restrictionFilter) ? restrictionFilter : "all";
  const catalogue=useMemo(()=>entries.map(entry=>entry.card),[entries]);
  const options=useMemo(()=>createCardFilterOptionCatalogue(catalogue),[catalogue]);
  const identities=new Map(entries.map(entry=>[entry.card.catalogId,entry]));
  const seen=new Set<string>();
  const cards=filterAndSortCompendiumCards(catalogue,state).filter(card=>{
    const entry=identities.get(card.catalogId);
    if(!entry||seen.has(entry.identity))return false;
    if(selectedRestriction!=="all"&&metadata?.(entry)!==selectedRestriction)return false;
    seen.add(entry.identity);return true;
  });
  const pages=Math.max(1,Math.ceil(cards.length/COMPENDIUM_PAGE_SIZE));
  const page=Math.min(state.page,pages);
  const visible=cards.slice((page-1)*COMPENDIUM_PAGE_SIZE,page*COMPENDIUM_PAGE_SIZE);
  const patch=(value:Partial<CompendiumState>)=>setState(old=>({...old,...value,page:1}));
  return <div className={styles.restrictionGallery}>
    <div className={toolbar.controls}>
      <label data-bb-control="search" className={toolbar.search}><LucideIcon name="search"/><input data-bb-control="field" aria-label="Search cards" type="search" placeholder="Search cards…" value={state.q} onChange={event=>patch({q:event.target.value})}/>{state.q&&<button data-bb-control="button" type="button" aria-label="Clear search" onClick={()=>patch({q:""})}><LucideIcon name="x" size={17}/></button>}</label>
      <button data-bb-control="button" type="button" className={toolbar.action} aria-expanded={filters} aria-controls={filtersId} onClick={()=>setFilters(value=>!value)}><LucideIcon name="sliders-horizontal"/><span>Filters {activeCardFilterCount(state)||restrictionFilter!=="all"?`(${activeCardFilterCount(state)+Number(restrictionFilter!=="all")})`:""}</span></button>
      <button data-bb-control="button" type="button" className={toolbar.density} aria-label={state.density==="compact"?"Switch to detailed view":"Switch to compact view"} onClick={()=>patch({density:state.density==="compact"?"gallery":"compact"})}><LucideIcon name={state.density==="compact"?"layout-grid":"layout-list"}/></button>
    </div>
    {filters&&<div id={filtersId} className={styles.galleryFilters}>
      <FilterControls state={state} filterOptions={options} onChange={(key,values)=>patch({[key]:values})} onFusionChange={fusionOnly=>patch({fusionOnly})} onSortChange={sort=>patch({sort})}/>
      {restricted&&<Field label="Restriction"><select data-bb-control="field" value={selectedRestriction} onChange={e=>{setRestrictionFilter(e.target.value);patch({})}}><option value="all">All restrictions</option>{restrictionOptions.map(option=><option key={option}>{option}</option>)}</select></Field>}
      <ActionButton tone="secondary" onClick={()=>{setState(DEFAULT_COMPENDIUM_STATE);setRestrictionFilter("all")}}>Clear filters</ActionButton>
    </div>}
    <small className={styles.restrictionCount}>{cards.length} {cards.length===1?"card":"cards"}</small>
    <CompendiumPagination page={page} totalPages={pages} totalResults={cards.length} pageSize={COMPENDIUM_PAGE_SIZE} noun="cards" onPageChange={page=>setState(old=>({...old,page}))}/>
    <CardsGallery cards={visible} density={state.density} onSelect={card=>{const entry=identities.get(card.catalogId);if(entry)onSelect(entry)}} renderControls={metadata?card=><span className={styles.restrictionStatus} data-banned={metadata(identities.get(card.catalogId)!)==="Banned"||undefined} data-removed={metadata(identities.get(card.catalogId)!)==="Removed in draft"||undefined}>{metadata(identities.get(card.catalogId)!)}</span>:undefined}/>
    {!cards.length&&<p>No matching cards.</p>}
    <CompendiumPagination placement="bottom" page={page} totalPages={pages} totalResults={cards.length} pageSize={COMPENDIUM_PAGE_SIZE} noun="cards" onPageChange={page=>setState(old=>({...old,page}))}/>
  </div>;
}
export function RankedRestrictionGallery({eligible,active,working,copyLimit,onChange}:{eligible:Eligible[];active:RankedRestriction[];working:RankedRestriction[];copyLimit:number;onChange:(next:RankedRestriction[])=>void}){
  const {catalogueRevision}=useAppFields(["catalogueRevision"]);
  const entries=useMemo(()=>{void catalogueRevision;const byId=new Map(eligible.map(item=>[item.catalogId,item.constructionIdentity]));return CARDS.flatMap(card=>{const identity=byId.get(card.catalogId);return identity?[{card,identity}]:[]});},[eligible,catalogueRevision]);

  const [adding,setAdding]=useState(false);
  const [inspecting,setInspecting]=useState<Entry|null>(null);
  const [editing,setEditing]=useState<Entry|null>(null);
  const [limit,setLimit]=useState("1");
  const [reason,setReason]=useState("");
  const draftById=new Map(working.map(item=>[item.constructionIdentity,item]));
  const activeById=new Map(active.map(item=>[item.constructionIdentity,item]));
  const restricted=entries.filter(entry=>draftById.has(entry.identity)||activeById.has(entry.identity));
  const open=(entry:Entry)=>{setAdding(false);setInspecting(entry);};
  const beginEdit=(entry:Entry)=>{
    setLimit(String(draftById.get(entry.identity)?.limit??(activeById.has(entry.identity)?"unrestricted":Math.min(1,copyLimit-1))));
    setReason(draftById.get(entry.identity)?.reason??"");
    setInspecting(null);setEditing(entry);
  };
  const requested=useSearchParams().get("card");
  const handled=useRef<string|null>(null);
  useEffect(()=>{
    if(!requested||handled.current===requested)return;
    const entry=entries.find(x=>x.card.catalogId===requested);
    if(!entry)return;
    handled.current=requested;setInspecting(entry);
  },[requested,entries]);
  const close=()=>{setAdding(false);setInspecting(null);setEditing(null)};
  const apply=()=>{
    if(!editing)return;
    const next=working.filter(item=>item.constructionIdentity!==editing.identity);
    if(limit!=="unrestricted")next.push({catalogId:editing.card.catalogId,constructionIdentity:editing.identity,limit:Number(limit),reason:reason.trim()});
    onChange(next);close();
  };
  const label=(entry:Entry)=>{
    const item=draftById.get(entry.identity);
    if(!item)return "Removed in draft";
    return item.limit===0?"Banned":item.limit===1?"1 copy":item.limit+" copies";
  };
  const orphaned=working.filter(item=>!entries.some(entry=>entry.identity===item.constructionIdentity));
  return <section className={styles.section} aria-label="Restricted cards">
    <div className={styles.inlineHeading}><h2>Restricted Cards</h2><ActionButton onClick={()=>{setAdding(true);setInspecting(null);setEditing(null)}}><LucideIcon name="plus" size={18}/> Add Card</ActionButton></div>
    <Gallery entries={restricted} onSelect={open} metadata={label} restricted/>
    {orphaned.map(item=><div key={item.constructionIdentity} className={styles.restrictionRemoved}><span>Unavailable catalogue identity: {item.constructionIdentity}</span><ActionButton tone="quiet" onClick={()=>onChange(working.filter(x=>x.constructionIdentity!==item.constructionIdentity))}>Remove restriction</ActionButton></div>)}
    {adding&&<AdminModal title="Add Card" wide onClose={close}>
      <Gallery entries={entries.filter(entry=>!draftById.has(entry.identity))} onSelect={open}/>
    </AdminModal>}
    {inspecting&&<CardInspector key={inspecting.card.catalogId} card={inspecting.card} allCards={CARDS} onClose={close} onManageRestriction={()=>beginEdit(inspecting)} />}
    {editing&&<AdminModal title="Ranked restriction" onClose={close}>
      <div className={styles.restrictionEditor}>
        <div className={styles.restrictionEditorPreview}>
          <ResponsiveCardImage card={editing.card} presentation="thumbnail" alt=""/>
          <div><h3>{editing.card.displayName}</h3>
            <p>Published: {activeById.has(editing.identity)?activeById.get(editing.identity)!.limit===0?"Banned":activeById.get(editing.identity)!.limit+" copies":"Unrestricted"}</p>
            <p>Applies across equivalent printings.</p>
          </div>
        </div>
        <Field label="Maximum copies"><select data-bb-control="field" value={limit} onChange={event=>setLimit(event.target.value)}>
          <option value="0">0 — Banned</option>
          {Array.from({length:copyLimit-1},(_,i)=><option key={i+1} value={i+1}>{i+1} {i===0?"copy":"copies"}</option>)}
          {Number(limit)>=copyLimit&&<option value={limit}>{limit} — redundant</option>}
          <option value="unrestricted">Unrestricted ({copyLimit})</option>
        </select></Field>
        {limit!=="unrestricted"&&<Field label="Restriction reason"><textarea data-bb-control="field" rows={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></Field>}
        <ActionButton disabled={limit!=="unrestricted"&&(!Number.isInteger(Number(limit))||Number(limit)<0||Number(limit)>=copyLimit)} onClick={apply}>Apply to Draft</ActionButton>
      </div>
    </AdminModal>}
  </section>;
}
