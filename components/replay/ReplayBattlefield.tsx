"use client";
import { aiPlayerName, isTrainingBot } from "../../lib/ai-identity";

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
import {tieBreakCanFlip} from "../gameplay/tieBreakPresentationState";
import { PhaseTransitionLayer } from "../gameplay/PhaseTransitionLayer";
import { TurnProgressTracker } from "../gameplay/TurnProgressTracker";
import {useCorePlacement} from "../gameplay/useCorePlacement";
import {useBakuCorePresentation} from "../gameplay/BakuCorePresentation";
import {TestMatchHud,type TestHudInput} from "../testing/TestMatchHud";
import {BoardChoiceHudProvider} from "../gameplay/boardChoiceHud";
import type {PublicGameEvent} from "../../lib/engine/projection";

type TestSnapshotInput=TestHudInput&{events?:readonly PublicGameEvent[];onEditZone?:(owner:"player"|"opponent",zone:"discard")=>void};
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
  // Only rename the presentation copy; reconstruction and testing inputs stay authoritative.
  const presented= !testInput && match.players.some(p=>isTrainingBot(p.id)&&p.name!==aiPlayerName(p))
    ? {...match,players:match.players.map(p=>isTrainingBot(p.id)?{...p,name:aiPlayerName(p)}:p)} : match;
  return (
    <BattlefieldReducedMotion.Provider value={diagnostics?.reduced??false}>
    <BoardChoiceHudProvider key={`${match.id}:${match.gameNumber}:${playerId??""}:${presentationEpoch}`}>
    <GameplayAnimationProvider key={`${match.id}:snapshot:${playerId??""}:${presentationEpoch}`} match={presented} playerId={playerId} mode="replay" events={testInput?.events} observedAt={observedAt} rate={playbackRate} paused={paused} portalRoot={portalRoot} onBlockingChange={onBlockingChange} observe={diagnostics?.observe} cancelRequest={diagnostics?.cancelRequest} layoutWidth={diagnostics?.layoutWidth}>
    <BakuCorePresentationProvider
      match={presented}
      playerId={playerId}
      presentationMode="replay"
    >
      <ReplayBoardContent match={presented} playerId={playerId} portalRoot={portalRoot} snapshotLabel={snapshotLabel} containerLayout={containerLayout} authoredCheckpoint={authoredCheckpoint} testInput={testInput} observedAt={observedAt}/>
    </BakuCorePresentationProvider>
    </GameplayAnimationProvider>
    </BoardChoiceHudProvider>
    </BattlefieldReducedMotion.Provider>
  );
}

function ReplayBoardContent({match,playerId,portalRoot,snapshotLabel,containerLayout,authoredCheckpoint,testInput,observedAt}:Pick<ReplayBattlefieldProps,"match"|"playerId"|"portalRoot"|"snapshotLabel"|"containerLayout"|"authoredCheckpoint"|"testInput"|"observedAt">){
  const {rollPresentationPending}=useBakuCorePresentation();
  const damage=useDamagePresentation(match,playerId);
  const placement=useCorePlacement(match,playerId,{
    snapshot:true,readOnly:!testInput,enabled:Boolean(testInput&&!testInput.locked&&!rollPresentationPending),
    submit:testInput?(coreId,cell)=>testInput.onCommand({type:"PLACE_CORE",coreId,cell}):undefined,
  });
  const submit=testInput&&!testInput.locked&&!rollPresentationPending&&!match.pendingChoice&&!match.triggerOrders.some(order=>!order.orderedIds)?testInput.onCommand:undefined;
  const placementActive=Boolean(placement.view&&!rollPresentationPending);
  return <>
      <GameScreen
        match={match}
        damage={damage}
        placementMode={placementActive?placement.view?.mode:undefined}
        playerId={playerId}
        presentationMode="replay"
        enableSnapshotActions={Boolean(testInput)}
        onEditTestZone={testInput?.onEditZone}
        containerLayout={containerLayout}
        logicalClock={testInput?Math.max(observedAt,match.drawReadyAt??observedAt):undefined}
        onDrawCard={submit?()=>submit({type:"DRAW_TURN_CARD"}):undefined}
        onTapEnergyCard={submit?cardId=>submit({type:"TAP_ENERGY_CARD",cardId}):undefined}
        onPlayDiscard={submit?cardId=>submit({type:"PREPARE_CARD_PLAY",cardId,choices:{}}):undefined}
        onFlipDamage={submit?()=>void submit({type:"REVEAL_DAMAGE_FLIP"}).catch(()=>{/* Testing Workspace displays the rejection. */}):undefined}
        onFlipTieBreak={submit&&tieBreakCanFlip(match,playerId)?()=>void submit({type:"REVEAL_DAMAGE_FLIP"}).catch(()=>{/* Testing Workspace displays the rejection. */}):undefined}
      />
      {testInput?<TestMatchHud match={match} playerId={playerId} clock={observedAt} portalRoot={portalRoot} input={testInput} placement={placementActive?placement:null}/>:<TurnProgressTracker match={match} mode="replay" snapshotLabel={snapshotLabel}/>}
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
      {!testInput&&match.phase!=="startingPlayer"&&!placementActive&&<CardHandLayer match={match} playerId={playerId} revealOpponentCards/>}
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
