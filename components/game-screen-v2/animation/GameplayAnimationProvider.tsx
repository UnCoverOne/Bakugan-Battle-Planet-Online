"use client";
import "../../../app/gameplay-presentation.css";
import {createContext,useContext,useLayoutEffect,useRef,useState,useMemo,type ReactNode} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../../lib/game";
import type {PublicGameEvent} from "../../../lib/engine/projection";
import {useReducedMotion} from "../../application/useReducedMotion";
import {ResponsiveCardImage} from "../ResponsiveCardImage";
import {GameplayFocusProvider} from "../GameplayFocusLayer";
import {useMatchSelector,readPresentationPublication} from "../matchStore";
import type {AnimationFrame} from "./core/scheduler";
import type {PresentationObserver} from "./core/observation";
import type {PresentationResources} from "./core/motionRuntime";
import {MotionRuntimeProvider,useMotionRuntime} from "./core/useMotionRuntime";
import {PresentationEventsProvider,usePresentationTransition} from "./events/PresentationEventsProvider";
import {eventsOf} from "./events/presentationEvents";
import {PresentationAudioCues} from "./definitions/PresentationAudioCues";
import {cardMovementDefinition,cardMovementTiming,dispatchPresentation} from "./definitions/presentationDefinitions";
import {captureBoardAnchors,lookupOrigin,resolveAnchor,type AnchorSnapshot,type MotionRect} from "./geometry/boardAnchors";
import {prepareArtwork} from "./resources/artworkCache";
import {flightPose,type CardFlight} from "./primitives/cardFlight";
import styles from "./GameplayAnimationLayer.module.css";

