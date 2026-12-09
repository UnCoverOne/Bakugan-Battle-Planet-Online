"use client";
import {createContext,useContext,useState,type ReactNode} from "react";
import type {MatchState} from "../../../../lib/game";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import type {PresentationMode} from "../../presentationContinuity";
import type {PresentationTransition} from "./presentationEvents";
import {observePresentation} from "./presentationObservation";

const Context=createContext<PresentationTransition|null>(null);
export function usePresentationTransition(){
  const transition=useContext(Context);
  if(!transition)throw Error("Missing presentation event provider");
  return transition;
}
type Props={children:ReactNode;match:MatchState|null;playerId?:string;mode:PresentationMode;observedAt:number;events?:readonly PublicGameEvent[]};
/** React owns the observation update, so abandoned renders cannot advance an
 * external cursor. All descendant layout effects see the same event batch. */
export function PresentationEventsProvider({children,match,playerId,mode,events,observedAt}:Props){
  const options={viewerId:playerId,mode,now:observedAt,projectedEvents:events};
  const [observed,setObserved]=useState(()=>observePresentation(null,match,options));
  const next=observePresentation(observed,match,options);
  if(next!==observed)setObserved(next);
  return <Context.Provider value={next.transition}>{children}</Context.Provider>;
}
