"use client";
import {useLayoutEffect,useRef} from "react";
import type {MatchState} from "../../../lib/game";
import {useMotionRuntime} from "./core/useMotionRuntime";
import {usePresentationTransition} from "./events/PresentationEventsProvider";
import {eventsOf,type PresentationTransition} from "./events/presentationEvents";
import {cardMovementTiming} from "./definitions/presentationDefinitions";
import {motionTime as time,playAccents,type Accent} from "./primitives/elementMotion";

type Root=Document|HTMLElement;
const values="[data-counter-shape],[data-brawl-stat],[data-damage-value],[data-progression-round],[data-won],[data-evo-stack],[data-hud-region=context] [role], [data-slot] button[data-action]";
const layout="[data-zone-kind=hero] [data-card-id],[data-zone-kind=energy] [data-card-id],[data-zone-kind=baku-gear] [data-card-id],[data-evo-stack] img,[data-placement-core-id],[data-core-zone-id] [data-core-cell]";
const zoneSelector="[data-zone-kind=character-card]";

function capture(root:Root){
  const labels=new Map<Element,string>(),positions=new Map<HTMLElement,{left:number;top:number}>(),
    fan=new Map<HTMLElement,string>(),faces=new Map<string,string>();
  for(const node of root.querySelectorAll(values)){
    labels.set(node,node.getAttribute("data-won")??node.getAttribute("data-evo-count")??node.textContent??"");
  }
  for(const node of root.querySelectorAll<HTMLElement>("[data-zone-kind=hand] li")){
    fan.set(node,node.style.getPropertyValue("--hand-rotation"));
  }
  for(const node of root.querySelectorAll<HTMLElement>(layout)){
    const slot=node.matches("[data-core-cell],[data-placement-core-id]")?node.parentElement:node;
    if(slot)positions.set(slot,{left:slot.offsetLeft,top:slot.offsetTop});
  }
  for(const zone of root.querySelectorAll<HTMLElement>(zoneSelector)){
    const image=zone.querySelector<HTMLImageElement>(":scope > img");
    if(image&&zone.dataset.bakuganId)faces.set(zone.dataset.bakuganId,image.src);
  }
  const markers=new Map<Element,{index:number;left:number;target:HTMLElement}>();
  for(const row of root.querySelectorAll("[data-progression-row]")){
    const cell=row.querySelector<HTMLElement>("[data-active=true]");
    const target=cell?.querySelector<HTMLElement>("span");
    if(cell&&target&&cell.parentElement){
      markers.set(row,{index:Array.from(cell.parentElement.children).indexOf(cell),left:cell.offsetLeft,target});
    }
  }
  return {labels,positions,fan,faces,markers};
}
type Snapshot=ReturnType<typeof capture>;

function feedback(previous:Snapshot,next:Snapshot){
  const items:Accent[]=[];
  for(const [target,value] of next.labels){
    const was=previous.labels.get(target);
    if(was===undefined||was===value||value==="false")continue;
    if(target.matches("[data-action],[role]")&&!target.hasAttribute("data-counter-shape")){
      items.push({target,duration:120,frames:[{opacity:.55},{opacity:1}]});
      continue;
    }
    const stat=target.hasAttribute("data-brawl-stat");
    const loss=Number(value.replaceAll(",",""))<Number(was.replaceAll(",",""));
    items.push({target,duration:stat?time.panel:time.settle,frames:[
      {scale:"1"},{scale:stat?"1.06":"1.1",offset:.32,...(stat?{color:loss?"var(--bb-pyrus)":"var(--bb-aurelus)"}:{})},{scale:"1"},
    ]});
  }
  for(const [row,marker] of next.markers){
    const was=previous.markers.get(row);
    if(was&&marker.index===was.index+1){
      items.push({target:marker.target,duration:time.settle,
        frames:[{translate:(was.left-marker.left)+"px 0px"},{translate:"0px 0px"}]});
    }
  }
  for(const [target,angle] of next.fan){
    const old=previous.fan.get(target);
    if(!old||angle===old||target.matches("[data-hand-dragging],[data-animation-owned]"))continue;
    // Rotate about the actual fan origin. Never move the hover/drag surface independently.
    const pose=(rotation:string)=>({transform:"translateX(-50%) rotate("+rotation+")"});
    items.push({target,frames:[pose(old),pose(angle)],duration:time.reflow});
  }
  for(const [target,pos] of next.positions){
    const old=previous.positions.get(target);
    if(!old||target.closest("[data-animation-owned],[data-placement-motion-owned]"))continue;
    const dx=old.left-pos.left,dy=old.top-pos.top;
    if(dx||dy)items.push({target,duration:time.settle,frames:[{translate:dx+"px "+dy+"px"},{translate:"0px 0px"}]});
  }
  return items;
}

