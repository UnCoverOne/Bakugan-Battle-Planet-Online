"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {useConfirmation} from "../application/ConfirmationProvider";
import {LucideIcon} from "../design-system/LucideIcon";
import {testRecipeTitle,readTestSession,type TestSessionRecovery} from "../../lib/testing/session";
import {loadSavedScenarios,persistSavedScenario,removeSavedScenario} from "../../lib/testing/browser-library";
import {exportScenario,importScenario,type SavedScenario} from "../../lib/testing/scenario-library";
import {PHASE_LABELS,SCENARIO_MAX_BYTES} from "../../lib/testing/scenario";
import styles from "./TestingLauncher.module.css";

export function TestingLauncher({accountId}:{accountId:string}){
 const confirm=useConfirmation(),[recovery,setRecovery]=useState<TestSessionRecovery|null>(null),[records,setRecords]=useState<SavedScenario[]>([]),[query,setQuery]=useState(""),[error,setError]=useState(""),[libraryReady,setLibraryReady]=useState(false),[entryToken,setEntryToken]=useState("1");
 const file=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  try{setRecovery(readTestSession(window.sessionStorage,accountId));}catch{setRecovery({kind:"unavailable",message:"Session storage is unavailable."});}
  setEntryToken(crypto.randomUUID());
  const refresh=()=>{try{setRecords(loadSavedScenarios(accountId));setLibraryReady(true);setError("");}catch(cause){setLibraryReady(false);setError(cause instanceof Error?cause.message:"Scenario library unavailable.");}};
  refresh();window.addEventListener("storage",refresh);return()=>window.removeEventListener("storage",refresh);
 },[accountId]);
 const visible=records.filter(r=>[r.recipe.scenario?.name,r.recipe.scenario?.phase,r.recipe.seed].join(" ").toLowerCase().includes(query.toLowerCase()));
 function download(record:SavedScenario){
  const url=URL.createObjectURL(new Blob([exportScenario(record)],{type:"application/json"})),a=document.createElement("a");
  a.href=url;a.download="scenario-"+record.id+".json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function remove(record:SavedScenario){
  if(!await confirm({title:"Delete scenario?",objectName:record.recipe.scenario?.name,consequence:"Remove this saved setup. The current test session is retained.",confirmLabel:"Delete"}))return;
  try{setRecords(removeSavedScenario(accountId,record.id));setError("");}catch(cause){setError(cause instanceof Error?cause.message:"Could not delete scenario.");}
 }
 function duplicate(record:SavedScenario,updatedAt:number){
  try{const id=crypto.randomUUID(),recipe=structuredClone(record.recipe);recipe.sessionId=id;recipe.scenario!.name=(recipe.scenario!.name.slice(0,72)+" (copy)");setRecords(persistSavedScenario(accountId,{id,recipe,updatedAt}));setError("");}catch(cause){setError(cause instanceof Error?cause.message:"Could not duplicate scenario.");}
 }
 return <section className={styles.launcher} aria-label="Gameplay testing">
  <div className={styles.toolbar}><div className={styles.search}><LucideIcon name="search" size={17}/><input data-bb-control="field" aria-label="Search scenarios" type="search" placeholder="Search" value={query} onChange={e=>setQuery(e.target.value)}/></div>
   <button data-bb-control="button" type="button" className={styles.icon} title="Import scenario" aria-label="Import scenario" disabled={!libraryReady} onClick={()=>file.current?.click()}><LucideIcon name="files"/></button>
   <input ref={file} type="file" accept=".json,application/json" hidden onChange={async e=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value="";if(!selected)return;try{if(selected.size>SCENARIO_MAX_BYTES*2)throw Error("Scenario file is too large.");const record=importScenario(await selected.text(),crypto.randomUUID(),Date.now());setRecords(persistSavedScenario(accountId,record));setError("");}catch(cause){setError(cause instanceof Error?cause.message:"Import failed.");}}}/>
   <Link href={"/admin/testing?new="+entryToken} className="bb-button bb-button--primary"><LucideIcon name="plus" size={16}/>New scenario</Link></div>
  {!query&&<div className={styles.row}><LucideIcon name="gamepad-2" size={20}/><div className={styles.identity}><strong>{testRecipeTitle(recovery?.kind==="ready"?recovery.record.recipe:undefined)}</strong>{recovery?.kind==="ready"&&<small>Current session</small>}</div><Link href="/admin/testing" className="bb-button bb-button--primary"><LucideIcon name="play" size={16}/>{recovery?.kind==="ready"?"Resume":"Open test"}</Link></div>}
  {visible.map(record=><div className={styles.row} key={record.id}><LucideIcon name="layers" size={20}/><div className={styles.identity}><strong>{record.recipe.scenario!.name}</strong><small>{PHASE_LABELS[record.recipe.scenario!.phase]} · Turn {record.recipe.scenario!.turn}</small></div><Link href={"/admin/testing?scenario="+encodeURIComponent(record.id)+"&open="+entryToken} className={styles.icon} aria-label={"Open "+record.recipe.scenario!.name} title="Open"><LucideIcon name="play"/></Link><button data-bb-control="button" type="button" className={styles.icon} aria-label={"Duplicate "+record.recipe.scenario!.name} title="Duplicate" onClick={()=>duplicate(record,Date.now())}><LucideIcon name="copy"/></button><button data-bb-control="button" type="button" className={styles.icon} aria-label={"Export "+record.recipe.scenario!.name} title="Export" onClick={()=>download(record)}><LucideIcon name="download"/></button><button data-bb-control="button" type="button" className={styles.icon} aria-label={"Delete "+record.recipe.scenario!.name} title="Delete" onClick={()=>void remove(record)}><LucideIcon name="trash-2"/></button></div>)}
  {query&&!visible.length&&<p>No matching scenarios.</p>}
  {error&&<p role="alert">{error}</p>}
  {recovery?.kind==="invalid"&&<p role="status">Saved test requires review. Open it to restart.</p>}
  {recovery?.kind==="unavailable"&&<p role="status">{recovery.message}</p>}
 </section>;
}
