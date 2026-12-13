"use client";

import {BattlefieldReducedMotion} from "../application/useReducedMotion";
import type {PresentationObserver} from "../gameplay/animation/core/observation";
import type { MatchState } from "../../lib/game";
import { AlternateWinPresentationLayer } from "../gameplay/AlternateWinPresentationLayer";
import { BakuCoreLayer } from "../gameplay/BakuCoreLayer";
import { BakuCorePresentationProvider } from "../gameplay/BakuCorePresentation";
import { BrawlExperienceLayer } from "../gameplay/BrawlExperienceLayer";
import { CardHandLayer } from "../gameplay/CardHandLayer";
import { CoinFlipLayer } from "../gameplay/CoinFlipLayer";
import {TieBreakLayer} from "../gameplay/TieBreakLayer";
import { GameplayAnimationProvider } from "../gameplay/animation/GameplayAnimationProvider";
import {useDamagePresentation} from "../gameplay/DamageIndicator";
import { GameScreen } from "../gameplay/GameScreen";
import { PhaseTransitionLayer } from "../gameplay/PhaseTransitionLayer";
import { TurnProgressTracker } from "../gameplay/TurnProgressTracker";
import {useCorePlacement} from "../gameplay/useCorePlacement";
import {useBakuCorePresentation} from "../gameplay/BakuCorePresentation";
import {TestMatchHud,type TestHudInput} from "../testing/TestMatchHud";
import type {PublicGameEvent} from "../../lib/engine/projection";

type TestSnapshotInput=TestHudInput&{onDraw?:()=>Promise<void>;onTapEnergy?:(id:string)=>Promise<void>;onFlipDamage?:()=>void;onFlipTieBreak?:()=>void;onHandSelect:(id:string)=>void;events?:readonly PublicGameEvent[]};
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
    <GameplayAnimationProvider key={`${match.id}:snapshot:${playerId??""}:${presentationEpoch}`} match={match} playerId={playerId} mode="replay" events={testInput?.events} observedAt={observedAt} rate={playbackRate} paused={paused} portalRoot={portalRoot} onBlockingChange={onBlockingChange} observe={diagnostics?.observe} cancelRequest={diagnostics?.cancelRequest} layoutWidth={diagnostics?.layoutWidth}>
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
        enableSnapshotActions={Boolean(testInput&&!testInput.locked)}
        containerLayout={containerLayout}
        logicalClock={testInput?Math.max(observedAt,match.drawReadyAt??observedAt):undefined}
        onDrawCard={testInput?.locked?undefined:testInput?.onDraw}
        onTapEnergyCard={testInput?.locked?undefined:testInput?.onTapEnergy}
        onFlipDamage={testInput?.locked?undefined:testInput?.onFlipDamage}
        onFlipTieBreak={testInput?.locked?undefined:testInput?.onFlipTieBreak}
      />
      {testInput?<TestMatchHud match={match} playerId={playerId} clock={observedAt} portalRoot={portalRoot} input={testInput}/>:<TurnProgressTracker match={match} mode="replay" snapshotLabel={snapshotLabel}/>}
      <PhaseTransitionLayer match={match} playerId={playerId} mode="replay" portalRoot={portalRoot}/>
      <BakuCoreLayer
        match={match}
        playerId={playerId}
        readOnly
        testSubmit={testInput&&!testInput.locked?testInput.onCommand:undefined}
        allowReadOnlyRollPresentation
        placement={placement}
        portalRoot={portalRoot}
      />
      {match.phase!=="startingPlayer"&&!placementActive&&<CardHandLayer match={match} playerId={playerId} revealOpponentCards allowSnapshotSelection={Boolean(testInput)} interactionLocked={Boolean(testInput?.locked)} onCardSelect={testInput?.onHandSelect} onDiscardCardSelect={testInput?()=>testInput.onHandSelect(""):undefined} selectedCardId={testInput?.selectedCardId}/>}
      <CoinFlipLayer match={match} playerId={playerId} mode="replay" />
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
