"use client";
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from "react";
import type {ManagedPatch} from "../../lib/patch-notes-server";
import {articleTypeLabel} from "../../lib/patch-notes-presentation";
import {clamp,coverFraming,coverGeometry,DEFAULT_FRAMING,type CoverFraming,type Size} from "../../lib/article-framing";
import {OriginalImage} from "../media/OriginalImage";
import {PatchHeading} from "./PatchBody";
import {ArticleCardContents} from "./RelatedArticles";
import {AdminModal} from "./AdminModal";
import articleStyles from "../../app/(workspace)/updates/page.module.css";
import styles from "./ArticleFramingEditor.module.css";

const devices={Desktop:{page:1248,card:406},Tablet:{page:720,card:351},Mobile:{page:358,card:299}} as const;
type Device=keyof typeof devices;
type Target="banner"|"thumbnail";
type Pointer={x:number;y:number};
const sameSize=(a:Size,b:Size)=>a.width===b.width&&a.height===b.height;
function useMeasuredSize<T extends HTMLElement>() {
  const ref=useRef<T>(null);
  const [size,setSize]=useState<Size>({width:0,height:0});
  useLayoutEffect(()=>{
    const node=ref.current;if(!node)return;
    const measure=()=>{const next={width:node.clientWidth,height:node.clientHeight};setSize(old=>sameSize(old,next)?old:next);};
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  return [ref,size] as const;
}

/** Lay out at actual CSS-pixel width, then uniformly scale the finished result. */
export function ScaledArticleSurface({width,children,onFrameSize}:{width:number;children:ReactNode;onFrameSize?:(size:Size)=>void}) {
  const [outer,available]=useMeasuredSize<HTMLDivElement>();
  const inner=useRef<HTMLDivElement>(null);
  const [height,setHeight]=useState(0);
  useLayoutEffect(()=>{
    const node=inner.current;if(!node)return;
    const frame=node.querySelector<HTMLElement>("[data-article-image-frame]");
    const measure=()=>{setHeight(node.offsetHeight);if(frame)onFrameSize?.({width:frame.clientWidth,height:frame.clientHeight});};
    measure();const observer=new ResizeObserver(measure);observer.observe(node);if(frame)observer.observe(frame);
    return ()=>observer.disconnect();
  },[width,onFrameSize]);
  const scale=available.width?Math.min(1,available.width/width):1;
  return <div ref={outer} className={styles.previewViewport} style={{height:height?height*scale:undefined}}>
    <div ref={inner} className={styles.previewSurface} style={{width,transform:`scale(${scale})`}}>{children}</div>
  </div>;
}
export function ArticleDeviceSelector({device,onChange}:{device:Device;onChange:(device:Device)=>void}) {
  return <div className={styles.segmented} role="group" aria-label="Preview screen size">{(Object.keys(devices) as Device[]).map(name=><button type="button" data-bb-control="button" key={name} aria-pressed={device===name} onClick={()=>onChange(name)}>{name}</button>)}</div>;
}

/** Full article and revision previews use the same reference widths. */
export function ResponsiveArticlePreview({children}:{children:ReactNode}) {
  const [device,setDevice]=useState<Device>("Desktop");
  return <div className={styles.previewGroup}><ArticleDeviceSelector device={device} onChange={setDevice}/><ScaledArticleSurface width={devices[device].page}>{children}</ScaledArticleSurface></div>;
}

function CropWorkspace({src,alt,ratio,framing,onChange}:{src:string;alt:string;ratio:number;framing:CoverFraming;onChange:(next:CoverFraming)=>void}) {
  const [stage,size]=useMeasuredSize<HTMLDivElement>();
  const [natural,setNatural]=useState<Size>({width:0,height:0});
  const [failed,setFailed]=useState(false);
  const pointers=useRef(new Map<number,Pointer>());
  const gesture=useRef<{framing:CoverFraming;center:Pointer;distance:number}|null>(null);
  const ready=natural.width>0&&natural.height>0&&size.width>0&&size.height>0&&!failed;
  const fit=ready?Math.min(size.width*.94/natural.width,size.height*.94/natural.height):0;
  const frameWidth=Math.min(natural.width*fit,natural.height*fit*ratio);
  const frame={width:frameWidth,height:frameWidth/ratio};
  const geometry=ready?coverGeometry(natural,frame,framing):{width:0,height:0,left:0,top:0,overflowX:0,overflowY:0};
  const origin={x:(size.width-frame.width)/2,y:(size.height-frame.height)/2};
  const point=()=>{const [a,b]=[...pointers.current.values()];return b?{center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(a.x-b.x,a.y-b.y)}:{center:a,distance:0};};
  const begin=()=>{if(!pointers.current.size){gesture.current=null;return;}const p=point();gesture.current={...p,framing};};
  useEffect(()=>{
    const node=stage.current;if(!node)return;
    const wheel=(event:WheelEvent)=>{if(!ready)return;event.preventDefault();onChange({...framing,zoom:Math.round(clamp(framing.zoom+(event.deltaY<0?5:-5),100,250))});};
    node.addEventListener("wheel",wheel,{passive:false});return ()=>node.removeEventListener("wheel",wheel);
  },[stage,ready,framing,onChange]);
  function down(event:PointerEvent<HTMLDivElement>){
    if(!ready||event.button!==0||pointers.current.size>=2)return;
    event.preventDefault();event.currentTarget.focus();event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});begin();
  }
  function move(event:PointerEvent<HTMLDivElement>){
    const start=gesture.current;if(!start||!pointers.current.has(event.pointerId))return;
    pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});const p=point();
    const zoom=start.distance&&p.distance?Math.round(clamp(start.framing.zoom*p.distance/start.distance,100,250)):start.framing.zoom;
    const nextGeometry=coverGeometry(natural,frame,{...start.framing,zoom});
    const dx=p.center.x-start.center.x,dy=p.center.y-start.center.y;
    const x=nextGeometry.overflowX?clamp((start.framing.x/100*nextGeometry.overflowX-dx)/nextGeometry.overflowX*100,0,100):start.framing.x;
    const y=nextGeometry.overflowY?clamp((start.framing.y/100*nextGeometry.overflowY-dy)/nextGeometry.overflowY*100,0,100):start.framing.y;
    onChange({x,y,zoom});
  }
  function end(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(event.pointerId))return;
    begin();
  }
  return <div ref={stage} className={styles.stage} tabIndex={0} role="group" aria-label="Crop artwork. Drag or use arrow keys to reposition; plus and minus zoom." onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onKeyDown={event=>{const step=event.shiftKey?10:2;let next:CoverFraming|undefined;
      if(event.key==="ArrowLeft")next={...framing,x:clamp(framing.x+step,0,100)};
      if(event.key==="ArrowRight")next={...framing,x:clamp(framing.x-step,0,100)};
      if(event.key==="ArrowUp")next={...framing,y:clamp(framing.y+step,0,100)};
      if(event.key==="ArrowDown")next={...framing,y:clamp(framing.y-step,0,100)};
      if(event.key==="+"||event.key==="="||event.key==="-")next={...framing,zoom:clamp(framing.zoom+(event.key==="-"?-5:5),100,250)};
      if(next){event.preventDefault();onChange(next);}
    }}>
    <OriginalImage src={src} alt={alt} draggable={false} onLoad={event=>setNatural({width:event.currentTarget.naturalWidth,height:event.currentTarget.naturalHeight})} onError={()=>setFailed(true)} className={styles.artwork} style={{visibility:ready?"visible":"hidden",width:geometry.width,height:geometry.height,left:origin.x+geometry.left,top:origin.y+geometry.top}}/>
    {ready?<div aria-hidden="true" className={styles.cropFrame} style={{left:origin.x,top:origin.y,width:frame.width,height:frame.height}}><div className={styles.guides}/></div>:<span className={styles.stageStatus}>{failed?"Unable to load artwork.":"Loading artwork…"}</span>}
  </div>;
}

