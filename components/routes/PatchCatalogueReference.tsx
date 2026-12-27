"use client";
import {useState} from "react";
import {CARDS,CARD_BY_ID,CORES} from "../../lib/data";
import type {CatalogueReference} from "../../lib/patch-rich-text";
import {useAppFields} from "../application/AppProvider";
import dynamic from "next/dynamic";
const CardInspector=dynamic(()=>import("../cards/CardInspector").then(m=>m.CardInspector),{ssr:false});
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {AdminModal} from "./AdminModal";
import styles from "../../app/(workspace)/updates/page.module.css";

export function PatchCatalogueReference({reference,art=false,preview=false}:{reference:CatalogueReference;art?:boolean;preview?:boolean}){
  useAppFields(["catalogueRevision"]);
  const [selected,setSelected]=useState<string|null>(null);
  const card=reference.kind!=="core"?CARD_BY_ID.get(reference.id):undefined;
  const core=reference.kind==="core"?CORES.find(c=>(c.catalogId||c.id)===reference.id):undefined;
  const name=card?.displayName||card?.name||core?.name;
  if(!name)return <span className={styles.catalogueUnavailable}>{reference.id}</span>;
  const current=selected&&reference.kind!=="core"?CARD_BY_ID.get(selected):undefined;
  const contents=<>{art&&(card?<ResponsiveCardImage card={card} presentation="thumbnail" alt="" className={styles.catalogueArt}/>:core?<BakuCoreArt core={core} width={90} height={90} alt="" loading="lazy"/>:null)}<span>{name} <small>· {reference.id}</small></span></>;
  const inspector=selected&&current?<CardInspector card={current} allCards={CARDS} mode={preview?"embedded":"modal"} onSelectCard={c=>setSelected(c.catalogId)} onClose={()=>setSelected(null)}/>:selected&&core?<CardInspector core={core} allCores={CORES} mode={preview?"embedded":"modal"} onClose={()=>setSelected(null)}/>:null;
  return <><button type="button" className={styles.catalogueReference} data-art={art} title={"Inspect "+name} onClick={()=>setSelected(reference.id)}>{contents}</button>
    {preview&&inspector?<AdminModal title={name} onClose={()=>setSelected(null)} wide>{inspector}</AdminModal>:inspector}
  </>;
}
