"use client";
import {createContext,useContext,useLayoutEffect,useState,type ReactNode} from "react";
import type {MatchState} from "../../../../lib/game";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import type {PresentationMode} from "../../presentationContinuity";
import type {PresentationTransition} from "./presentationEvents";
import type {RollWitness} from "../../../../lib/rollIdentity";
import {acknowledgeRollPublications} from "../../matchStore";
import {observePresentation} from "./presentationObservation";

const Context=createContext<PresentationTransition|null>(null);
export function usePresentationTransition(){
  const transition=useContext(Context);
  if(!transition)throw Error("Missing presentation event provider");
  return transition;
}
import {reportPresentation,type PresentationObserver} from "../core/observation";

type Props={children:ReactNode;match:MatchState|null;playerId?:string;mode:PresentationMode;observedAt:number;events?:readonly PublicGameEvent[];rollWitnesses?:readonly RollWitness[];observe?:PresentationObserver;reduced?:boolean};
/** React owns the observation update, so abandoned renders cannot advance an
 * external cursor. All descendant layout effects see the same event batch. */
export function PresentationEventsProvider({children,match,playerId,mode,events,rollWitnesses,observedAt,observe,reduced}:Props){
  const options={viewerId:playerId,mode,now:observedAt,projectedEvents:events,rollWitnesses};
  const [observed,setObserved]=useState(()=>observePresentation(null,match,options));
  const next=observePresentation(observed,match,options);
  if(next!==observed)setObserved(next);
  useLayoutEffect(()=>{
    // Do not discard a locally witnessed roll before the presentation
    // consumer has committed an event for it.
    if(mode==="live"&&next.match&&next.transition.events.some(event=>event.kind==="roll-resolved"))
      acknowledgeRollPublications(next.match.id,next.match.gameNumber,next.match.version);
  },[next,mode]);
  useLayoutEffect(()=>{
    if(!observe)return;
    const {transition}=next;
    reportPresentation(observe,{source:"event",label:"Battlefield snapshot",status:transition.continuity,
      detail:{version:next.match?.version??null,previous:transition.previousVersion,events:transition.events.length}});
    for(const entry of transition.events)reportPresentation(observe,{source:"event",label:entry.kind,detail:{version:entry.version,identity:entry.id}});
  },[next,observe]);
  useLayoutEffect(()=>{
    reportPresentation(observe,{source:"environment",label:"Reduced motion",status:reduced?"enabled":"disabled"});
  },[observe,reduced]);
  return <Context.Provider value={next.transition}>{children}</Context.Provider>;
}