function characterAccents(root:Root,previous:Snapshot,transition:PresentationTransition,items:Accent[]){
  const zones=Array.from(root.querySelectorAll<HTMLElement>(zoneSelector));
  for(const {payload} of eventsOf(transition,"bakugan-fusion")){
    const zone=zones.find(el=>el.dataset.bakuganId===payload.bakuganId);
    const face=zone?.querySelector<HTMLImageElement>(":scope > img");
    const old=previous.faces.get(payload.bakuganId);
    if(!zone||!face||!old||face.src===old||zone.dataset.evoTopId)continue;
    const back=new Image();
    back.src=old;back.alt="";back.className=face.className;
    back.setAttribute("aria-hidden","true");
    const duration=payload.fused?time.fusion:time.reverseFusion;
    const direction=payload.fused?1:-1;
    const side=(angle:number)=>({transform:"translate(-50%,-50%) perspective(640px) rotateY("+angle*direction+"deg)"});
    items.push({target:back,duration,easing:"ease-in-out",mount:()=>{
      zone.appendChild(back);return ()=>back.remove();
    },frames:[side(0),{...side(90),offset:.5},{...side(90),opacity:0}]},
    {target:face,duration,easing:"ease-in-out",frames:[{...side(-90),opacity:0},{...side(-90),offset:.5,opacity:1},side(0)]});
  }
  for(const {payload} of eventsOf(transition,"bakugan-open")){
    const target=zones.find(el=>el.dataset.bakuganId===payload.bakuganId);
    if(target)items.push({target,duration:payload.open?280:time.settle,frames:[{filter:"brightness(1)"},{filter:"brightness(1.22)"},{filter:"brightness(1)"}]});
  }
}

function eventAccents(root:Root,viewer:string,previous:Snapshot,transition:PresentationTransition,items:Accent[]){
  // Update numbers synchronously. Emphasize a destination once, at the last
  // arrival in a staggered group, using the exact same timing as the flights.
  const arrivals=new Map<string,number>();
  for(const {payload:{movement}} of eventsOf(transition,"card-movement")){
    const {to}=movement;
    if(movement.kind==="rotation"||to.zone==="batch")continue;
    const owner=to.ownerId===viewer?"player":"opponent";
    const name=to.zone==="discard"?"discard-pile":to.zone;
    const key=owner+"-"+name;
    const {duration,delay}=cardMovementTiming(movement);
    arrivals.set(key,Math.max(arrivals.get(key)??0,duration+delay));
  }
  for(const item of items){
    if(!item.target.hasAttribute("data-counter-shape"))continue;
    const zone=item.target.closest<HTMLElement>("[data-zone-id]")?.dataset.zoneId;
    if(zone&&arrivals.has(zone))item.delay=arrivals.get(zone);
  }
  characterAccents(root,previous,transition,items);
  for(const {payload} of eventsOf(transition,"deck-shuffled")){
    const owner=payload.playerId===viewer?"player":"opponent";
    const deck=root.querySelector('[data-zone-id="'+owner+'-deck"]');
    const cards=Array.from(deck?.querySelectorAll("[data-shuffle-back]")??[]).slice(-3);
    cards.forEach((target,i)=>items.push({target,duration:time.shuffle,easing:"ease-in-out",
      frames:[{translate:"0px"},{translate:(i%2?-13:13)+"% "+(i-1)*4+"%"},{translate:"0px"}]}));
  }
  if(eventsOf(transition,"priority-changed").length){
    const target=root.querySelector("[data-priority=true] svg[data-active=true]");
    if(target)items.push({target,duration:time.highlight,frames:[{scale:"1"},{scale:"1.14",filter:"brightness(1.5)"},{scale:"1"}]});
  }
  if(eventsOf(transition,"brawl-victor").length){
    const target=root.querySelector("[data-brawl-scoreboard] [data-victor=true]");
    if(target)items.push({target,duration:time.highlight,frames:[{opacity:.6},{opacity:1}]});
  }
}

