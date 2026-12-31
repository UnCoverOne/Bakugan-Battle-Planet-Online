"use client";
import {useState,type CSSProperties,type ReactNode} from "react";
import {CARDS,CARD_BY_ID,CORES} from "../../lib/data";
import type {CatalogueReference} from "../../lib/patch-rich-text";
import type {PatchChange} from "../../lib/patch-notes-server";
import {useAppFields} from "../application/AppProvider";
import dynamic from "next/dynamic";
const CardInspector=dynamic(()=>import("../cards/CardInspector").then(m=>m.CardInspector),{ssr:false});
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {GameSymbol} from "../cards/GameEffectText";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {AdminModal} from "./AdminModal";
import styles from "../../app/(workspace)/updates/page.module.css";

type Classification={kind:PatchChange["classification"];label:string};
function cardFactions(reference:CatalogueReference|undefined){
  const card=reference&&reference.kind!=="core"?CARD_BY_ID.get(reference.id):undefined;
  return card?[...new Set([card.faction,...(card.factions??[])])]:[];
}
function ChangeClassification({classification}:{classification:Classification}){
  return <span className={styles.catalogueClassification} data-classification={classification.kind}>{classification.label}</span>;
}
/** The faction appearance is derived from the same live catalogue used by the
 * inspector. No faction metadata needs to be written into an article. */
export function PatchCatalogueChangeShell({id,references,art,preview,classification,values,children}:{id?:string;references:readonly CatalogueReference[];art:boolean;preview?:boolean;classification?:Classification;values?:ReactNode;children?:ReactNode}){
  useAppFields(["catalogueRevision"]);
  const factions=references.length===1?cardFactions(references[0]):[];
  const primary=factions[0]?.toLowerCase(),secondary=factions[1]?.toLowerCase();
  const style=secondary?{"--catalogue-secondary":`var(--bb-${secondary})`} as CSSProperties:undefined;
  return <div id={id} className={styles.catalogueChangeCard} data-catalogue-change data-faction={primary??"neutral"} data-classification={classification?.kind} style={style}>
    {(references.length>0||classification||values)&&<div className={styles.catalogueChangeHeader} data-has-values={!!values} data-has-classification={!!classification} data-multiple={references.length!==1}>
      <div className={styles.catalogueIdentity} data-catalogue-identity>
        {references.map(ref=><PatchCatalogueReference key={ref.kind+ref.id} reference={ref} references={references} art={art} preview={preview} editorial/>)}
      </div>
      {values&&<div className={styles.catalogueHeaderValues} data-catalogue-stats>{values}</div>}
      {classification&&<ChangeClassification classification={classification}/>}
    </div>}
    {children&&<div className={styles.catalogueChangeBody} data-catalogue-details>{children}</div>}
  </div>;
}
export function PatchCatalogueReference({reference,art=false,preview=false,references,editorial=false}:{reference:CatalogueReference;art?:boolean;preview?:boolean;references?:readonly CatalogueReference[];editorial?:boolean}){
  useAppFields(["catalogueRevision"]);
  const [selected,setSelected]=useState<string|null>(null);
  const [tab,setTab]=useState<import("../../lib/compendium").CardInspectorTab>("overview");
  const browseCards=references?.flatMap(ref=>{const card=ref.kind!=="core"?CARD_BY_ID.get(ref.id):undefined;return card?[card]:[];});
  const card=reference.kind!=="core"?CARD_BY_ID.get(reference.id):undefined;
  const core=reference.kind==="core"?CORES.find(c=>(c.catalogId||c.id)===reference.id):undefined;
  const name=card?.displayName||card?.name||core?.name;
  if(!name)return editorial?<div className={styles.editorialReference} data-art={false}><span className={styles.editorialName}>{reference.id}</span></div>:<span className={styles.catalogueUnavailable}>{reference.id}</span>;
  const current=selected&&reference.kind!=="core"?CARD_BY_ID.get(selected):undefined;
  const artwork=art&&(card?<ResponsiveCardImage card={card} presentation="thumbnail" alt="" className={styles.catalogueArt}/>:core?<BakuCoreArt core={core} width={90} height={90} alt="" loading="lazy"/>:null);
  const factions=editorial?cardFactions(reference):[];
  const contents=editorial?<>{artwork&&<span className={styles.editorialArtwork}>{artwork}</span>}<span className={styles.editorialName}>{name}</span><span className={styles.editorialMeta}>{factions.map(f=><span key={f} className={styles.editorialFaction} data-faction={f.toLowerCase()}><GameSymbol token={"["+f+"]"}/>{f}</span>)}{core&&<span>BakuCore</span>}{(factions.length>0||core)&&<span aria-hidden="true">·</span>}<span className={styles.editorialCollector}>{reference.id.toUpperCase()}</span></span></>:<>{artwork}<span>{name} <small>· {reference.id}</small></span></>;
  const inspector=selected&&current?<CardInspector card={current} allCards={CARDS} mode={preview?"embedded":"modal"} tab={tab} onTabChange={setTab} browseCards={browseCards} onBrowseCard={c=>setSelected(c.catalogId)} onSelectCard={c=>setSelected(c.catalogId)} onClose={()=>setSelected(null)}/>:selected&&core?<CardInspector core={core} allCores={CORES} mode={preview?"embedded":"modal"} onClose={()=>setSelected(null)}/>:null;
  return <><button type="button" className={editorial?styles.editorialReference:styles.catalogueReference} data-art={art&&!!artwork} title={"Inspect "+name} onClick={()=>{setTab("overview");setSelected(reference.id);}}>{contents}</button>
    {preview&&inspector?<AdminModal title={current?.displayName??name} onClose={()=>setSelected(null)} wide>{inspector}</AdminModal>:inspector}
  </>;
}
