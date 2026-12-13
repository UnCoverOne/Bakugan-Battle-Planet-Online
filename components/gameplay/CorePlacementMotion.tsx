"use client";
import {useCallback,useLayoutEffect,useRef,useState,type RefObject} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../lib/game";
import {useReducedMotion} from "../application/useReducedMotion";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import {eventsOf,type PresentationEvent} from "./animation/events/presentationEvents";
import {coreMovementDefinition,coreMovementTiming,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import type {PresentationResources} from "./animation/core/motionRuntime";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {CORE_PLACEMENT_MOTION,placementView} from "./corePlacementState";
import type {CorePlacementAnchor} from "./corePlacementMovements";
import type {CoreRect,PlacementOrigin} from "./useCorePlacement";
import styles from "./CorePlacementMotion.module.css";

type Observation={match:MatchState;viewer:string;anchors:Map<string,CoreRect>};
type Destination={rect:CoreRect;element?:Element};
type Flight={sprite:HTMLImageElement;cancel:()=>void};
const anchorKey=(kind:string,key:string)=>kind+":"+key;
const rectOf=(element:Element):CoreRect=>{const {left,top,width,height}=element.getBoundingClientRect();return {left,top,width,height};};
const visible=(rect:CoreRect)=>rect.width>0&&rect.height>0&&Number.isFinite(rect.left+rect.top+rect.width+rect.height);
const find=(root:HTMLElement|Document,attribute:string,value:string)=>Array.from(root.querySelectorAll<Element>("["+attribute+"]")).find(node=>node.getAttribute(attribute)===value);
const center=(rect:CoreRect)=>({x:rect.left+rect.width/2,y:rect.top+rect.height/2});

export function CorePlacementMotion({match,playerId,region,playArea,mode,portalRoot,origin,blocked=false}:{
  match:MatchState|null;playerId?:string;region:HTMLElement|null;playArea:HTMLElement|null;mode:"live"|"replay";portalRoot?:HTMLElement|null;
  origin?:RefObject<PlacementOrigin|null>;blocked?:boolean;
}){
  const runtime=useMotionRuntime(),reduced=useReducedMotion(),transition=usePresentationTransition();
  const [liveRoot,setLiveRoot]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>{if(mode==="live")setLiveRoot(document.body);},[mode]);
  const root=mode==="live"?liveRoot:portalRoot??null;
  const overlay=useRef<HTMLDivElement>(null),previous=useRef<Observation|null>(null),active=useRef(new Map<string,Flight>());
  const latest=useRef({match,playerId,region,playArea,mode,root,blocked});latest.current={match,playerId,region,playArea,mode,root,blocked};
  const resolve=useCallback((anchor:CorePlacementAnchor):Destination|null=>{
    const current=latest.current,board=current.playArea,matrix=current.region;
    if(!board||!matrix||!board.isConnected)return null;
    let element:Element|undefined;
    if(anchor.kind==="rail")element=find(board,"data-placement-core-id",anchor.key);
    if(anchor.kind==="field")element=find(matrix,"data-placement-field-cell",anchor.key)?.querySelector("image")??undefined;
    if(anchor.kind==="held")element=Array.from(board.querySelectorAll("[data-core-zone-id] [data-core-cell]")).find(node=>node.getAttribute("data-core-cell")===anchor.key);
    if(element){const rect=rectOf(element);return visible(rect)?{rect,element}:null;}
    if(anchor.kind!=="player")return null;
    const viewer=current.playerId??current.match?.players[0]?.id,local=anchor.actorId===viewer;
    const player=current.mode==="live"?Array.from(document.querySelectorAll<HTMLElement>("[data-hud-region][data-target-player-id]")).find(element=>element.dataset.targetPlayerId===anchor.actorId):undefined;
    const bounds=player?rectOf(player):rectOf(board);
    const size=Math.max(24,Math.min(48,bounds.width*.12,bounds.height*(player ? .8 : .2)));
    if(!visible(bounds))return null;
    return {rect:{left:bounds.left+bounds.width/2-size/2,top:player?bounds.top+bounds.height/2-size/2:local?bounds.top+bounds.height-size:bounds.top,width:size,height:size}};
  },[]);
  const capture=useCallback((snapshot:MatchState)=>{
    const map=new Map<string,CoreRect>();
    const board=latest.current.playArea;if(!board)return map;
    for(const element of Array.from(board.querySelectorAll("[data-placement-core-id]"))){
      const key=element.getAttribute("data-placement-core-id"),rect=rectOf(element);
      if(key&&visible(rect))map.set(anchorKey("rail",key),rect);
    }
    for(const element of Array.from(board.querySelectorAll("[data-core-zone-id] [data-core-cell]"))){
      const key=element.getAttribute("data-core-cell"),rect=rectOf(element);
      if(key&&visible(rect)&&getComputedStyle(element).visibility!=="hidden")map.set(anchorKey("held",key),rect);
    }
    for(const image of Array.from(board.querySelectorAll("[data-placement-field-cell] image"))){
      const cell=image.parentElement?.getAttribute("data-placement-field-cell");
      if(cell)map.set(anchorKey("field",cell),rectOf(image));
    }
    for(const player of snapshot.players){
      const point=resolve({kind:"player",key:player.id,actorId:player.id});
      if(point)map.set(anchorKey("player",player.id),point.rect);
    }
    return map;
  },[resolve]);
  const settleAll=()=>{for(const flight of [...active.current.values()])flight.cancel();active.current.clear();};
  const animate=useCallback((event:PresentationEvent<"core-movement">,old:Observation)=>{
    const {movement}=event.payload;
    const parent=overlay.current;if(!parent)return;
    const destination=resolve(movement.to);if(!destination)return;
    const view=placementView(old.match,old.viewer);
    const drag=origin?.current;
    const dragMatches=movement.kind==="place"&&drag&&view&&drag.scope===view.scope&&drag.version===old.match.version&&drag.itemKey===movement.itemKey&&drag.cell===movement.cell;
    const existing=active.current.get(movement.resource);
    const prior=existing?rectOf(existing.sprite):null;
    const source=dragMatches&&drag.dragged?drag.rect:prior&&visible(prior)?prior:dragMatches?drag.rect:old.anchors.get(anchorKey(movement.from.kind,movement.from.key))??
      (movement.kind==="transfer"?undefined:old.anchors.get(anchorKey("player",movement.from.actorId)));
    if(!source||!visible(source))return;
    if(dragMatches&&origin)origin.current=null;
    existing?.cancel();
    const sprite=document.createElement("img");
    sprite.alt="";sprite.draggable=false;sprite.className=styles.sprite;sprite.src=movement.sourceArt;
    let leased:Element|undefined,settled=false,front=true;
    let releaseClaim:()=>void=()=>{};
    let claim:PresentationResources["hide"]=()=>()=>{};
    const release=()=>{releaseClaim();releaseClaim=()=>{};leased=undefined;};
    const lease=(element?:Element)=>{if(element===leased)return;release();if(element){leased=element;releaseClaim=claim(element,"data-placement-motion-owned",movement.id);}};
    const cleanup=()=>{if(settled)return;settled=true;release();sprite.remove();if(active.current.get(movement.resource)?.sprite===sprite)active.current.delete(movement.resource);};
    const {duration,travel}=coreMovementTiming(movement);
    const from=center(source);
    const paint=(progress:number)=>{
      const target=resolve(movement.to);
      if(!target){active.current.get(movement.resource)?.cancel();cleanup();return;}
      lease(target.element);
      const elapsed=progress*duration,t=Math.min(1,elapsed/travel),ease=1-(1-t)**3,point=center(target.rect);
      const base=parent.getBoundingClientRect();
      const width=source.width+(target.rect.width-source.width)*ease,height=source.height+(target.rect.height-source.height)*ease;
      const flip=movement.sourceArt!==movement.destinationArt;
      if(flip&&t>=.5&&front){sprite.src=movement.destinationArt;front=false;}
      const sx=flip?Math.max(.035,Math.abs(Math.cos(Math.PI*t))):1;
      const landing=movement.kind==="place"&&elapsed>travel?1+.045*Math.sin(Math.PI*Math.min(1,(elapsed-travel)/CORE_PLACEMENT_MOTION.land)):1;
      Object.assign(sprite.style,{left:(from.x+(point.x-from.x)*ease-base.left-width/2)+"px",top:(from.y+(point.y-from.y)*ease-base.top-height/2)+"px",width:width+"px",height:height+"px",transform:"scale("+sx*landing+","+landing+")"});
    };
    const entry:Flight={sprite,cancel:cleanup};active.current.set(movement.resource,entry);
    const cancel=dispatchPresentation(runtime,coreMovementDefinition,event,{reduced},{acquire:scope=>{claim=scope.hide;scope.own(cleanup);parent.appendChild(sprite);lease(destination.element);},onFrame:paint,onSettle:cleanup});
    entry.cancel=()=>{cancel();cleanup();};
    if(settled)cancel();
    else sprite.onerror=entry.cancel;
  },[resolve,runtime,origin,reduced]);
  useLayoutEffect(()=>{
    if(!match||!playerId&&!match.players.length||!region||!playArea||!root||!overlay.current){settleAll();previous.current=null;return;}
    if(blocked)return;
    const viewer=playerId??match.players[0].id,old=previous.current;
    const newScope=old&&(old.match.id!==match.id||old.match.gameNumber!==match.gameNumber||old.viewer!==viewer);
    if(newScope||reduced||match.phase==="result"||old&&match.version<old.match.version){settleAll();}
    else if(old&&match.version!==old.match.version){
      if(transition.continuity!=="adjacent"||transition.previousVersion!==old.match.version)settleAll();
      else for(const event of eventsOf(transition,"core-movement"))animate(event,old);
    }
    previous.current={match,viewer,anchors:capture(match)};
    if(origin?.current&&origin.current.version!==match.version)origin.current=null;
  },[match, playerId, region, playArea, mode, root, blocked, reduced, runtime, transition, capture, origin, animate]);
  useLayoutEffect(()=>{
    if(!playArea)return;
    const refresh=()=>{const old=previous.current;if(old&&latest.current.match?.version===old.match.version)old.anchors=capture(old.match);};
    const observer=new ResizeObserver(refresh);observer.observe(playArea);
    window.addEventListener("resize",refresh);
    return()=>{observer.disconnect();window.removeEventListener("resize",refresh);};
  },[capture, playArea]);
  useLayoutEffect(()=>()=>{settleAll();previous.current=null;},[runtime,root]);
  if(!root)return null;
  return createPortal(<div ref={overlay} className={styles.overlay} data-mode={mode} aria-hidden="true"/>,root);
}
