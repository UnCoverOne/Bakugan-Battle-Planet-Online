"use client";
import {createContext,useContext,useState,type ReactNode} from "react";
import type {MatchState} from "../../../../lib/game";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import type {PresentationMode} from "../../presentationContinuity";
import {turnProgressSnapshot} from "../../turnProgressState";
import {resolvePresentationTransition,type PresentationTransition} from "./presentationEvents";

const Context=createContext<PresentationTransition|null>(null);
export function usePresentationTransition(){
  const transition=useContext(Context);
  if(!transition)throw Error("Missing presentation event provider");
  return transition;
}
type Props={children:ReactNode;match:MatchState|null;playerId?:string;mode:PresentationMode;observedAt:number;events?:readonly PublicGameEvent[]};
type Observation={seen:ReadonlySet<string>;key:string;match:MatchState|null;viewer?:string;mode:PresentationMode;transition:PresentationTransition};
/** One observation per committed snapshot identity. Derive during render so
 * layout effects in all descendants receive the same transition. React owns
 * the state update; abandoned renders cannot advance an external cursor. */
export function PresentationEventsProvider({children,match,playerId,mode,events,observedAt}:Props){
  const viewer=playerId??match?.players[0]?.id;
  const key=JSON.stringify([match?.id,match?.gameNumber,match?.version,viewer,mode]);
  const options={viewerId:viewer,mode,now:observedAt,projectedEvents:events};
  const [observed,setObserved]=useState<Observation>(()=>({key,match,viewer,mode,seen:new Set(match?[turnProgressSnapshot(match)?.signature??""]:[]),transition:resolvePresentationTransition(null,match,options)}));
  let next=observed;
  if(observed.key!==key){
    const previous=observed.viewer===viewer&&observed.mode===mode?observed.match:null;
    const transition=resolvePresentationTransition(previous,match,options);
    // Result acknowledgement versions must not restart an active cinematic.
    const alternateWin=previous&&transition.alternateWin?.id===observed.transition.alternateWin?.id?observed.transition.alternateWin:transition.alternateWin;
    const sameScope=previous&&match&&previous.id===match.id&&previous.gameNumber===match.gameNumber;
    const seen=new Set(sameScope?observed.seen:[]);
    const progress=turnProgressSnapshot(match);
    const repeated=transition.events.some(event=>event.kind==="progression"&&seen.has(event.payload.transition.signature));
    if(progress){seen.add(progress.signature);if(seen.size>128)seen.delete(seen.values().next().value!);}
    function stable<K extends "roll"|"coin"|"tieBreak"|"gameEnded">(kind:K):PresentationTransition[K]{return sameScope&&transition.continuity==="adjacent"&&transition[kind]?.id===observed.transition[kind]?.id?observed.transition[kind]:transition[kind];}
    next={key,match,viewer,mode,seen,transition:{...transition,alternateWin,roll:stable("roll"),coin:stable("coin"),tieBreak:stable("tieBreak"),gameEnded:stable("gameEnded"),progressionReset:transition.progressionReset||repeated,events:repeated?transition.events.filter(event=>event.kind!=="progression"):transition.events}};
    setObserved(next);
  }
  return <Context.Provider value={next.transition}>{children}</Context.Provider>;
}