const CARD_BACK="/assets/card-back.png";
type DragOrigin={matchId:string;gameNumber:number;version:number;cardId:string;rect:MotionRect;expires:number;onClaim?:()=>void};
type FlightEntry={frame:AnimationFrame<CardFlight>;cancel:()=>void;release:()=>void;claim:PresentationResources["hide"]};
type RuntimeApi={rememberDragOrigin:(origin:Omit<DragOrigin,"expires">)=>void;forgetDragOrigin:(cardId:string)=>void};
const Context=createContext<RuntimeApi>({rememberDragOrigin:()=>undefined,forgetDragOrigin:()=>undefined});
export const useGameplayAnimation=()=>useContext(Context);
type Props={children:ReactNode;match:MatchState|null;playerId?:string;mode?:"live"|"replay";rate?:number;paused?:boolean;onBlockingChange?:(blocking:boolean)=>void;events?:readonly PublicGameEvent[];observedAt?:number;portalRoot?:HTMLElement|null;observe?:PresentationObserver;cancelRequest?:number;layoutWidth?:number};
type Observation={match:MatchState;viewerId:string;anchors:AnchorSnapshot};
export function GameplayAnimationProvider({children,match,playerId,mode="live",rate=1,paused=false,events,observedAt=Infinity,portalRoot,onBlockingChange,observe,cancelRequest,layoutWidth}:Props){
  const reduced=useReducedMotion();
  const origins=useRef(new Map<string,DragOrigin>());
  const api=useMemo<RuntimeApi>(()=>({
    rememberDragOrigin:origin=>{origins.current.set(origin.cardId,{...origin,expires:performance.now()+8000});},
    forgetDragOrigin:cardId=>{origins.current.delete(cardId);},
  }),[]);
  return <MotionRuntimeProvider rate={rate} paused={paused} onBlockingChange={onBlockingChange} observe={observe} cancelRequest={cancelRequest} layoutWidth={layoutWidth} layoutRoot={portalRoot}><GameplayFocusProvider mode={mode} portalRoot={portalRoot}><PresentationEventsProvider match={match} playerId={playerId} mode={mode} events={events} observedAt={observedAt} observe={observe} reduced={reduced}><Context.Provider value={api}>{children}<PresentationAudioCues reduced={reduced} viewerId={playerId??match?.players[0]?.id}/><CardMovementLayer match={match} playerId={playerId} mode={mode} reduced={reduced} portalRoot={portalRoot} origins={origins.current}/></Context.Provider></PresentationEventsProvider></GameplayFocusProvider></MotionRuntimeProvider>;
}
export function LiveGameplayAnimationProvider({children}:{children:ReactNode}){
  const match=useMatchSelector(state=>state.route==="match"?state.match:null);
  const playerId=useMatchSelector(state=>state.playerId);
  const publication=readPresentationPublication(match,playerId);
  return <GameplayAnimationProvider match={match} playerId={playerId} events={publication?.events} observedAt={publication?.observedAt}>{children}</GameplayAnimationProvider>;
}
function CardMovementLayer({match,playerId,mode,reduced,portalRoot,origins}:Omit<Props,"children">&{reduced:boolean;origins:Map<string,DragOrigin>}){
  const runtime=useMotionRuntime(),transition=usePresentationTransition();
  const [frames,setFrames]=useState<AnimationFrame<CardFlight>[]>([]);
  const active=useRef(new Map<string,FlightEntry>());
  const observation=useRef<Observation|null>(null);
  const paint=()=>setFrames(previous=>{const next=[...active.current.values()].map(item=>({...item.frame}));return !previous.length&&!next.length?previous:next;});
  useLayoutEffect(()=>runtime.subscribe(paint),[runtime]);
  const clearOrigins=()=>{const pending=[...origins.values()];origins.clear();for(const origin of pending)origin.onClaim?.();};
  const settle=()=>{for(const item of [...active.current.values()])item.cancel();active.current.clear();setFrames([]);clearOrigins();};
  useLayoutEffect(()=>{if(reduced)settle();},[reduced]);
  useLayoutEffect(()=>{
    const viewerId=playerId??match?.players[0]?.id;
    const previous=observation.current;
    if(!match||!viewerId){observation.current=null;settle();return;}
    const now=performance.now();
    const adjacent=previous&&previous.viewerId===viewerId&&transition.continuity==="adjacent"&&transition.previousVersion===previous.match.version;
    const unchanged=previous&&previous.viewerId===viewerId&&previous.match.id===match.id&&previous.match.gameNumber===match.gameNumber&&match.version===previous.match.version;
    observation.current={match,viewerId,anchors:captureBoardAnchors(match,viewerId,portalRoot??document)};
    if(unchanged)return;
    if(!adjacent||reduced||document.hidden||document.documentElement.dataset.viewportChanging==="true"){
      settle();return;
    }
    const movementEvents=eventsOf(transition,"card-movement");
    const movements=movementEvents.map(event=>event.payload.movement);
    // Reconcile active destinations before acquiring new leases. A DOM node
    // reused for a different top discard or hidden slot must not stay hidden.
    const transitioning=new Set(movements.map(movement=>movement.resource));
    for(const item of [...active.current.values()]){
      const frame=item.frame;
      if(transitioning.has(frame.payload.movement.resource))continue;
      const target=resolveAnchor(frame.payload.movement.to,viewerId,portalRoot??document);
      const movement=frame.payload.movement;
      const stillInDiscard=movement.to.zone==="discard"&&match.players.find(p=>p.id===movement.to.ownerId)?.discard.some(card=>card.id===movement.to.cardId);
      if(!target||movement.to.zone==="discard"&&!stillInDiscard){item.cancel();continue;}
      if(target.element!==frame.payload.target||target.element&&!target.element.isConnected){
        if(!stillInDiscard){item.cancel();continue;}
        item.release();
        item.release=item.claim(target.element);
        frame.payload.target=target.element;
      }
      frame.payload.to=target.rect;
    }
    for(const event of movementEvents){
      const {movement}=event.payload;
      const running=active.current.get(movement.resource);
      const currentPose=running?flightPose(running.frame.payload,running.frame.progress):null;
      running?.cancel();
      const drag=movement.from.cardId?origins.get(movement.from.cardId):undefined;
      const validDrag=drag&&drag.matchId===match.id&&drag.gameNumber===match.gameNumber&&drag.version===previous.match.version&&drag.expires>=now;
      const source=validDrag?drag.rect:currentPose?{left:currentPose.x,top:currentPose.y,width:currentPose.width,height:currentPose.height,rotation:currentPose.rotation}:lookupOrigin(previous.anchors,movement.from);
      if(drag)origins.delete(drag.cardId);
      const target=resolveAnchor(movement.to,viewerId,portalRoot??document);
      if(!source||!target){if(validDrag)drag.onClaim?.();continue;}
      // Commit the replacement in the same layout pass as its destination.
      // Assets may load during the flight; a back is always a safe fallback.
      for(const asset of new Set([movement.sourceFace?.art,movement.destinationFace?.art,CARD_BACK].filter((value):value is string=>Boolean(value))))void prepareArtwork(asset);
      // A Batch token is an effect object and must remain targetable.
      const flightMovement=currentPose?{...movement,sourceFace:currentPose.face?.art===movement.sourceFace?.art?movement.sourceFace:null}:movement;
      const flight:CardFlight={movement:flightMovement,from:source,to:target.rect,target:target.element,initialFlipScale:currentPose?.flipScale};
      const item:FlightEntry={frame:{id:movement.id,payload:flight,progress:0},cancel:()=>undefined,release:()=>{},claim:()=>()=>{}};
      const {duration,delay}=cardMovementTiming(movement),total=duration+delay;
      item.cancel=dispatchPresentation(runtime,cardMovementDefinition,event,{reduced}, {acquire:scope=>{
        item.claim=scope.hide;item.release=scope.hide(movement.to.zone==="batch"?null:target.element);
        active.current.set(movement.resource,item);scope.own(()=>{if(active.current.get(movement.resource)===item)active.current.delete(movement.resource);});
      },onFrame:progress=>{item.frame.progress=Math.max(0,(progress*total-delay)/duration);}});
      if(validDrag)drag.onClaim?.();
    }
    for(const [id,origin] of origins)if(origin.version<match.version||origin.expires<now){origins.delete(id);origin.onClaim?.();}
    paint();
    if(movements.length)window.dispatchEvent(new Event("bbp-card-preview-clear"));
  },[match,playerId,reduced,transition,portalRoot]);
  useLayoutEffect(()=>{
    void prepareArtwork(CARD_BACK);
    const refresh=()=>{
      const current=observation.current;
      if(current)current.anchors=captureBoardAnchors(current.match,current.viewerId,portalRoot??document);
    };
    const stable=()=>{clearOrigins();refresh();};
    const visibility=()=>{if(document.hidden)clearOrigins();else refresh();};
    // Refresh on real input before a command removes a hand card, and after
    // the current layout settles. Never observe the entire document tree.
    const pointer=()=>refresh();
    window.addEventListener("pointerdown",pointer,true);
    window.addEventListener("bbp-viewport-stable",stable);
    document.addEventListener("visibilitychange",visibility);
    return()=>{for(const item of [...active.current.values()])item.cancel();active.current.clear();clearOrigins();
      window.removeEventListener("pointerdown",pointer,true);
      window.removeEventListener("bbp-viewport-stable",stable);
      document.removeEventListener("visibilitychange",visibility);};
  },[runtime,origins,portalRoot]);
  if(!frames.length||typeof document==="undefined")return null;
  return createPortal(<div className={styles.layer} data-gameplay-animation-layer={mode} aria-hidden="true">
    {frames.map(frame=>{
      const pose=flightPose(frame.payload,frame.progress);
      return <FlightSprite key={frame.payload.movement.resource} frame={frame} pose={pose} portalRoot={portalRoot}/>;
    })}
  </div>,portalRoot??document.body);
}

