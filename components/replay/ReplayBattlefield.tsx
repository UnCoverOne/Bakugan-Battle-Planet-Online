"use client";

import {BattlefieldReducedMotion} from "../application/useReducedMotion";
import type {PresentationObserver} from "../game-screen-v2/animation/core/observation";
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

type TestSnapshotInput={onDraw?:()=>Promise<void>;onTapEnergy?:(id:string)=>Promise<void>;onFlipDamage?:()=>void;onFlipTieBreak?:()=>void;onHandSelect:(id:string)=>void;selectedCardId:string};
type ReplayBattlefieldProps = {
  match: MatchState;
  playerId?: string;
  playbackRate: number;
  observedAt: number;
  paused: boolean;
  presentationEpoch: number;
  portalRoot: HTMLElement | null;
  onBlockingChange?:(blocking:boolean)=>void;
  snapshotLabel?:string;
  containerLayout?:boolean;
  authoredCheckpoint?:boolean;
  testInput?:TestSnapshotInput;
  diagnostics?:{observe:PresentationObserver;cancelRequest:number;layoutWidth:number;reduced:boolean};
};

/**
 * Read-only snapshot presentation shared by Replay and Gameplay Testing.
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
  snapshotLabel,
  containerLayout=false,
  authoredCheckpoint=false,
  testInput,
  diagnostics,
}: ReplayBattlefieldProps) {
  return (
    <BattlefieldReducedMotion.Provider value={diagnostics?.reduced??false}>
    <GameplayAnimationProvider key={`${match.id}:snapshot:${playerId??""}:${presentationEpoch}`} match={match} playerId={playerId} mode="replay" observedAt={observedAt} rate={playbackRate} paused={paused} portalRoot={portalRoot} onBlockingChange={onBlockingChange} observe={diagnostics?.observe} cancelRequest={diagnostics?.cancelRequest} layoutWidth={diagnostics?.layoutWidth}>
    <BakuCorePresentationProvider
      match={match}
      playerId={playerId}
      presentationMode="replay"
     
     
    >
      <ReplayBoardContent match={match} playerId={playerId} portalRoot={portalRoot} snapshotLabel={snapshotLabel} containerLayout={containerLayout} authoredCheckpoint={authoredCheckpoint} testInput={testInput} observedAt={observedAt}/>
    </BakuCorePresentationProvider>
    </GameplayAnimationProvider>
    </BattlefieldReducedMotion.Provider>
  );
}

function ReplayBoardContent({match,playerId,portalRoot,snapshotLabel,containerLayout,authoredCheckpoint,testInput,observedAt}:Pick<ReplayBattlefieldProps,"match"|"playerId"|"portalRoot"|"snapshotLabel"|"containerLayout"|"authoredCheckpoint"|"testInput"|"observedAt">){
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
        containerLayout={containerLayout}
        logicalClock={testInput?Math.max(observedAt,match.drawReadyAt??observedAt):undefined}
        onDrawCard={testInput?.onDraw}
        onTapEnergyCard={testInput?.onTapEnergy}
        onFlipDamage={testInput?.onFlipDamage}
        onFlipTieBreak={testInput?.onFlipTieBreak}
      />
      <TurnProgressTracker match={match} mode="replay" snapshotLabel={snapshotLabel}/>
      <PhaseTransitionLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot}/>
      <BakuCoreLayer
        match={match}
        playerId={playerId}
        readOnly
        allowReadOnlyRollPresentation
        placement={placement}
        portalRoot={portalRoot}
      />
      {match.phase!=="startingPlayer"&&!placementActive&&<CardHandLayer match={match} playerId={playerId} revealOpponentCards allowSnapshotSelection={Boolean(testInput)} onCardSelect={testInput?.onHandSelect} onDiscardCardSelect={testInput?()=>testInput.onHandSelect(""):undefined} selectedCardId={testInput?.selectedCardId}/>}
      <CoinFlipLayer match={match} playerId={playerId} mode="replay"
       />
      <TieBreakLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot}/>
      <BrawlExperienceLayer
        authoredCheckpoint={authoredCheckpoint}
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
