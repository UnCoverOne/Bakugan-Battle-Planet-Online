"use client";

import "../../app/gameplay-ui-fixes.css";
import "../../app/energy-payment.css";
import "../../app/discard-flip-orientation.css";
import "../../app/card-preview-interactions.css";
import "../../app/gameplay-card-presentation.css";
import type { MatchState } from "../../lib/game";
import { AlternateWinPresentationLayer } from "../game-screen-v2/AlternateWinPresentationLayer";
import { BakuCoreLayer } from "../game-screen-v2/BakuCoreLayer";
import { BakuCorePresentationProvider } from "../game-screen-v2/BakuCorePresentation";
import { BrawlExperienceLayer } from "../game-screen-v2/BrawlExperienceLayer";
import { CardHandLayer } from "../game-screen-v2/CardHandLayer";
import { GameplayAnimationProvider } from "../game-screen-v2/animation/GameplayAnimationProvider";
import { GameScreen } from "../game-screen-v2/GameScreen";
import { GameplayCardPresentationLayer } from "../game-screen-v2/GameplayCardPresentationLayer";

type ReplayBattlefieldProps = {
  match: MatchState;
  playerId?: string;
  playbackRate: number;
  presentationEpoch: number;
  portalRoot: HTMLElement | null;
  onRollPresentationStart?: () => void;
  onRollPresentationEnd?: () => void;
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
  presentationEpoch,
  portalRoot,
  onRollPresentationStart,
  onRollPresentationEnd,
}: ReplayBattlefieldProps) {
  return (
    <BakuCorePresentationProvider
      key={`${match.id}:replay:${presentationEpoch}`}
      match={match}
      playerId={playerId}
      presentationMode="replay"
      playbackRate={playbackRate}
      onRollPresentationStart={onRollPresentationStart}
      onRollPresentationEnd={onRollPresentationEnd}
    >
      <GameplayAnimationProvider match={match} playerId={playerId} mode="replay" rate={playbackRate} portalRoot={portalRoot}>
      <GameScreen
        match={match}
        playerId={playerId}
        presentationMode="replay"
      />
      <BakuCoreLayer
        match={match}
        playerId={playerId}
        readOnly
        allowReadOnlyRollPresentation
        presentationRate={playbackRate}
      />
      <CardHandLayer match={match} playerId={playerId} revealOpponentCards />
      <GameplayCardPresentationLayer
        match={match}
        playerId={playerId}
        presentationMode="replay"
      />
      <BrawlExperienceLayer
        match={match}
        playerId={playerId}
        presentationMode="replay"
        playbackRate={playbackRate}
      />
      <AlternateWinPresentationLayer
        match={match}
        presentationMode="replay"
        playbackRate={playbackRate}
      />
      </GameplayAnimationProvider>
    </BakuCorePresentationProvider>
  );
}
