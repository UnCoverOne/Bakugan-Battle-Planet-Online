"use client";
import dynamic from "next/dynamic";
import {useState} from "react";
import {PatchRichContent} from "./PatchRichContent";
import type {RichNode} from "../../lib/patch-rich-text";
import type {PatchElement} from "../../lib/patch-notes-server";
import styles from "./PatchRichEditor.module.css";

export type PatchRichEditorProps={value:RichNode[];onChange:(nodes:RichNode[])=>void;elements?:readonly PatchElement[];label?:string;compact?:boolean;disabled?:boolean};
const EditingSurface=dynamic(()=>import("./PatchTiptapEditor").then(m=>m.PatchTiptapEditor),{ssr:false,loading:()=> <div role="status">Loading editor…</div>});
/** Only mount a document engine once a field is actually edited. Retain its history while the section is mounted. */
export function PatchRichEditor(props:PatchRichEditorProps){
  const [active,setActive]=useState(false);
  return active?<EditingSurface {...props}/>:<div className={styles.inactive}>
    <button data-bb-control="button" type="button" disabled={props.disabled} aria-label={"Edit "+(props.label??"article text")} onClick={()=>setActive(true)}>Edit text</button>
    <div onClick={e=>{if(!props.disabled&&!(e.target as HTMLElement).closest("a,button"))setActive(true);}}>{props.value.length?<PatchRichContent nodes={props.value} preview/>:<p>Write here…</p>}</div>
  </div>;
}
