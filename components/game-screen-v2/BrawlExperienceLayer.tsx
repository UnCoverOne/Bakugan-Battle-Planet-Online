"use client";
import type {MatchState} from "../../lib/game";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import {useMatchSelector} from "./matchStore";
import {BrawlScoreboard} from "./BrawlScoreboard";
import {BatchPresentation} from "./BatchPresentation";
import {TargetObservationLayer} from "./TargetObservationLayer";

type BrawlExperienceLayerProps={
  match?:MatchState|null;playerId?:string;presentationMode?:"live"|"replay";portalRoot?:HTMLElement|null;authoredCheckpoint?:boolean;
};
/** Shared live/replay mounting point. The Batch is independent of Brawl phase. */
export function BrawlExperienceLayer({match:replayMatch,playerId:replayPlayerId,presentationMode="live",portalRoot,authoredCheckpoint=false}:BrawlExperienceLayerProps={}){
  const {rollPresentationPending}=useBakuCorePresentation();
  const live=useMatchSelector(s=>({active:s.route==="match",match:s.match,playerId:s.playerId}));
  const match=presentationMode==="replay"?replayMatch:live.active?live.match:null;
  const playerId=presentationMode==="replay"?replayPlayerId:live.playerId;
  if(!match)return null;
  return <>
    <BrawlScoreboard match={match} playerId={playerId} rollPresentationPending={rollPresentationPending} presentationMode={presentationMode} authoredCheckpoint={authoredCheckpoint}/>
    <BatchPresentation key={match.id+":"+match.gameNumber+":"+presentationMode} match={match} playerId={playerId} presentationMode={presentationMode}/>
    {(presentationMode==="live"||portalRoot)&&<TargetObservationLayer portalRoot={portalRoot}/>}
  </>;
}
