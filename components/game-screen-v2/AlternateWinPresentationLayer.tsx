"use client";
import {useLayoutEffect,useEffect,useRef,useState,type CSSProperties} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../lib/game";
import {OriginalImage} from "../media/OriginalImage";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMatchSelector} from "./matchStore";
import {useGameplayFocusLease} from "./GameplayFocusLayer";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {resolveAnchor,type MotionRect} from "./animation/geometry/boardAnchors";
import {VisibilityLeases} from "./animation/core/visibilityLeases";
import {resolveAlternateWin,alternateWinKey,ALTERNATE_WIN_SETTLED_EVENT,markAlternateWinSettled,alternateWinSettled,type AlternateWinCard} from "./alternateWinPresentation";
import styles from "./AlternateWinPresentationLayer.module.css";

type Props={match?:MatchState|null;presentationMode?:"live"|"replay";onPresentationStart?:()=>void;onPresentationEnd?:()=>void;playerId?:string;portalRoot?:HTMLElement|null};
const clamp=(p:number)=>Math.max(0,Math.min(1,p));
const ease=(p:number)=>1-Math.pow(1-clamp(p),3);
type Pose={left:number;top:number;width:number;height:number;rotation:number};
function mix(a:Pose,b:Pose,p:number):Pose{return {left:a.left+(b.left-a.left)*p,top:a.top+(b.top-a.top)*p,width:a.width+(b.width-a.width)*p,height:a.height+(b.height-a.height)*p,rotation:a.rotation*(1-p)};}
export function AlternateWinPresentationLayer({match:replayMatch,presentationMode="live",playerId,portalRoot,onPresentationStart,onPresentationEnd}:Props={}){
 const live=useMatchSelector(s=>({match:s.match,active:s.route==="match",playerId:s.playerId}));
 const replay=presentationMode==="replay",match=replay?replayMatch??null:live.active?live.match:null;
 const viewer=playerId??(replay?undefined:live.playerId)??match?.players[0]?.id;
 const definition=resolveAlternateWin(match),key=alternateWinKey(match);
 const initial=useRef(replay?key:""),runtime=useMotionRuntime(),reduced=useReducedMotion();
 const [root,setRoot]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>{setRoot(replay?portalRoot??null:document.body);},[replay,portalRoot]);
 const [scene,setScene]=useState<{key:string;elapsed:number;cards:AlternateWinCard[];origins:(MotionRect|null)[];board:DOMRect;offset:{left:number;top:number};winner:string}|null>(null);
 const [leases]=useState(()=>new VisibilityLeases());
 const cancelRef=useRef<(()=>void)|null>(null),done=useRef(""),serial=useRef(0);
 const latest=useRef(match);latest.current=match;
 const callbacks=useRef({onPresentationStart,onPresentationEnd});callbacks.current={onPresentationStart,onPresentationEnd};
 useLayoutEffect(()=>{
   const current=latest.current;
   if(!key||!definition||!current||!root||done.current===key||!replay&&alternateWinSettled(key)||replay&&initial.current===key)return;
   let ended=false,started=false;
   const end=()=>{if(started&&!ended){ended=true;callbacks.current.onPresentationEnd?.();}};
   const settle=()=>{end();done.current=key;setScene(null);if(!replay){markAlternateWinSettled(key);window.dispatchEvent(new CustomEvent(ALTERNATE_WIN_SETTLED_EVENT,{detail:key}));}};
   const board=root.querySelector<HTMLElement>('[data-gameplay-surface="true"]');
   if(!viewer||!board||document.hidden){settle();return;}
   const bounds=board.getBoundingClientRect();
   if(!bounds.width||!bounds.height){settle();return;}
   const cards=[...definition.requirements(current),definition.source(current)];
   const anchors=cards.map(c=>c.card?resolveAnchor({ownerId:current.winner!,zone:c.zone,cardId:c.card.id,slot:c.slot},viewer,root):null);
   const releases=anchors.map(a=>a?.element?.dataset.animationOwned==="true"?()=>undefined:leases.acquire(a?.element??null));
   const offset=replay?root.getBoundingClientRect():{left:0,top:0};
   const snapshot={key,cards,origins:anchors.map(a=>a?.rect??null),board:bounds,offset,winner:current.players.find(p=>p.id===current.winner)?.name??"Winning Brawler"};
   let disposed=false;
   const release=()=>releases.forEach(fn=>fn());
   setScene({...snapshot,elapsed:reduced?2800:0});
   if(replay){started=true;callbacks.current.onPresentationStart?.();}
   const cancel=runtime.schedule({id:"alternate-win:"+key+":"+ ++serial.current,resource:"gameplay:alternate-win",duration:reduced?definition.reducedDuration:definition.duration,essential:true,
     onFrame:p=>{if(!disposed)setScene({...snapshot,elapsed:reduced?2800:p*definition.duration});},
     onSettle:()=>{release();if(!disposed)settle();}
   });
   cancelRef.current=cancel;
   return()=>{disposed=true;cancel();release();end();cancelRef.current=null;};
 },[key,definition,root,viewer,replay,reduced,runtime,leases]);
 const active=Boolean(scene&&scene.key===key&&definition);
 useGameplayFocusLease("alternate-win:"+key,"strong",active&&Boolean(scene&&(reduced||scene.elapsed< (definition?.duration??0)-200)));
 useEffect(()=>{if(!active)return;const settled=(event:Event)=>{if((event as CustomEvent<string>).detail===key)cancelRef.current?.();};window.addEventListener(ALTERNATE_WIN_SETTLED_EVENT,settled);const handler=(e:KeyboardEvent)=>{if(!e.defaultPrevented&&e.key==="Escape"){e.preventDefault();cancelRef.current?.();}};window.addEventListener("keydown",handler,true);return()=>{window.removeEventListener("keydown",handler,true);window.removeEventListener(ALTERNATE_WIN_SETTLED_EVENT,settled);};},[active,key]);
 if(!active||!scene||!root||!definition)return null;
 const {board,offset,cards,origins,elapsed:t}=scene;
 const cx=board.left+board.width/2,cy=board.top+board.height/2;
 const n=cards.length-1,heroW=Math.min(105,board.width/(Math.max(1,n)*1.5+1),board.height*.19),sourceW=Math.min(160,board.width*.31,board.height*.29);
 const heroY=cy-board.height*.26,sourceY=cy+board.height*.015;
 const target=(i:number):Pose=>{const source=i===n,w=source?sourceW:heroW,h=w*1.4;return {left:(source?cx:cx+(i-(n-1)/2)*heroW*1.28)-w/2,top:(source?sourceY:heroY)-h/2,width:w,height:h,rotation:0};};
 const fade=reduced?1:clamp((definition.duration-t)/200);
 const position=(p:Pose)=>({left:p.left-offset.left,top:p.top-offset.top,width:p.width,height:p.height,transform:"rotate("+p.rotation+"deg)"});
 return createPortal(<div className={styles.layer} data-mode={presentationMode} data-alternate-win={definition.id} style={{"--alternate-accent":definition.accent,opacity:fade} as CSSProperties}>
   <div className={styles.heading} style={{left:cx-offset.left,top:board.top-offset.top+8}}>Alternate Win</div>
   <button className={styles.skip} style={{right:Math.max(8,(replay?root.clientWidth:window.innerWidth)-(board.right-offset.left)+8),top:board.top-offset.top+8}} onClick={()=>cancelRef.current?.()}>Skip</button>
   {cards.map((c,i)=>{
     const source=i===n,start=source?1650:400+i*100,progress=reduced?1:ease((t-start)/(source?650:600));
     const dest=target(i),origin=origins[i]??{...dest,top:dest.top+18};
     const pose=mix(origin,dest,progress);
     const confirmed=t>=1200+i*170;
     const opacity=source?1:1-.78*clamp((t-2450)/350);
     const impact=source&&!reduced?1+.075*Math.sin(Math.PI*clamp((t-2400)/300)):1;
     return <div key={i} className={styles.card} data-source={source} data-confirmed={!source&&confirmed} style={{...position(pose),opacity:reduced?1:origins[i]?opacity:opacity*clamp((t-start)/180),transform:"rotate("+pose.rotation+"deg) scale("+impact+")"}}>
       <AlternateCardFace key={c.art??c.name} card={c}/>
       {!source&&confirmed&&<span className={styles.confirm}>✓</span>}
     </div>;
   })}
   {!reduced&&definition.signature==="convergence"&&t>=1800&&t<2700&&<svg className={styles.energy} aria-hidden="true">
     {cards.slice(0,n).map((_,i)=>{const a=target(i),b=target(n),p=ease((t-1800-i*65)/550),x=a.left+a.width/2-offset.left,y=a.top+a.height-offset.top;return <line key={i} x1={x} y1={y} x2={x+(b.left+b.width/2-offset.left-x)*p} y2={y+(b.top+b.height/2-offset.top-y)*p} stroke="var(--alternate-accent)" strokeWidth="2" opacity={1-clamp((t-2450)/250)}/>;})}
   </svg>}
   {!reduced&&t>=2400&&t<2700&&<div className={styles.impact} style={{left:cx-offset.left,top:sourceY-offset.top,opacity:1-clamp((t-2400)/300),transform:"translate(-50%,-50%) scale("+(.5+2*clamp((t-2400)/300))+")"}}/>}
   <div className={styles.result} style={{left:cx-offset.left,top:sourceY+sourceW*.7-offset.top+8,opacity:reduced?1:clamp((t-2700)/250)}}>
     <small>{definition.title}</small><strong>Alternate Victory</strong><span>{scene.winner}</span>
   </div>
   <span className={styles.sr} role="status">{scene.winner} fulfilled {definition.title}'s alternate win condition.</span>
 </div>,root);
}

function AlternateCardFace({card}:{card:AlternateWinCard}){
 const [failed,setFailed]=useState(false);
 return card.art&&!failed?<OriginalImage src={card.art} alt={card.name} draggable={false} loading="eager" decoding="async" onError={()=>setFailed(true)}/>:<span>{card.name}</span>;
}
