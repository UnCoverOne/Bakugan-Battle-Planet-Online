"use client";
import {createContext,useContext,useLayoutEffect,useRef,useState,useMemo,type ReactNode} from "react";
import {createPortal} from "react-dom";
import type {MatchState} from "../../../lib/game";
import type {PublicGameEvent} from "../../../lib/engine/projection";
import {useReducedMotion} from "../../application/useReducedMotion";
import {ResponsiveCardImage} from "../ResponsiveCardImage";
import {useMatchSelector} from "../matchStore";
import {AnimationScheduler,type AnimationFrame} from "./core/scheduler";
import {VisibilityLeases} from "./core/visibilityLeases";
import {cardMovements,type CardMovement} from "./events/cardMovement";
import {captureBoardAnchors,lookupOrigin,resolveAnchor,type AnchorSnapshot,type MotionRect} from "./geometry/boardAnchors";
import {prepareArtwork} from "./resources/artworkCache";
import {flightPose,type CardFlight} from "./primitives/cardFlight";
import styles from "./GameplayAnimationLayer.module.css";

const CARD_BACK="/assets/card-back.png";
type DragOrigin={matchId:string;gameNumber:number;version:number;cardId:string;rect:MotionRect;expires:number};
type RuntimeApi={rememberDragOrigin:(origin:Omit<DragOrigin,"expires">)=>void;forgetDragOrigin:(cardId:string)=>void};
const Context=createContext<RuntimeApi>({rememberDragOrigin:()=>undefined,forgetDragOrigin:()=>undefined});
export const useGameplayAnimation=()=>useContext(Context);
type Props={children:ReactNode;match:MatchState|null;playerId?:string;mode?:"live"|"replay";rate?:number;paused?:boolean;events?:readonly PublicGameEvent[]};
type Observation={match:MatchState;viewerId:string;anchors:AnchorSnapshot};
export function GameplayAnimationProvider({children,match,playerId,mode="live",rate=1,paused=false,events}:Props){
  const reduced=useReducedMotion();
  const origins=useRef(new Map<string,DragOrigin>());
  const api=useMemo<RuntimeApi>(()=>({
    rememberDragOrigin:origin=>{origins.current.set(origin.cardId,{...origin,expires:performance.now()+8000});},
    forgetDragOrigin:cardId=>{origins.current.delete(cardId);},
  }),[]);
  return <Context.Provider value={api}>{children}<CardMovementLayer match={match} playerId={playerId} mode={mode} rate={rate} paused={paused} reduced={reduced} events={events} origins={origins.current}/></Context.Provider>;
}
export function LiveGameplayAnimationProvider({children}:{children:ReactNode}){
  const match=useMatchSelector(state=>state.route==="match"?state.match:null);
  const playerId=useMatchSelector(state=>state.playerId);
  return <GameplayAnimationProvider match={match} playerId={playerId}>{children}</GameplayAnimationProvider>;
}
function CardMovementLayer({match,playerId,mode,rate,paused,reduced,events,origins}:Omit<Props,"children">&{reduced:boolean;origins:Map<string,DragOrigin>}){
  const [scheduler]=useState(()=>new AnimationScheduler<CardFlight>());
  const [leases]=useState(()=>new VisibilityLeases());
  const [frames,setFrames]=useState<AnimationFrame<CardFlight>[]>([]);
  const observation=useRef<Observation|null>(null);
  const raf=useRef(0),watchdog=useRef(0),generation=useRef(0);
  const pending=useRef(new Map<string,number>());
  const latest=useRef({match,playerId,rate,paused,reduced});
  latest.current={match,playerId,rate,paused,reduced};
  const paint=()=>setFrames(scheduler.frames());
  const stopClock=()=>{cancelAnimationFrame(raf.current);clearTimeout(watchdog.current);raf.current=0;watchdog.current=0;};
  const settle=()=>{generation.current++;pending.current.clear();stopClock();scheduler.cancelAll();leases.clear();setFrames([]);origins.clear();};
  const startClock=()=>{
    stopClock();
    if(!scheduler.active||latest.current.paused)return;
    const tick=(now:number)=>{scheduler.advance(now);paint();raf.current=scheduler.active?requestAnimationFrame(tick):0;if(!scheduler.active){clearTimeout(watchdog.current);watchdog.current=0;}};
    raf.current=requestAnimationFrame(tick);
    // The logical clock is independent of CSS animation events. The watchdog
    // releases every lease even if animation frames are throttled or unavailable.
    watchdog.current=window.setTimeout(()=>{scheduler.advance(performance.now()+100);scheduler.cancelAll();leases.clear();stopClock();setFrames([]);},Math.ceil(scheduler.remainingMs+180));
  };
  useLayoutEffect(()=>{
    scheduler.setRate(rate??1,performance.now());scheduler.setPaused(Boolean(paused),performance.now());
    if(reduced){settle();return;}
    paint();startClock();
  },[rate,paused,reduced]);
  useLayoutEffect(()=>{
    const viewerId=playerId??match?.players[0]?.id;
    const previous=observation.current;
    if(!match||!viewerId){observation.current=null;settle();return;}
    const now=performance.now();
    const adjacent=previous&&previous.viewerId===viewerId&&previous.match.id===match.id&&previous.match.gameNumber===match.gameNumber&&match.version===previous.match.version+1;
    const unchanged=previous&&previous.viewerId===viewerId&&previous.match.id===match.id&&previous.match.gameNumber===match.gameNumber&&match.version===previous.match.version;
    observation.current={match,viewerId,anchors:captureBoardAnchors(match,viewerId)};
    if(unchanged)return;
    if(!adjacent||reduced||document.hidden||document.documentElement.dataset.viewportChanging==="true"){
      settle();scheduler.reset(now);return;
    }
    scheduler.advance(now);
    const movements=cardMovements(previous.match,match,viewerId,events);
    const epoch=generation.current;
    for(const movement of movements){
      // A newer authoritative movement of the same physical object supersedes
      // any unfinished one, including asynchronous asset preparation.
      scheduler.cancelResource(movement.resource);
      pending.current.delete(movement.resource);
      const drag=movement.from.cardId?origins.get(movement.from.cardId):undefined;
      const validDrag=drag&&drag.matchId===match.id&&drag.gameNumber===match.gameNumber&&drag.version===previous.match.version&&drag.expires>=now;
      const source=validDrag?drag.rect:lookupOrigin(previous.anchors,movement.from);
      if(drag)origins.delete(drag.cardId);
      if(!source)continue;
      const prepareId=match.version;
      pending.current.set(movement.resource,prepareId);
      const assets=[movement.sourceFace?.art,movement.destinationFace?.art,CARD_BACK].filter((value):value is string=>Boolean(value));
      const initialTarget=resolveAnchor(movement.to,viewerId);
      if(!initialTarget){pending.current.delete(movement.resource);continue;}
      // Use ready artwork or settle without animation. Do not hide a destination
      // before its replacement can render, and never wait without a bound.
      const launch=(ready:boolean)=>{
        if(generation.current!==epoch||pending.current.get(movement.resource)!==prepareId)return;
        pending.current.delete(movement.resource);
        if(!ready||document.hidden||latest.current.reduced||latest.current.match?.id!==match.id||latest.current.match?.gameNumber!==match.gameNumber||latest.current.match?.version!==match.version)return;
        const target=resolveAnchor(movement.to,viewerId);
        if(!target)return;
        const release=leases.acquire(target.element);
        scheduler.advance(performance.now());
        scheduler.add({id:movement.id,resource:movement.resource,payload:{movement,from:source,to:target.rect},duration:movement.duration,delay:movement.delay,settle:release});
        paint();startClock();
      };
      void Promise.all([...new Set(assets)].map(prepareArtwork)).then(results=>launch(results.every(Boolean)),()=>launch(false));
    }
    for(const [id,origin] of origins)if(origin.version<match.version||origin.expires<now)origins.delete(id);
    paint();startClock();
    if(movements.length)window.dispatchEvent(new Event("bbp-card-preview-clear"));
  },[match,playerId,reduced,events]);
  useLayoutEffect(()=>{
    const refresh=()=>{
      const current=observation.current;
      if(current)current.anchors=captureBoardAnchors(current.match,current.viewerId);
    };
    const resize=()=>{settle();refresh();};
    const visibility=()=>{if(document.hidden)settle();else refresh();};
    // Refresh on real input before a command removes a hand card, and after
    // the current layout settles. Never observe the entire document tree.
    const pointer=()=>refresh();
    window.addEventListener("pointerdown",pointer,true);
    window.addEventListener("resize",resize);
    window.addEventListener("orientationchange",resize);
    window.addEventListener("bbp-viewport-stable",refresh);
    window.visualViewport?.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",visibility);
    return()=>{generation.current++;pending.current.clear();stopClock();scheduler.cancelAll();leases.clear();origins.clear();
      window.removeEventListener("pointerdown",pointer,true);window.removeEventListener("resize",resize);
      window.removeEventListener("orientationchange",resize);window.removeEventListener("bbp-viewport-stable",refresh);
      window.visualViewport?.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);};
  },[scheduler,leases,origins]);
  if(!frames.length||typeof document==="undefined")return null;
  return createPortal(<div className={styles.layer} data-gameplay-animation-layer={mode} aria-hidden="true">
    {frames.map(frame=>{
      const pose=flightPose(frame.payload,frame.progress);
      return <div key={frame.id} className={styles.flight} data-movement={frame.payload.movement.to.zone}
        style={{width:pose.width,height:pose.height,opacity:pose.opacity,transform:`translate3d(${pose.x}px,${pose.y}px,0) rotate(${pose.rotation}deg) scaleX(${pose.flipScale})`}}>
        <ResponsiveCardImage className={styles.art} src={pose.face?.art??CARD_BACK} cardType={pose.face?.type} alt="" eager ariaHidden draggable={false}/>
      </div>;
    })}
  </div>,document.body);
}