function entrance(root:Root){
  const items:Accent[]=[];
  function reveal(selector:string,delay:number,duration:number,y=0){
    for(const target of root.querySelectorAll(selector)){
      items.push({target,delay,duration,frames:y?[{opacity:0,translate:"0 "+y+"px"},{opacity:1,translate:"0 0"}]:[{opacity:0},{opacity:1}]});
    }
  }
  reveal("[data-playmat-id]",0,180);
  reveal("[data-hide-matrix-region],[data-zone-group=play-area-cards]",40,180);
  reveal("[data-zone-group=character-cards]",80,220);
  reveal("[data-hud-region=opponent]",100,180,-6);
  reveal("[data-hud-region=player]",100,180,6);
  reveal("[data-hud-region=progression]",120,180,-6);
  reveal("[data-hud-region=action]",140,180,6);
  return items;
}

/** Reads only rendered, projected UI. One read pass after card-flight ownership
 * is established, and no DOM reads during playback. */
export function BoardFeedback({match,viewer,mode,reduced,portalRoot}:{
  match:MatchState|null;viewer?:string;mode:"live"|"replay";reduced:boolean;portalRoot?:HTMLElement|null;
}){
  const transition=usePresentationTransition(),runtime=useMotionRuntime();
  const previous=useRef<{snapshot:Snapshot;phase:string;version:number;scope:string}|null>(null);
  const cancel=useRef<ReturnType<typeof playAccents>>(undefined);
  useLayoutEffect(()=>()=>{cancel.current?.();previous.current=null;},[]);
  useLayoutEffect(()=>{
    const root=portalRoot??document;
    const old=previous.current;
    const reset=()=>{cancel.current?.();previous.current=null;};
    if(!match||reduced||document.hidden||document.documentElement.dataset.viewportChanging==="true"||
      !root.querySelector("[data-gameplay-surface]")){reset();return;}
    const player=viewer??match.players[0]?.id;
    const scope=JSON.stringify([match.id,match.gameNumber,player,mode]);
    if(old?.scope===scope&&old.version===match.version)return;
    const next=capture(root);
    previous.current={snapshot:next,phase:match.phase,version:match.version,scope};
    if(mode==="live"&&match.phase==="startingPlayer"&&old?.phase!=="startingPlayer"){
      // A reconnect may land in the middle of a coin flip.
      const key="bbp:entrance";
      const identity=JSON.stringify([match.id,match.gameNumber]);
      try{
        if(sessionStorage.getItem(key)!==identity){
          sessionStorage.setItem(key,identity);
          if(match.startingPlayerCoinFlip&&Date.now()-match.startingPlayerCoinFlip.createdAt<800)
            cancel.current=playAccents(runtime,entrance(root),"board:entrance");
        }
      }catch{/* Blocked storage must never delay gameplay. */}
      return;
    }
    if(!old||old.scope!==scope||transition.continuity!=="adjacent"||old.version!==transition.previousVersion||transition.gameEnded){
      cancel.current?.();return;
    }
    if(eventsOf(transition,"roll-resolved").length||transition.coin||transition.tieBreak)return;
    const items=feedback(old.snapshot,next);
    eventAccents(root,player,old.snapshot,transition,items);
    if(items.length){
      cancel.current?.();
      cancel.current=playAccents(runtime,items,"board:feedback");
    }
  },[match,viewer,mode,reduced,portalRoot,runtime,transition]);
  return null;
}
