"use client";
import {useEffect,useState} from "react";
import {CardArt} from "../cards/CardArt";
import {LucideIcon} from "../design-system/LucideIcon";
import {decodePreviewArtwork,type PreviewArtworkDescriptor} from "./cardPreviewController";
import styles from "./CardPreviewLayer.module.css";
const outcomeIcon={destroyed:"x",negated:"circle-minus",returned:"undo-2",discarded:"arrow-down",attached:"check",removed:"arrow-down",increased:"arrow-up",decreased:"arrow-down"} as const;
export function GameplayPreviewArtwork({item,initialLoaded}:{item:PreviewArtworkDescriptor;initialLoaded?:boolean}){
  const [loaded,setLoaded]=useState<boolean|undefined>(initialLoaded);
  useEffect(()=>{if(initialLoaded!==undefined){setLoaded(initialLoaded);return;}let live=true;setLoaded(undefined);void decodePreviewArtwork(item.src).then(ok=>{if(live)setLoaded(ok);});return()=>{live=false;};},[item.src,initialLoaded]);
  const {details,outcome}=item;
  return <div className={styles.artwork} data-orientation={item.orientation} aria-label={item.label+(outcome?", "+outcome:"")}>
    {loaded===true?<CardArt className={styles.previewImage} src={item.src} cardType={item.cardType} presentation="landscape" alt={item.label} draggable={false} onError={()=>setLoaded(false)}/>:loaded===false?<article className={styles.placeholder}>
      <strong>{details.name}</strong><small>{[details.faction,details.type,details.cost].filter(Boolean).join(" · ")}</small>
      {details.stats&&<p>{details.stats}</p>}<p>{details.effect}</p><small>{details.mechanics}</small>
    </article>:<div className={styles.loading} aria-label={"Loading "+item.label}/>}
    {outcome&&<span className={styles.outcome} data-outcome={outcome} title={item.detail??outcome}><LucideIcon name={outcomeIcon[outcome]} size={48}/>{item.detail&&<small>{item.detail}</small>}</span>}
  </div>;
}