// Both permitted faces remain mounted. Frame updates never mutate image src.
function FlightSprite({frame,pose,portalRoot}:{frame:AnimationFrame<CardFlight>;pose:ReturnType<typeof flightPose>;portalRoot?:HTMLElement|null}){
  const {movement}=frame.payload;
  const [loaded,setLoaded]=useState<ReadonlySet<string>>(()=>new Set());
  const mark=(art:string)=>setLoaded(previous=>previous.has(art)?previous:new Set([...previous,art]));
  const faces=[...new Map([movement.sourceFace,movement.destinationFace].filter((face):face is NonNullable<typeof face>=>Boolean(face)).map(face=>[face.art,face])).values()];
  const visibleFace=pose.face&&loaded.has(pose.face.art)?pose.face:null;
  const base=portalRoot?.getBoundingClientRect();
  return <div className={styles.flight} data-movement={movement.to.zone} data-movement-id={movement.id}
    style={{width:pose.width,height:pose.height,opacity:pose.opacity,transform:`translate3d(${pose.x-(base?.left??0)}px,${pose.y-(base?.top??0)}px,0) rotate(${pose.rotation}deg) scaleX(${pose.flipScale})`}}>
    <ResponsiveCardImage className={styles.art} src={CARD_BACK} alt="" eager ariaHidden draggable={false} style={{visibility:visibleFace?"hidden":"visible"}}/>
    {faces.map(face=><FlightFace key={face.art} face={face} visible={visibleFace?.art===face.art} onReady={()=>mark(face.art)}/>)}
  </div>;
}
function FlightFace({face,visible,onReady}:{face:NonNullable<CardFlight["movement"]["destinationFace"]>;visible:boolean;onReady:()=>void}){
  const image=useRef<HTMLSpanElement>(null),ready=useRef(onReady);ready.current=onReady;
  useLayoutEffect(()=>{
    const element=image.current?.querySelector("img");if(!element)return;
    let active=true;
    const load=()=>{if(element.naturalWidth<=0||element.src.includes("card-missing.svg"))return;const decoded=element.decode?.();if(decoded)void decoded.then(()=>{if(active)ready.current();}).catch(()=>{});else if(active)ready.current();};
    element.addEventListener("load",load);
    if(element.complete)load();
    return()=>{active=false;element.removeEventListener("load",load);};
  },[face.art]);
  return <span ref={image} className={styles.face} style={{visibility:visible?"visible":"hidden"}}><ResponsiveCardImage className={styles.art} src={face.art} cardType={face.type} alt="" eager ariaHidden draggable={false}/></span>;
}
