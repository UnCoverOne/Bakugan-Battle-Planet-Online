"use client";

import {createContext,useCallback,useContext,useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent} from "react";
import {InspectorModal} from "../cards/InspectorModal";
import {LucideIcon} from "../design-system/LucideIcon";
import {OriginalImage} from "./OriginalImage";
import {constrainView,fitScale,MAX_IMAGE_ZOOM,swipeDirection,zoomImage,type ImageView,type Point,type Size} from "./imageViewerGeometry";
import styles from "./ImageViewer.module.css";

export type ImageViewerItem={id:string;src:string;alt:string;caption?:string};
type FocusRef={current:HTMLElement|null};
type GalleryContextValue={open:(id:string,trigger:HTMLElement)=>void};
const GalleryContext=createContext<GalleryContextValue|null>(null);

/** Each article/gallery owns its ordered images. Nested galleries stay independent. */
export function ImageViewerGallery({images,children}:{images:readonly ImageViewerItem[];children:ReactNode}){
  const [selected,setSelected]=useState<string|null>(null);
  const trigger=useRef<HTMLElement|null>(null);
  const available=images.filter(image=>Boolean(image.src));
  const index=available.findIndex(image=>image.id===selected);
  const open=useCallback((id:string,element:HTMLElement)=>{trigger.current=element;setSelected(id);},[]);
  const close=useCallback(()=>setSelected(null),[]);
  return <GalleryContext.Provider value={{open}}>
    {children}
    {index>=0&&<ImageViewer images={available} index={index} onSelect={next=>setSelected(available[next]?.id??null)} onClose={close} returnFocusRef={trigger}/>}
  </GalleryContext.Provider>;
}

/** An explicit image enlargement action, not an interceptor for arbitrary links. */
export function ImageViewerTrigger({image,className}:{image:ImageViewerItem;className?:string}){
  const gallery=useContext(GalleryContext);
  const trigger=useRef<HTMLButtonElement|null>(null);
  const [open,setOpen]=useState(false);
  return <>
    <button ref={trigger} type="button" className={className} data-image-viewer-trigger aria-haspopup="dialog"
      aria-label={"Enlarge image: "+(image.caption||image.alt||"Image")} onClick={event=>{
        if(gallery)gallery.open(image.id,event.currentTarget);else setOpen(true);
      }}>
      {image.caption&&<span>{image.caption}</span>}
      <OriginalImage loading="lazy" src={image.src} alt={image.alt}/>
    </button>
    {!gallery&&open&&<ImageViewer images={[image]} index={0} onSelect={()=>{}} onClose={()=>setOpen(false)} returnFocusRef={trigger}/>}
  </>;
}

export function ImageViewer({images,index,onSelect,onClose,returnFocusRef}:{images:readonly ImageViewerItem[];index:number;onSelect:(index:number)=>void;onClose:()=>void;returnFocusRef?:FocusRef}){
  const id=useId(),image=images[index];
  if(!image)return null;
  const navigate=(step:number)=>{const next=index+step;if(next>=0&&next<images.length)onSelect(next);};
  return <InspectorModal dataUi="image-viewer" titleId={id+"-title"} onClose={onClose} returnFocusRef={returnFocusRef} className={styles.panel}>
    <ViewerContent key={image.id+":"+image.src} image={image} index={index} total={images.length} titleId={id+"-title"} onClose={onClose} navigate={navigate}/>
  </InspectorModal>;
}

