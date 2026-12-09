"use client";

import "../../app/gameplay-ui-fixes.css";
import "../../app/energy-payment.css";
import "../../app/discard-flip-orientation.css";
import "../../app/gameplay-card-presentation.css";
import type { MatchState } from "../../lib/game";
import { AlternateWinPresentationLayer } from "../game-screen-v2/AlternateWinPresentationLayer";
import { BakuCoreLayer } from "../game-screen-v2/BakuCoreLayer";
import { BakuCorePresentationProvider } from "../game-screen-v2/BakuCorePresentation";
import { BrawlExperienceLayer } from "../game-screen-v2/BrawlExperienceLayer";
import { CardHandLayer } from "../game-screen-v2/CardHandLayer";
import { CoinFlipLayer } from "../game-screen-v2/CoinFlipLayer";
import {TieBreakLayer} from "../game-screen-v2/TieBreakLayer";
import { GameplayAnimationProvider } from "../game-screen-v2/animation/GameplayAnimationProvider";
import {useDamagePresentation} from "../game-screen-v2/DamageIndicator";
import { GameScreen } from "../game-screen-v2/GameScreen";
import { PhaseTransitionLayer } from "../game-screen-v2/PhaseTransitionLayer";
import { TurnProgressTracker } from "../game-screen-v2/TurnProgressTracker";
import {useCorePlacement} from "../game-screen-v2/useCorePlacement";
import {useBakuCorePresentation} from "../game-screen-v2/BakuCorePresentation";

type ReplayBattlefieldProps = {
  match: MatchState;
  playerId?: string;
  playbackRate: number;
  observedAt: number;
  paused: boolean;
  presentationEpoch: number;
  portalRoot: HTMLElement | null;
  onBlockingChange?:(blocking:boolean)=>void;
};

/**
 * Read-only replay presentation that reuses the live match animation layers.
 * The epoch changes only for non-linear seeking, which deliberately remounts
 * transient presenters so a scrub does not animate every skipped state.
 */
export function ReplayBattlefield({
  match,
  playerId,
  playbackRate,
  observedAt,
  paused,
  presentationEpoch,
  portalRoot,
  onBlockingChange,
}: ReplayBattlefieldProps) {
  return (
    <GameplayAnimationProvider key={`${match.id}:replay:${presentationEpoch}`} match={match} playerId={playerId} mode="replay" observedAt={observedAt} rate={playbackRate} paused={paused} portalRoot={portalRoot} onBlockingChange={onBlockingChange}>
    <BakuCorePresentationProvider
      match={match}
      playerId={playerId}
      presentationMode="replay"
     
     
    >
      <ReplayBoardContent match={match} playerId={playerId} portalRoot={portalRoot}/>
    </BakuCorePresentationProvider>
    </GameplayAnimationProvider>
  );
}

function ReplayBoardContent({match,playerId,portalRoot}:Pick<ReplayBattlefieldProps,"match"|"playerId"|"portalRoot">){
  const {rollPresentationPending}=useBakuCorePresentation();
  const damage=useDamagePresentation(match,playerId);
  const placement=useCorePlacement(match,playerId,{enabled:false,readOnly:true});
  const placementActive=Boolean(placement.view&&!rollPresentationPending);
  return <>
      <GameScreen
        match={match}
        damage={damage}
        placementMode={placementActive?placement.view?.mode:undefined}
        playerId={playerId}
        presentationMode="replay"
      />
      <TurnProgressTracker match={match} mode="replay"/>
      <PhaseTransitionLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot}/>
      <BakuCoreLayer
        match={match}
        playerId={playerId}
        readOnly
        allowReadOnlyRollPresentation
        placement={placement}
        portalRoot={portalRoot}
      />
      {match.phase!=="startingPlayer"&&!placementActive&&<CardHandLayer match={match} playerId={playerId} revealOpponentCards />}
      <CoinFlipLayer match={match} playerId={playerId} mode="replay"
       />
      <TieBreakLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot}/>
      <BrawlExperienceLayer
        match={match}
        playerId={playerId}
        presentationMode="replay"
        portalRoot={portalRoot}
      />
      <AlternateWinPresentationLayer
        match={match}
        presentationMode="replay"
        playerId={playerId}
        portalRoot={portalRoot}
       
       
      />
  </>;
}
