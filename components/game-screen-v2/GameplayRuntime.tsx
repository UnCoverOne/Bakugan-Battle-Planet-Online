"use client";

import { BakuCorePresentationProvider } from "./BakuCorePresentation";
import { AlternateWinPresentationLayer } from "./AlternateWinPresentationLayer";
import { BrawlExperienceLayer } from "./BrawlExperienceLayer";
import { LiveGameplayAnimationProvider } from "./animation/GameplayAnimationProvider";
import { MatchStateCoordinator } from "./MatchStateCoordinator";
import { GameplayClient } from "./GameplayClient";
import { LivePhaseTransitionLayer } from "./PhaseTransitionLayer";

/**
 * The heavyweight match presentation and coordinator tree is mounted only on
 * play routes. Public, account, deck, and reference screens do not download or
 * initialize the complete gameplay layer.
 */
export function GameplayRuntime() {
  return (
    <LiveGameplayAnimationProvider>
      <BakuCorePresentationProvider>
      <MatchStateCoordinator>
        <GameplayClient />
        <LivePhaseTransitionLayer />
        <BrawlExperienceLayer />
        <AlternateWinPresentationLayer />
      </MatchStateCoordinator>
      </BakuCorePresentationProvider>
    </LiveGameplayAnimationProvider>
  );
}
