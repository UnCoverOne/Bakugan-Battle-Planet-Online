"use client";
import {useState,useRef,useEffect} from "react";
import type {PatchSection} from "../../lib/patch-notes-server";
import {LucideIcon} from "../design-system/LucideIcon";
import {AdminModal} from "./AdminModal";
import styles from "./SectionOrganizer.module.css";

type Props={sections:PatchSection[];busy:boolean;onClose:()=>void;onEdit:(id:string)=>void;onRename:(id:string,title:string)=>void;onAdd:()=>string;onDuplicate:(id:string)=>string|undefined;onMove:(from:string,to:string)=>void;onBulkMove:(ids:string[],top:boolean)=>void;onDelete:(ids:string[])=>Promise<boolean>};
export function SectionOrganizer({sections,busy,onClose,onEdit,onRename,onAdd,onDuplicate,onMove,onBulkMove,onDelete}:Props){
  const [search,setSearch]=useState(""),[selection,setSelection]=useState<string[]>([]),[menu,setMenu]=useState<string|null>(null),[rename,setRename]=useState<string|null>(null),[draft,setDraft]=useState("");
  const drag=useRef<string|null>(null), all=useRef<HTMLInputElement>(null), renameInput=useRef<HTMLInputElement>(null);
  const filtered=sections.filter(s=>s.title.toLowerCase().includes(search.trim().toLowerCase()));
  const selected=selection.filter(id=>sections.some(s=>s.id===id)), allVisible=filtered.length>0&&filtered.every(s=>selected.includes(s.id));
  const searching=!!search.trim();
  useEffect(()=>{if(all.current)all.current.indeterminate=!allVisible&&filtered.some(s=>selected.includes(s.id));},[allVisible,filtered,selected]);
  useEffect(()=>{if(rename){renameInput.current?.focus();renameInput.current?.select();}},[rename]);
  const remove=async(ids:string[])=>{if(await onDelete(ids)){setSelection(old=>old.filter(id=>!ids.includes(id)));setMenu(null);}};
  const beginRename=(id:string,title:string)=>{setRename(id);setDraft(title);setMenu(null);};
  const saveRename=()=>{if(rename&&draft.trim())onRename(rename,draft.trim());setRename(null);};
  const arrow=(id:string,i:number,d:number)=>onMove(id,sections[i+d].id);
  return <AdminModal title="Organize sections" onClose={onClose} className={styles.dialog} contentClassName={styles.content}>
    <div className={styles.top}>
      <input data-bb-control="field" aria-label="Find sections" placeholder="Find section…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <div className={styles.summary}><label><input ref={all} type="checkbox" data-bb-control="choice" checked={allVisible} disabled={!filtered.length||busy} onChange={e=>setSelection(old=>e.target.checked?[...new Set([...old,...filtered.map(s=>s.id)])]:old.filter(id=>!filtered.some(s=>s.id===id)))}/>Select {searching?"matching":"all"}</label><span>{searching?filtered.length+" of ":""}{sections.length} sections</span></div>
      {searching&&<small>Clear search to reorder sections.</small>}
    </div>
    <div className={styles.list}>
      {filtered.map(s=>{const i=sections.findIndex(x=>x.id===s.id),checked=selected.includes(s.id);return <div key={s.id} className={styles.item} data-selected={checked} onDragOver={e=>{if(!searching&&!busy&&drag.current)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(!searching&&!busy&&drag.current&&drag.current!==s.id)onMove(drag.current,s.id);drag.current=null;}}>
        <div className={styles.row}>
          <label className={styles.checkbox}><input data-bb-control="choice" type="checkbox" aria-label={"Select "+s.title} checked={checked} disabled={busy} onChange={e=>setSelection(old=>e.target.checked?[...old,s.id]:old.filter(x=>x!==s.id))}/></label>
          <span className={styles.handle} draggable={!busy&&!searching} onDragStart={e=>{drag.current=s.id;e.dataTransfer.setData("text/plain",s.id);}} onDragEnd={()=>{drag.current=null;}} title="Drag to reorder">⋮⋮</span>
          <span className={styles.position}>{i+1}.</span>
          <button data-bb-control="button" className={styles.name} onClick={()=>onEdit(s.id)}><strong>{s.title||"Untitled section"}</strong><small>{s.changes.length} content {s.changes.length===1?"block":"blocks"}</small></button>
          <button data-bb-control="button" className={styles.icon} aria-label={"Move "+s.title+" up"} disabled={busy||searching||i===0} onClick={()=>arrow(s.id,i,-1)}><LucideIcon name="chevron-up" size={18}/></button>
          <button data-bb-control="button" className={styles.icon} aria-label={"Move "+s.title+" down"} disabled={busy||searching||i===sections.length-1} onClick={()=>arrow(s.id,i,1)}><LucideIcon name="chevron-down" size={18}/></button>
          <button data-bb-control="button" className={styles.icon} aria-label={"Actions for "+s.title} aria-expanded={menu===s.id} onClick={()=>setMenu(menu===s.id?null:s.id)}><LucideIcon name="ellipsis" size={18}/></button>
        </div>
        {menu===s.id&&<div className={styles.actions}><button data-bb-control="button" onClick={()=>onEdit(s.id)}>Edit content</button><button data-bb-control="button" disabled={busy} onClick={()=>beginRename(s.id,s.title)}>Rename</button><button data-bb-control="button" disabled={busy||sections.length>=30} onClick={()=>{onDuplicate(s.id);setSearch("");setMenu(null);}}>Duplicate</button><button data-bb-control="button" className={styles.danger} disabled={busy} onClick={()=>void remove([s.id])}>Delete</button></div>}
        {rename===s.id&&<form className={styles.rename} onSubmit={e=>{e.preventDefault();saveRename();}}><input ref={renameInput} data-bb-control="field" aria-label="Section title" maxLength={120} value={draft} onChange={e=>setDraft(e.target.value)}/><button data-bb-control="button" type="submit" disabled={!draft.trim()||busy}>Save</button><button data-bb-control="button" type="button" onClick={()=>setRename(null)}>Cancel</button></form>}
      </div>;})}
      {!filtered.length&&<p>{searching?"No matching sections.":"No sections yet."}</p>}
      <button data-bb-control="button" className={styles.add} disabled={busy||sections.length>=30} onClick={()=>{const id=onAdd();setSearch("");beginRename(id,"New section");}}>+ Add section</button>
    </div>
    <footer className={styles.footer}>
      {!!selected.length&&<><div className={styles.summary}><strong>{selected.length} selected</strong><button data-bb-control="button" onClick={()=>setSelection([])}>Clear selection</button></div><div className={styles.bulk}><button data-bb-control="button" disabled={busy||searching} onClick={()=>onBulkMove(selected,true)}>Move to top</button><button data-bb-control="button" disabled={busy||searching} onClick={()=>onBulkMove(selected,false)}>Move to bottom</button><button data-bb-control="button" disabled={busy} className={styles.danger} onClick={()=>void remove(selected)}>Delete selected</button></div></>}
      <button className="bb-button bb-button--primary" onClick={onClose}>Done</button>
    </footer>
  </AdminModal>;
}
