"use client";
import {useEffect,useRef} from "react";
import {createPortal} from "react-dom";
import type {ChoiceField} from "../../lib/rules/choices";
import {canToggleTarget,fieldRepresentation,targetRepresentations,TARGET_REPRESENTATION_SELECTOR,type TargetRepresentation} from "./targetingState";
import styles from "./TargetingLayer.module.css";

type Session={id:string;field:ChoiceField;selected:readonly string[];sourceId:string;sourceEffectId?:string;sourceKind?:"card"|"bakugan"|"player"|"core";nativeRoll?:boolean;busy:boolean;toggle:(id:string)=>void};
type Mark={element:Element;representation:TargetRepresentation;valid:boolean;selected:boolean};
const attrNames=["role","tabindex","aria-pressed","aria-label","aria-disabled"] as const;
const SVG="http://www.w3.org/2000/svg";
function rendered(element:Element){
  const r=element.getBoundingClientRect();
  return element.isConnected&&r.width>1&&r.height>1&&getComputedStyle(element).visibility!=="hidden";
}
function visible(element:Element){
  if(!rendered(element))return false;
  const r=element.getBoundingClientRect();
  if(r.bottom<0||r.right<0||r.top>innerHeight||r.left>innerWidth)return false;
  for(let parent=element.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
    const css=getComputedStyle(parent);
    if(!/(auto|scroll|hidden|clip)/.test(css.overflowX+" "+css.overflowY))continue;
    const p=parent.getBoundingClientRect();
    if(/(auto|scroll|hidden|clip)/.test(css.overflowX)&&(r.left<p.left-2||r.right>p.right+2))return false;
    if(/(auto|scroll|hidden|clip)/.test(css.overflowY)&&(r.top<p.top-2||r.bottom>p.bottom+2))return false;
  }
  return true;
}
function edge(rect:DOMRect,x:number,y:number){
  const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,dx=x-cx,dy=y-cy;
  const scale=1/Math.max(Math.abs(dx)/(rect.width/2||1),Math.abs(dy)/(rect.height/2||1),1);
  return [cx+dx*scale,cy+dy*scale];
}
export function TargetingLayer({session}:{session:Session|null}){
  const svgRef=useRef<SVGSVGElement>(null);
  const latest=useRef(session);latest.current=session;
  const rescanner=useRef<()=>void>(undefined);
  const sessionId=session?.id;
  useEffect(()=>{
    if(!sessionId)return;
    const root=document.documentElement,overlay=svgRef.current;
    const marks=new Map<Element,Mark>();
    const originals=new Map<Element,Map<string,string|null>>();
    let hovered:Element|null=null,frame=0,dirty=true,lastDrawing="";
    const restore=(element:Element)=>{
      for(const [name,value] of originals.get(element)??[]){if(value===null)element.removeAttribute(name);else element.setAttribute(name,value);}
      for(const name of ["data-target-candidate","data-target-valid","data-target-selected","data-target-identity"])element.removeAttribute(name);
      originals.delete(element);marks.delete(element);
    };
    const scan=()=>{
      const current=latest.current;if(!current)return;
      const seen=new Set<Element>();
      const legal=new Map(current.field.options.filter(o=>!o.disabled).map(o=>[o.id,o]));
      // Deduplicate nested copies of the same identity, such as a figure and its image.
      for(const element of document.querySelectorAll(TARGET_REPRESENTATION_SELECTOR)){
        const representation=fieldRepresentation(current.field,targetRepresentations(element));
        if(!representation||!rendered(element))continue;
        if(element.parentElement?.closest("[data-target-candidate]")&&[...marks.values()].some(m=>m.element!==element&&m.element.contains(element)&&m.representation.identity.id===representation.identity.id))continue;
        seen.add(element);
        const id=representation.identity.id,valid=legal.has(id)&&canToggleTarget(current.field,current.selected,id),selected=current.selected.includes(id);
        if(!originals.has(element))originals.set(element,new Map(attrNames.map(name=>[name,element.getAttribute(name)])));
        marks.set(element,{element,representation,valid,selected});
        element.setAttribute("data-target-candidate","true");
        element.setAttribute("data-target-valid",String(valid));
        element.setAttribute("data-target-selected",String(selected));
        element.setAttribute("data-target-identity",id);
        element.setAttribute("tabindex",valid&&!current.busy?"0":"-1");
        if(valid){element.setAttribute("role","button");element.setAttribute("aria-pressed",String(selected));element.setAttribute("aria-label",legal.get(id)!.label+(selected?", selected":""));element.setAttribute("aria-disabled",String(current.busy||!canToggleTarget(current.field,current.selected,id)));}
      }
      for(const el of originals.keys())if(!seen.has(el))restore(el);
      dirty=false;
    };
    const activate=(event:Event)=>{
      const current=latest.current;
      if(!current||!(event.target instanceof Element))return;
      const target=event.target.closest("[data-target-candidate]");
      if(!target)return;
      const mark=marks.get(target);if(!mark)return;
      event.preventDefault();event.stopPropagation();
      if(mark.valid&&!current.busy&&canToggleTarget(current.field,current.selected,mark.representation.identity.id))current.toggle(mark.representation.identity.id);
    };
    const key=(event:KeyboardEvent)=>{if(event.key==="Enter"||event.key===" "){if(event.repeat){if(event.target instanceof Element&&event.target.closest("[data-target-candidate]"))event.preventDefault();return;}activate(event);}};
    let touchStart=0,touchTarget:Element|null=null;
    const down=(event:PointerEvent)=>{if(event.pointerType==="touch"){touchStart=performance.now();touchTarget=event.target instanceof Element?event.target.closest("[data-target-candidate]"):null;}};
    const click=(event:MouseEvent)=>{
      if(touchTarget&&performance.now()-touchStart>450&&event.target instanceof Element&&touchTarget.contains(event.target)){event.preventDefault();event.stopPropagation();touchTarget=null;return;}
      touchTarget=null;activate(event);
    };
    const over=(event:PointerEvent)=>{hovered=event.target instanceof Element?event.target.closest("[data-target-candidate]"):null;};
    const out=(event:PointerEvent)=>{if(!(event.relatedTarget instanceof Element)||!hovered?.contains(event.relatedTarget))hovered=null;};
    const draw=()=>{
      const current=latest.current,svg=svgRef.current;
      if(!current||!svg)return;
      if(dirty)scan();
      const nodes:SVGElement[]=[];
      const candidates=[...marks.values()].filter(m=>visible(m.element));
      const modal=document.querySelector('[data-card-zone-browser="true"][data-zone-targeting="true"]');
      const usable=(el:Element)=>visible(el)&&(!modal||modal.contains(el))&&!el.closest('[data-batch-pass-through="true"]');
      const sourceElements=Array.from(document.querySelectorAll(TARGET_REPRESENTATION_SELECTOR));
      const usableSource=sourceElements.find(el=>usable(el)&&current.sourceEffectId&&el.getAttribute("data-rule-object-id")===current.sourceEffectId)
        ??sourceElements.find(el=>usable(el)&&targetRepresentations(el).some(r=>r.identity.kind===(current.sourceKind??"card")&&r.identity.id===current.sourceId))
        ??Array.from(document.querySelectorAll("[data-target-source-proxy]")).find(el=>usable(el)&&el.getAttribute("data-target-source-proxy")===current.sourceId);
      const make=(tag:string,attrs:Record<string,string>)=>{const el=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);nodes.push(el);return el;};
      const outline=(rect:DOMRect,shape:"hex"|"rect",color:string,selected=false)=>{
        const x=rect.x-2,y=rect.y-2,w=rect.width+4,h=rect.height+4;
        const attrs={fill:"none",stroke:color,"stroke-width":selected?"2.5":"1.5","vector-effect":"non-scaling-stroke"};
        if(shape==="hex")make("polygon",{...attrs,points:`${x+w*.25},${y} ${x+w*.75},${y} ${x+w},${y+h*.5} ${x+w*.75},${y+h} ${x+w*.25},${y+h} ${x},${y+h*.5}`});
        else make("rect",{...attrs,x:String(x),y:String(y),width:String(w),height:String(h)});
      };
      if(usableSource&&!current.nativeRoll){const r=usableSource.getBoundingClientRect();outline(r,usableSource.hasAttribute("data-target-source-proxy")||targetRepresentations(usableSource).some(x=>x.shape==="hex")?"hex":"rect","var(--bb-link)");}
      for(const m of candidates){
        if(!m.valid||modal&&!modal.contains(m.element))continue;
        const r=m.element.getBoundingClientRect(),selected=current.selected.includes(m.representation.identity.id),hot=m.element===hovered;
        const color=selected?"var(--bb-aurelus)":"var(--bb-text)";
        if(!current.nativeRoll&&usableSource&&usableSource!==m.element&&(selected||hot)){
          const from=usableSource.getBoundingClientRect();
          const [x1,y1]=edge(from,r.x+r.width/2,r.y+r.height/2),[x2,y2]=edge(r,from.x+from.width/2,from.y+from.height/2);
          const d=`M ${x1} ${y1} L ${x2} ${y2}`;
          make("path",{...(selected?{pathLength:"1","data-confirmed-arrow":"true"}:{}),d,fill:"none",stroke:color,"stroke-width":selected?"2":"1.5","stroke-dasharray":selected?"none":"5 5"});
          const angle=Math.atan2(y2-y1,x2-x1),a=angle+.52,b=angle-.52;
          make("path",{d:`M ${x2-8*Math.cos(a)} ${y2-8*Math.sin(a)} L ${x2} ${y2} L ${x2-8*Math.cos(b)} ${y2-8*Math.sin(b)}`,fill:"none",stroke:color,"stroke-width":"2"});
        }
        const nativeCore=m.element.hasAttribute("data-native-core-outline");
        if(!nativeCore)outline(r,m.representation.shape,color,selected);
        if(selected&&!nativeCore){
          const cx=r.right-9,cy=r.bottom-9;
          make("circle",{cx:String(cx),cy:String(cy),r:"9",fill:"var(--bb-nav)",stroke:color,"stroke-width":"1.5"});
          make("path",{d:`M ${cx-4} ${cy} l 3 3 5 -6`,stroke:color,"stroke-width":"2",fill:"none"});
        }
      }
      const drawing=nodes.map(node=>node.outerHTML).join("");
      if(drawing!==lastDrawing){svg.replaceChildren(...nodes);lastDrawing=drawing;}
      frame=requestAnimationFrame(draw);
    };
    root.dataset.targetingActive="true";
    const observer=new MutationObserver(records=>{if(records.some(r=>!(svgRef.current?.contains(r.target))))dirty=true;});
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["data-card-id","data-rule-object-id","data-bakugan-id","data-core-cell","data-target-player-id","data-zone-kind","data-zone-owner","data-batch-pass-through"]});
    document.addEventListener("click",click,true);document.addEventListener("keydown",key,true);document.addEventListener("pointerdown",down,true);document.addEventListener("pointerover",over,true);document.addEventListener("pointerout",out,true);
    const rescan=()=>{dirty=true;};rescanner.current=rescan;
    window.addEventListener("resize",rescan);document.addEventListener("scroll",rescan,true);
    scan();frame=requestAnimationFrame(draw);
    return()=>{if(rescanner.current===rescan)rescanner.current=undefined;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener("resize",rescan);document.removeEventListener("scroll",rescan,true);document.removeEventListener("click",click,true);document.removeEventListener("keydown",key,true);document.removeEventListener("pointerdown",down,true);document.removeEventListener("pointerover",over,true);document.removeEventListener("pointerout",out,true);delete root.dataset.targetingActive;for(const element of originals.keys())restore(element);overlay?.replaceChildren();};
  },[sessionId]);
  useEffect(()=>{rescanner.current?.();},[session?.field,session?.selected,session?.busy]);
  return session&&typeof document!=="undefined"?createPortal(<svg ref={svgRef} className={styles.overlay} aria-hidden="true"/>,document.body):null;
}
