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
  paused: boolean;
  presentationEpoch: number;
  portalRoot: HTMLElement | null;
  onRollPresentationStart?: () => void;
  onRollPresentationEnd?: () => void;
  onCoinPresentationStart?: () => void;
  onCoinPresentationEnd?: () => void;
  onAlternateWinPresentationStart?:()=>void;
  onAlternateWinPresentationEnd?:()=>void;
  onTieBreakPresentationStart?:()=>void;
  onTieBreakPresentationEnd?:()=>void;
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
  paused,
  presentationEpoch,
  portalRoot,
  onRollPresentationStart,
  onRollPresentationEnd,
  onCoinPresentationStart,
  onCoinPresentationEnd,
  onAlternateWinPresentationStart,onAlternateWinPresentationEnd,
  onTieBreakPresentationStart,
  onTieBreakPresentationEnd,
}: ReplayBattlefieldProps) {
  return (
    <GameplayAnimationProvider key={`${match.id}:replay:${presentationEpoch}`} match={match} playerId={playerId} mode="replay" rate={playbackRate} paused={paused} portalRoot={portalRoot}>
    <BakuCorePresentationProvider
      match={match}
      playerId={playerId}
      presentationMode="replay"
      onRollPresentationStart={onRollPresentationStart}
      onRollPresentationEnd={onRollPresentationEnd}
    >
      <ReplayBoardContent match={match} playerId={playerId} portalRoot={portalRoot} playbackRate={playbackRate} onCoinPresentationStart={onCoinPresentationStart} onCoinPresentationEnd={onCoinPresentationEnd} onTieBreakPresentationStart={onTieBreakPresentationStart} onTieBreakPresentationEnd={onTieBreakPresentationEnd} onAlternateWinPresentationStart={onAlternateWinPresentationStart} onAlternateWinPresentationEnd={onAlternateWinPresentationEnd}/>
    </BakuCorePresentationProvider>
    </GameplayAnimationProvider>
  );
}

function ReplayBoardContent({match,playerId,portalRoot,playbackRate,onAlternateWinPresentationStart,onAlternateWinPresentationEnd,onCoinPresentationStart,onCoinPresentationEnd,onTieBreakPresentationStart,onTieBreakPresentationEnd}:Pick<ReplayBattlefieldProps,"match"|"playerId"|"portalRoot"|"playbackRate"|"onAlternateWinPresentationStart"|"onAlternateWinPresentationEnd"|"onCoinPresentationStart"|"onCoinPresentationEnd"|"onTieBreakPresentationStart"|"onTieBreakPresentationEnd">){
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
        onPresentationStart={onCoinPresentationStart} onPresentationEnd={onCoinPresentationEnd}/>
      <TieBreakLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot} onPresentationStart={onTieBreakPresentationStart} onPresentationEnd={onTieBreakPresentationEnd}/>
      <BrawlExperienceLayer
        match={match}
        playerId={playerId}
        presentationMode="replay"
        playbackRate={playbackRate}
      />
      <AlternateWinPresentationLayer
        match={match}
        presentationMode="replay"
        playerId={playerId}
        portalRoot={portalRoot}
        onPresentationStart={onAlternateWinPresentationStart}
        onPresentationEnd={onAlternateWinPresentationEnd}
      />
  </>;
}
