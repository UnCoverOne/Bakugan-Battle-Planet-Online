"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ActionButton, Field } from "../design-system/primitives";
import { AdminModal } from "./AdminModal";
import { CompendiumPagination } from "./CompendiumPagination";
import styles from "./AdminScreen.module.css";

type Event={id:string;createdAt:number;actorName:string;actorId:string;category:string;action:string;resourceId:string;resourceName:string;before:Record<string,unknown>|null;after:Record<string,unknown>|null;reason:string};
type Result={events:Event[];total:number;page:number;pageSize:number;actors:{actor_id:string;actor_name:string}[]};
import {auditDifferences,formatAuditValue} from "../../lib/admin-audit-diff";
function resourceHref(event:Event) {
  if(event.action.startsWith("Deleted")||event.action==="Removed public listing")return null;
  switch(event.category){
    case "Ranked":return "/admin?tab=ranked";
    case "Brawlers":return "/admin?tab=brawlers&account="+encodeURIComponent(event.resourceId);
    case "Inbox":return "/admin?tab=inbox";
    case "Music":return "/admin?tab=music";
    case "Decks":return event.action.toLowerCase().includes("public")?"/decks/public":"/admin?tab=decks&kind="+(event.action.includes("AI")?"ai":"default");
    case "Patch Notes":return "/updates";
    case "Compendium":return "/compendium?card="+encodeURIComponent(event.resourceId);
    default:return null;
  }
}
export function AdminAudit(){
  const params=useSearchParams();
  const [q,setQ]=useState(""),[category,setCategory]=useState(""),[actor,setActor]=useState(""),[action,setAction]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState(""),[sort,setSort]=useState("newest"),[page,setPage]=useState(1);
  const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[selected,setSelected]=useState<Event|null>(null);
  const resource=params.get("resource")??"";
  useEffect(()=>{
    const controller=new AbortController();
    const search=new URLSearchParams({q,category,actor,action,from,to,sort,page:String(page),resource});
    setLoading(true);setError("");
    fetch("/api/admin/audit?"+search,{cache:"no-store",signal:controller.signal}).then(async response=>{
      const data=await response.json() as Result & {error?:string};if(!response.ok)throw Error(data.error??"Audit history could not be loaded.");
      if(!controller.signal.aborted)setResult(data);
    }).catch(error=>{if(!controller.signal.aborted)setError(String(error.message??error));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[q,category,actor,action,from,to,sort,page,resource]);
  const change=(setter:(v:string)=>void,value:string)=>{setter(value);setPage(1);};
  const pages=Math.max(1,Math.ceil((result?.total??0)/(result?.pageSize??30)));
  const fields=selected?auditDifferences(selected.before,selected.after):[];
  return <section className={styles.section}>
    <div className={styles.auditToolbar}>
      <Field label="Search administrative actions"><input className="bb-field" type="search" value={q} onChange={e=>change(setQ,e.target.value)}/></Field>
      <details className={styles.auditFilters}><summary className="bb-button">Filters</summary><div>
        <Field label="Category"><select data-bb-control="field" value={category} onChange={e=>change(setCategory,e.target.value)}><option value="">All</option>{["Inbox","Decks","Ranked","Brawlers","Music","Compendium","Achievements","Patch Notes"].map(c=><option key={c}>{c}</option>)}</select></Field>
        <Field label="Action"><input data-bb-control="field" value={action} onChange={e=>change(setAction,e.target.value)} placeholder="Exact action name"/></Field>
        <Field label="Administrator"><select data-bb-control="field" value={actor} onChange={e=>change(setActor,e.target.value)}><option value="">All</option>{result?.actors.map(a=><option key={a.actor_id} value={a.actor_id}>{a.actor_name}</option>)}</select></Field>
        <Field label="From (UTC)"><input data-bb-control="field" type="date" value={from} onChange={e=>change(setFrom,e.target.value)}/></Field>
        <Field label="To (UTC)"><input data-bb-control="field" type="date" value={to} onChange={e=>change(setTo,e.target.value)}/></Field>
      </div></details>
      <Field label="Sort"><select data-bb-control="field" value={sort} onChange={e=>change(setSort,e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></Field>
    </div>
    <p role="status">{loading?"Loading actions…":error?error:`${result?.total??0} recorded actions`}</p>
    <div className={styles.directory}>
      {!loading&&!error&&result?.events.map(event=><button data-bb-control="button" type="button" className={styles.auditRow} key={event.id} onClick={()=>setSelected(event)}>
        <time dateTime={new Date(event.createdAt).toISOString()}>{new Date(event.createdAt).toLocaleString()}</time><span>{event.actorName}</span><strong>{event.action}</strong><span>{event.resourceName}<small>{event.category}</small></span><span aria-hidden="true">›</span>
      </button>)}
      {!loading&&!error&&!result?.events.length&&<p>No recorded actions match these filters. Historical changes before audit recording began are not reconstructed.</p>}
    </div>
    {result&&pages>1&&<CompendiumPagination page={page} totalPages={pages} totalResults={result.total} pageSize={result.pageSize} noun="actions" onPageChange={setPage}/>}
    {selected&&<AdminModal title="Action Details" onClose={()=>setSelected(null)}>
      <div className={styles.accountDetails}><h3>{selected.action}</h3><p>{selected.actorName} · {new Date(selected.createdAt).toLocaleString()}</p><strong>{selected.resourceName}</strong><small>{selected.category}</small>
      {fields.map(field=><div key={field.label} className={styles.auditDiff}><strong>{field.label}</strong><div><span>Before</span><pre>{formatAuditValue(field.before)}</pre></div><div><span>After</span><pre>{formatAuditValue(field.after)}</pre></div></div>)}
      {selected.reason&&<p>Reason: {selected.reason}</p>}
      <details><summary>Technical details</summary><p>Event ID: {selected.id}</p><p>Resource ID: {selected.resourceId}</p></details>
      {resourceHref(selected)&&<Link href={resourceHref(selected)!}>Open related interface</Link>}
      <ActionButton tone="secondary" onClick={()=>setSelected(null)}>Close</ActionButton></div>
    </AdminModal>}
  </section>;
}
