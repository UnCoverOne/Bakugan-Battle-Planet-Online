"use client";
import {useRef,useState,type PointerEvent} from "react";
import type {GameCard} from "../../lib/game";
import {cardArtSource,cardArtworkRotation} from "../../lib/content/card-art";
import {defaultIllustrationCrop,illustrationGeometry,type IllustrationCrop} from "../../lib/content/card-illustration";
import {CardArt} from "./CardArt";
import {CardToken} from "./CardToken";
import {InspectorModal} from "./InspectorModal";
import {refreshIllustrationCrops,saveIllustrationCrop,useIllustrationCrops} from "./illustrationCropStore";
import styles from "./IllustrationCropEditor.module.css";
export function IllustrationCropEditor({card,onClose}:{card:GameCard;onClose:()=>void}){
  const store=useIllustrationCrops();
  const record=store.records[card.catalogId];
  return <InspectorModal dataUi="inspector-illustration-crop" titleId="illustration-crop-title" onClose={onClose} className={styles.dialog}>
    <header className={styles.header}><h2 id="illustration-crop-title">Edit illustration · {card.displayName}</h2><button data-bb-control="button" type="button" onClick={onClose}>Close</button></header>
    {store.status==="ready"?<CropForm key={card.catalogId} card={card} initialCrop={record?.crop??defaultIllustrationCrop(card.type)} revision={record?.revision??0} onClose={onClose}/>:<div className={styles.body}>{store.status==="error"?<><p>Crop settings could not be loaded.</p><button data-bb-control="button" type="button" onClick={()=>void refreshIllustrationCrops()}>Retry</button></>:<p role="status">Loading crop settings…</p>}</div>}
  </InspectorModal>;
}
function CropForm({card,initialCrop,revision,onClose}:{card:GameCard;initialCrop:IllustrationCrop;revision:number;onClose:()=>void}){
  const [crop,setCrop]=useState(initialCrop);
  const [size,setSize]=useState({width:160,height:224});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const stage=useRef<HTMLDivElement>(null);
  const drag=useRef<{mode:"move"|"size";x:number;y:number;crop:IllustrationCrop}|null>(null);
  const g=illustrationGeometry(size.width,size.height,card.type,crop);
  const flip=cardArtworkRotation(card.type)===-90;
  const defaults=defaultIllustrationCrop(card.type);
  function start(event:PointerEvent<SVGElement>,mode:"move"|"size"){
    if(busy)return;
    event.preventDefault();event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);
    drag.current={mode,x:event.clientX,y:event.clientY,crop:{width:g.width/g.orientedWidth,centerX:g.x/g.orientedWidth,centerY:g.y/g.orientedHeight}};
  }
  function move(event:PointerEvent<SVGElement>){
    const d=drag.current,bounds=stage.current?.getBoundingClientRect();if(!d||!bounds)return;
    const dx=(event.clientX-d.x)/bounds.width,dy=(event.clientY-d.y)/bounds.height;
    const next=d.mode==="move"?{...d.crop,centerX:Math.max(0,Math.min(1,d.crop.centerX+dx)),centerY:Math.max(0,Math.min(1,d.crop.centerY+dy))}:{...d.crop,width:Math.max(.15,Math.min(1,d.crop.width+2*dx))};
    const adjusted=illustrationGeometry(size.width,size.height,card.type,next);
    setCrop({width:adjusted.width/adjusted.orientedWidth,centerX:adjusted.x/adjusted.orientedWidth,centerY:adjusted.y/adjusted.orientedHeight});
  }
  async function save(){
    setBusy(true);setError("");
    try{const same=(["width","centerX","centerY"] as const).every(k=>Math.abs(crop[k]-defaults[k])<.000001);
      await saveIllustrationCrop(card.catalogId,same?null:crop,revision);onClose();
    }catch(e){setError(e instanceof Error?e.message:"Unable to save crop.");}finally{setBusy(false);}
  }
  const left=g.x-g.width/2,top=g.y-g.height/2;
  const points=[[left+g.width*.25,top],[left+g.width*.75,top],[left+g.width,g.y],[left+g.width*.75,top+g.height],[left+g.width*.25,top+g.height],[left,g.y]].map(p=>p.join(",")).join(" ");
  return <div className={styles.body}>
    <p>Move or resize the highlighted region. The original scan stays unchanged. Changes apply to this printing only.</p>
    <div className={styles.workspace}>
      <div className={styles.stage} ref={stage} style={{aspectRatio:g.orientedWidth/g.orientedHeight,maxWidth:flip?440:280}}>
        <CardArt src={cardArtSource(card)} cardType={card.type} presentation="crop" alt={card.displayName} draggable={false} onLoad={e=>{if(e.currentTarget.naturalWidth)setSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight});}} style={{width:100*size.width/g.orientedWidth+"%",height:100*size.height/g.orientedHeight+"%"}}/>
        <svg viewBox={`0 0 ${g.orientedWidth} ${g.orientedHeight}`} aria-hidden="true">
          <defs><mask id="crop-hole"><rect width="100%" height="100%" fill="white"/><polygon points={points} fill="black"/></mask></defs>
          <rect width="100%" height="100%" fill="rgba(0,0,0,.65)" mask="url(#crop-hole)"/>
          <polygon points={points} fill="transparent" stroke="white" vectorEffect="non-scaling-stroke" strokeWidth="2" className={styles.move} onPointerDown={e=>start(e,"move")} onPointerMove={move} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}/>
          <rect x={left+g.width-5} y={g.y-5} width="10" height="10" fill="white" className={styles.resize} onPointerDown={e=>start(e,"size")} onPointerMove={move} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}/>
        </svg>
      </div>
      <div className={styles.controls}>
        {(["width","centerX","centerY"] as const).map((field,index)=><label key={field}>{["Crop width","Horizontal position","Vertical position"][index]} <output>{Math.round(crop[field]*1000)/10}%</output><input type="range" min={field==="width"?.15:0} max={1} step={.005} value={crop[field]} disabled={busy} onChange={e=>setCrop(old=>({...old,[field]:Number(e.target.value)}))}/></label>)}
        <div className={styles.previews}><div><div style={{width:64}}><CardToken card={card} crop={crop}/></div>Event log</div><div><div style={{width:80}}><CardToken card={card} crop={crop}/></div>Batch</div></div>
        <button data-bb-control="button" type="button" disabled={busy} onClick={()=>setCrop(defaults)}>Reset to default</button>
      </div>
    </div>
    {error&&<p role="alert">{error}</p>}
    <footer className={styles.actions}><button data-bb-control="button" type="button" disabled={busy} onClick={onClose}>Cancel</button><button data-bb-control="button" type="button" disabled={busy} onClick={()=>void save()}>{busy?"Saving…":"Save illustration"}</button></footer>
  </div>;
}