export function ArticleFramingEditor({patch,onClose,onApply}:{patch:ManagedPatch;onClose:()=>void;onApply:(framing:Pick<ManagedPatch,"bannerPosition"|"bannerPositionX"|"bannerZoom"|"thumbnailFraming">)=>void}) {
  const hasBanner=patch.bannerMode!=="cover";
  const [target,setTarget]=useState<Target>(hasBanner?"banner":"thumbnail");
  const [device,setDevice]=useState<Device>("Desktop");
  const [banner,setBanner]=useState(()=>coverFraming(patch));
  const [thumbnail,setThumbnail]=useState<CoverFraming|undefined>(()=>patch.thumbnailFraming);
  const [frameSize,setFrameSize]=useState<Size>({width:1248,height:380});
  const measureFrame=useCallback((size:Size)=>setFrameSize(old=>sameSize(old,size)?old:size),[]);
  const framing=target==="banner"?banner:thumbnail??banner;
  const change=(next:CoverFraming)=>{if(target==="banner")setBanner(next);else setThumbnail(next);};
  const nextPatch={...patch,bannerPositionX:banner.x,bannerPosition:banner.y,bannerZoom:banner.zoom,thumbnailFraming:thumbnail,title:patch.title||"Article title"};
  const ratio=frameSize.height>0?frameSize.width/frameSize.height:21/9;
  return <AdminModal title="Frame cover artwork" wide className={styles.dialog} contentClassName={styles.content} onClose={onClose}>
    <div className={styles.toolbar}>
      {hasBanner&&<div className={styles.segmented} role="group" aria-label="Artwork target"><button type="button" data-bb-control="button" aria-pressed={target==="banner"} onClick={()=>setTarget("banner")}>Article banner</button><button type="button" data-bb-control="button" aria-pressed={target==="thumbnail"} onClick={()=>setTarget("thumbnail")}>Article thumbnail</button></div>}
      <ArticleDeviceSelector device={device} onChange={setDevice}/>
    </div>
    <div className={styles.layout}>
      <section className={styles.editor}>
        <CropWorkspace key={patch.cover!.src} src={patch.cover!.src} alt={patch.cover!.alt} ratio={ratio} framing={framing} onChange={change}/>
        <p className={styles.hint}>Drag to reposition. Use the wheel, pinch or zoom control to enlarge the artwork.</p>
        <div className={styles.zoom}><label htmlFor="article-cover-zoom">Zoom</label><input id="article-cover-zoom" type="range" min={100} max={250} step={1} value={framing.zoom} onChange={e=>change({...framing,zoom:Number(e.target.value)})}/><output>{framing.zoom}%</output></div>
        <div className={styles.positions}>
          <label>Horizontal<input type="range" min={0} max={100} step={1} value={Math.round(framing.x)} onChange={e=>change({...framing,x:Number(e.target.value)})}/></label>
          <label>Vertical<input type="range" min={0} max={100} step={1} value={Math.round(framing.y)} onChange={e=>change({...framing,y:Number(e.target.value)})}/></label>
        </div>
        <div className={styles.resetRow}><button type="button" data-bb-control="button" onClick={()=>change({...DEFAULT_FRAMING})}>Reset framing</button>{target==="thumbnail"&&<label className={styles.inherit}><input type="checkbox" checked={!thumbnail} onChange={e=>setThumbnail(e.target.checked?undefined:{...banner})}/> Use banner framing</label>}</div>
      </section>
      <section className={styles.previewGroup}><h3>Live {target==="banner"?"article header":"article card"} preview</h3>
        <ScaledArticleSurface key={target} width={target==="banner"?devices[device].page:devices[device].card} onFrameSize={measureFrame}>
          {target==="banner"?<PatchHeading patch={nextPatch} framingPreview/>:<div className={articleStyles.relatedCard}><ArticleCardContents article={{...nextPatch,key:"preview",href:"",type:articleTypeLabel(patch.articleType),date:patch.publishedAt,cover:patch.cover!.src}}/></div>}
        </ScaledArticleSurface>
      </section>
    </div>
    <footer className={styles.footer}><button type="button" data-bb-control="button" onClick={onClose}>Cancel</button><button type="button" className="bb-button bb-button--primary" onClick={()=>onApply({bannerPositionX:banner.x,bannerPosition:banner.y,bannerZoom:banner.zoom,thumbnailFraming:thumbnail})}>Apply framing</button></footer>
  </AdminModal>;
}
