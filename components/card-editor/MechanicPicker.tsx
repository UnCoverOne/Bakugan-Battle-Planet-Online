"use client";
import {useEffect,useId,useRef,useState} from "react";
import {ruleVariants,type RuleSchema} from "../../lib/content/rule-authoring-schema";
import {mechanicCategory,variantTitle} from "./rule-logic";
import {ActionButton} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./LogicWorkspace.module.css";

/** A schema-backed picker, not a second list of supported engine mechanics. */
export function MechanicPicker({schema,label,onSelect,onCancel,current,templates=[],onTemplate}:{schema:RuleSchema;label:string;onSelect:(schema:RuleSchema)=>void;onCancel:()=>void;current?:number;templates?:{id:string;label:string;category:string;detail:string}[];onTemplate?:(id:string)=>void}){
  const variants=ruleVariants(schema),[query,setQuery]=useState(""),[category,setCategory]=useState("All"),[active,setActive]=useState(0);
  const search=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null),id=useId();
  const entries=[...templates.map((template,index)=>({...template,index:-index-1,variant:undefined})),...variants.map((variant,index)=>({variant,index,label:variantTitle(variant,variants),category:mechanicCategory(variant),id:undefined,detail:undefined}))];
  const choose=(entry:typeof entries[number])=>{if(entry.variant)onSelect(entry.variant);else if(entry.id)onTemplate?.(entry.id);};
  const categories=["All",...new Set(entries.map(entry=>entry.category))];
  const filtered=entries.filter(entry=>(category==="All"||entry.category===category)&&`${entry.label} ${entry.category} ${entry.detail??""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selected=Math.min(active,Math.max(0,filtered.length-1));
  useEffect(()=>{search.current?.focus();},[]);
  const setPosition=(position:number)=>{setActive(position);list.current?.querySelectorAll<HTMLButtonElement>("[data-picker-option]")[position]?.scrollIntoView({block:"nearest"});};
  return <section className={styles.picker} aria-label={label} onKeyDown={event=>{
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();onCancel();}
    if(event.target!==search.current)return;
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();event.stopPropagation();setPosition(Math.max(0,Math.min(filtered.length-1,selected+(event.key==="ArrowDown"?1:-1))));}
    if(event.key==="Enter"&&filtered[selected]){event.preventDefault();choose(filtered[selected]);}
  }}>
    <div className={styles.paneHeader}><strong>{label}</strong><ActionButton size="icon" tone="quiet" aria-label="Close mechanic picker" onClick={onCancel}><LucideIcon name="x" size={17}/></ActionButton></div>
    <div className={styles.searchBox}><LucideIcon name="search" size={16}/><input ref={search} data-bb-control="field" aria-label="Search mechanics" placeholder="Search mechanics…" value={query} aria-controls={id} onChange={event=>{setQuery(event.target.value);setActive(0);}}/></div>
    {variants.length>10&&<div className={styles.categories} aria-label="Mechanic categories">{categories.map(item=><button type="button" key={item} aria-pressed={category===item} onClick={()=>{setCategory(item);setActive(0);}}>{item}</button>)}</div>}
    <div ref={list} id={id} className={styles.pickerList}>{filtered.map((entry,index)=><button type="button" key={entry.index} data-picker-option="" data-active={index===selected} onClick={()=>choose(entry)}><span>{entry.label}{entry.detail&&<small className={styles.pickerDetail}>{entry.detail}</small>}</span>{entry.index===current?<LucideIcon name="check" size={16}/>:<LucideIcon name="plus" size={15}/>}</button>)}{!filtered.length&&<p className={styles.empty}>No matching mechanics.</p>}</div>
  </section>;
}
