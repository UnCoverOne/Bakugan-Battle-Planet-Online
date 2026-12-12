"use client";
import {useState,type CSSProperties} from "react";
import type {GameCard} from "../../lib/game";
import {cardArtSource,CARD_ART_PLACEHOLDER} from "../../lib/content/card-art";
import {BAKUGAN_HEX_CLIP,BAKUGAN_HEX_WIDTH,BAKUGAN_HEX_HEIGHT,defaultIllustrationCrop,illustrationGeometry,type IllustrationCrop} from "../../lib/content/card-illustration";
import {fingerprintedAsset} from "../../lib/assets";
import {OriginalImage} from "../media/OriginalImage";
import {CardArt} from "./CardArt";
import {useIllustrationCrops} from "./illustrationCropStore";
import styles from "./CardToken.module.css";
export function CardToken({card,crop,className}:{card:Pick<GameCard,"catalogId"|"type"|"name"|"displayName"|"art"|"hasProvidedScan">;crop?:IllustrationCrop;className?:string}){
  const {records}=useIllustrationCrops();
  const override=crop??records[card.catalogId]?.crop;
  const source=cardArtSource(card,crop?"full":"thumbnail");
  const asset="/assets/cards/illustration/"+encodeURIComponent(card.catalogId)+".webp";
  const [failedAsset,setFailedAsset]=useState("");
  const [dimensions,setDimensions]=useState<{src:string;width:number;height:number;failed:boolean}|null>(null);
  const current=dimensions?.src===source?dimensions:null;
  const g=illustrationGeometry(current?.width||160,current?.height||224,card.type,override??defaultIllustrationCrop(card.type));
  const style:CSSProperties={width:g.imageWidth+"%",height:g.imageHeight+"%",left:g.imageLeft+"%",top:g.imageTop+"%"};
  const missing=current?.failed||source===CARD_ART_PLACEHOLDER;
  const generated=card.hasProvidedScan&&!override&&failedAsset!==asset;
  return <span className={[styles.token,className].filter(Boolean).join(" ")} style={{aspectRatio:BAKUGAN_HEX_WIDTH+" / "+BAKUGAN_HEX_HEIGHT,clipPath:BAKUGAN_HEX_CLIP}} role="img" aria-label={card.displayName||card.name}>
    <span className={styles.fallback} aria-hidden="true">{(card.displayName||card.name||"?").slice(0,1)}</span>
    {generated?<OriginalImage key={asset} src={fingerprintedAsset(asset)} className={styles.generated} alt="" draggable={false} onError={()=>setFailedAsset(asset)}/>:!missing&&<CardArt key={source} src={source} cardType={card.type} presentation="crop" className={styles.image} style={style} alt="" draggable={false} onLoad={event=>{const img=event.currentTarget;if(img.naturalWidth&&img.naturalHeight&&!img.src.includes(CARD_ART_PLACEHOLDER))setDimensions({src:source,width:img.naturalWidth,height:img.naturalHeight,failed:false});}} onError={()=>setDimensions({src:source,width:160,height:224,failed:true})}/>}
  </span>;
}
