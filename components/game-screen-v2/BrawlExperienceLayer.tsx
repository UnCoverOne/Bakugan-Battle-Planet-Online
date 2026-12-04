"use client";
import type {MatchState} from "../../lib/game";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import {useMatchSelector} from "./matchStore";
import {BrawlScoreboard} from "./BrawlScoreboard";
import {BatchPresentation} from "./BatchPresentation";
import {TargetObservationLayer} from "./TargetObservationLayer";

type BrawlExperienceLayerProps={
  match?:MatchState|null;playerId?:string;presentationMode?:"live"|"replay";playbackRate?:number;
};
/** Shared live/replay mounting point. The Batch is independent of Brawl phase. */
export function BrawlExperienceLayer({match:replayMatch,playerId:replayPlayerId,presentationMode="live",playbackRate=1}:BrawlExperienceLayerProps={}){
  const {rollPresentationPending}=useBakuCorePresentation();
  const live=useMatchSelector(s=>({active:s.route==="match",match:s.match,playerId:s.playerId}));
  const match=presentationMode==="replay"?replayMatch:live.active?live.match:null;
  const playerId=presentationMode==="replay"?replayPlayerId:live.playerId;
  if(!match)return null;
  const rate=presentationMode==="replay"?Math.max(.25,Math.min(4,playbackRate||1)):1;
  return <>
    <BrawlScoreboard match={match} playerId={playerId} rollPresentationPending={rollPresentationPending} presentationMode={presentationMode}/>
    <BatchPresentation key={match.id+":"+match.gameNumber+":"+presentationMode} match={match} playerId={playerId} presentationMode={presentationMode} playbackRate={rate}/>
    <TargetObservationLayer match={match} mode={presentationMode} playbackRate={rate}/>
  </>;
}
