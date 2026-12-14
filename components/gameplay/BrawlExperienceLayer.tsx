"use client";
import type {MatchState} from "../../lib/game";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import {BrawlScoreboard} from "./BrawlScoreboard";
import {BatchPresentation} from "./BatchPresentation";
import {TargetObservationLayer} from "./TargetObservationLayer";

type BrawlExperienceLayerProps={
  match:MatchState|null;playerId?:string;presentationMode?:"live"|"replay";portalRoot?:HTMLElement|null;authoredCheckpoint?:boolean;
};
/** Shared live/replay mounting point. The Batch is independent of Brawl phase. */
export function BrawlExperienceLayer({match,playerId,presentationMode="live",portalRoot,authoredCheckpoint=false}:BrawlExperienceLayerProps){
  const {rollPresentationPending}=useBakuCorePresentation();
  if(!match)return null;
  return <>
    <BrawlScoreboard match={match} playerId={playerId} rollPresentationPending={rollPresentationPending} presentationMode={presentationMode} authoredCheckpoint={authoredCheckpoint} portalRoot={portalRoot}/>
    <BatchPresentation key={match.id+":"+match.gameNumber+":"+presentationMode} match={match} playerId={playerId} presentationMode={presentationMode}/>
    {(presentationMode==="live"||portalRoot)&&<TargetObservationLayer portalRoot={portalRoot}/>}
  </>;
}