type Gesture={start:Point;pinched:boolean};
const emptySize={width:0,height:0};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
function ViewerContent({image,index,total,titleId,onClose,navigate}:{image:ImageViewerItem;index:number;total:number;titleId:string;onClose:()=>void;navigate:(step:number)=>void}){
  const viewportRef=useRef<HTMLDivElement|null>(null),closeRef=useRef<HTMLButtonElement|null>(null);
  const previousFit=useRef<number|null>(null);
  const [viewport,setViewport]=useState<Size>(emptySize),[natural,setNatural]=useState<Size>(emptySize);
  const [view,setView]=useState<ImageView>({scale:1,x:0,y:0}),[failed,setFailed]=useState(false),[dragging,setDragging]=useState(false);
  const current=useRef(view),pointers=useRef(new Map<number,Point>()),gesture=useRef<Gesture|null>(null);
  const ready=natural.width>0&&viewport.width>0&&!failed;
  const fitted=fitScale(natural,viewport);
  const apply=(next:ImageView)=>{const bounded=constrainView(next,natural,viewport);current.current=bounded;setView(bounded);};
  const fit=()=>apply({scale:fitted,x:0,y:0});
  const actual=()=>apply({scale:1,x:0,y:0});
  const zoom=(factor:number,anchor:Point={x:0,y:0})=>{if(ready)apply(zoomImage(current.current,current.current.scale*factor,anchor,natural,viewport));};
  useLayoutEffect(()=>{
    const node=viewportRef.current;if(!node)return;
    const measure=()=>{const width=node.clientWidth,height=node.clientHeight;setViewport(old=>old.width===width&&old.height===height?old:{width,height});};
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(!natural.width||!viewport.width)return;
    const nextFit=fitScale(natural,viewport);
    const wasFitted=previousFit.current===null||Math.abs(current.current.scale-previousFit.current)<.001;
    const next=wasFitted?{scale:nextFit,x:0,y:0}:constrainView(current.current,natural,viewport);
    previousFit.current=nextFit;
    current.current=next;setView(next);
  },[natural,viewport]);
  // Capture natural dimensions even when the original asset is already cached.
  const readImage=(node:HTMLImageElement)=>{const width=node.naturalWidth,height=node.naturalHeight;if(width&&height)setNatural(old=>old.width===width&&old.height===height?old:{width,height});};
  useEffect(()=>{const node=viewportRef.current?.querySelector("img");if(node?.complete)readImage(node);},[]);
  // Navigation replaces the per-image gesture state; keep focus inside the modal.
  useLayoutEffect(()=>{closeRef.current?.focus({preventScroll:true});},[]);
  const relative=(point:Point)=>{const bounds=viewportRef.current!.getBoundingClientRect();return {x:point.x-bounds.left-bounds.width/2,y:point.y-bounds.top-bounds.height/2};};
  const point=(event:ReactPointerEvent<HTMLDivElement>)=>({x:event.clientX,y:event.clientY});
  const down=(event:ReactPointerEvent<HTMLDivElement>)=>{
    if(!ready||event.button!==0||pointers.current.size>=2)return;
    const position=point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId,position);
    if(pointers.current.size===1)gesture.current={start:position,pinched:false};
    else if(gesture.current)gesture.current.pinched=true;
    setDragging(true);
  };
  const move=(event:ReactPointerEvent<HTMLDivElement>)=>{
    const previous=pointers.current.get(event.pointerId);if(!previous)return;
    const position=point(event),other=[...pointers.current.entries()].find(([id])=>id!==event.pointerId)?.[1];
    pointers.current.set(event.pointerId,position);
    if(other){
      const oldMid=midpoint(previous,other),newMid=midpoint(position,other);
      const oldDistance=distance(previous,other);
      if(oldDistance>0){
        const next=zoomImage(current.current,current.current.scale*distance(position,other)/oldDistance,relative(oldMid),natural,viewport);
        apply({...next,x:next.x+newMid.x-oldMid.x,y:next.y+newMid.y-oldMid.y});
      }
    }else{
      apply({...current.current,x:current.current.x+position.x-previous.x,y:current.current.y+position.y-previous.y});
    }
  };
  const end=(event:ReactPointerEvent<HTMLDivElement>,cancelled=false)=>{
    if(!pointers.current.delete(event.pointerId))return;
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    if(pointers.current.size)return;
    const action=gesture.current;gesture.current=null;setDragging(false);
    if(!cancelled&&event.pointerType==="touch"&&action&&!action.pinched&&current.current.scale<=fitted+.001){
      const step=swipeDirection(action.start,point(event));if(step)navigate(step);
    }
  };
  // Non-passive listener permits wheel zoom without scrolling the article.
  useEffect(()=>{
    const node=viewportRef.current;if(!node)return;
    const wheel=(event:WheelEvent)=>{
      if(!ready)return;
      event.preventDefault();
      const bounds=node.getBoundingClientRect();
      const anchor={x:event.clientX-bounds.left-bounds.width/2,y:event.clientY-bounds.top-bounds.height/2};
      const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?bounds.height:1);
      const next=zoomImage(current.current,current.current.scale*Math.exp(-delta*.002),anchor,natural,viewport);
      current.current=next;setView(next);
    };
    node.addEventListener("wheel",wheel,{passive:false});
    return()=>node.removeEventListener("wheel",wheel);
  },[natural,viewport,ready]);
  const keys=(event:ReactKeyboardEvent<HTMLDivElement>)=>{
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.shiftKey&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)){
      event.preventDefault();apply({...current.current,x:current.current.x+(event.key==="ArrowLeft"?40:event.key==="ArrowRight"?-40:0),y:current.current.y+(event.key==="ArrowUp"?40:event.key==="ArrowDown"?-40:0)});
    }else if(event.key==="ArrowLeft"||event.key==="ArrowRight"){
      event.preventDefault();navigate(event.key==="ArrowRight"?1:-1);
    }else if(event.key==="+"||event.key==="="||event.key==="-"){
      event.preventDefault();zoom(event.key==="-"?1/1.25:1.25);
    }else if(event.key==="0"){event.preventDefault();fit();}
  };
  return <div className={styles.content} onKeyDown={keys}>
    <header className={styles.header}>
      <h2 id={titleId}>Image viewer</h2>
      <span className={styles.counter} aria-live="polite">{index+1} / {total}</span>
      <button ref={closeRef} type="button" className={styles.control} aria-label="Close image viewer" title="Close (Esc)" onClick={onClose}><LucideIcon name="x"/></button>
    </header>
    <div className={styles.stage}>
      {total>1&&<button type="button" className={styles.previous+" "+styles.control} aria-label="Previous image" title="Previous image (←)" disabled={index===0} onClick={()=>navigate(-1)}><LucideIcon name="chevron-left"/></button>}
      <div ref={viewportRef} className={styles.viewport} data-image-viewport data-dragging={dragging||undefined}
        data-zoomed={ready&&view.scale>fitted+.001||undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={event=>end(event)} onPointerCancel={event=>end(event,true)} onLostPointerCapture={event=>end(event,true)}
        onDoubleClick={()=>view.scale>fitted+.001?fit():zoom(Math.max(2,1/fitted))}>
        {!failed&&<OriginalImage src={image.src} alt={image.alt} draggable={false} onLoad={event=>readImage(event.currentTarget)} onError={()=>setFailed(true)}
          className={styles.image} style={{width:natural.width||undefined,height:natural.height||undefined,visibility:ready?"visible":"hidden",transform:"translate(-50%, -50%) translate("+view.x+"px,"+view.y+"px) scale("+view.scale+")"}}/>}
        {!ready&&<span className={styles.status} role={failed?"alert":"status"}>{failed?"Unable to load image.":"Loading image…"}</span>}
      </div>
      {total>1&&<button type="button" className={styles.next+" "+styles.control} aria-label="Next image" title="Next image (→)" disabled={index===total-1} onClick={()=>navigate(1)}><LucideIcon name="chevron-right"/></button>}
    </div>
    <footer className={styles.footer}>
      {(image.caption||image.alt)&&<p className={styles.caption}>{image.caption||image.alt}</p>}
      <div className={styles.controls}>
        <button type="button" className={styles.control} disabled={!ready||view.scale<=fitted+.001} aria-label="Zoom out" title="Zoom out (−)" onClick={()=>zoom(1/1.25)}>−</button>
        <span className={styles.zoomValue} aria-live="polite">{ready?Math.round(view.scale*100)+"%":"—"}</span>
        <button type="button" className={styles.control} disabled={!ready||view.scale>=MAX_IMAGE_ZOOM} aria-label="Zoom in" title="Zoom in (+)" onClick={()=>zoom(1.25)}>+</button>
        <button type="button" className={styles.control} disabled={!ready} onClick={fit} title="Fit to screen (0)">Fit</button>
        <button type="button" className={styles.control} disabled={!ready} onClick={actual} aria-label="Actual size (100%)" title="Reset to original size">100%</button>
      </div>
    </footer>
  </div>;
}
