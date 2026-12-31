"use client";

import { BakuCorePresentationProvider } from "./BakuCorePresentation";
import { AlternateWinPresentationLayer } from "./AlternateWinPresentationLayer";
import { BrawlExperienceLayer } from "./BrawlExperienceLayer";
import { GameplayAnimationProvider } from "./animation/GameplayAnimationProvider";
import { MatchStateCoordinator } from "./MatchStateCoordinator";
import { GameplayClient } from "./GameplayClient";
import {BoardChoiceHudProvider} from "./boardChoiceHud";
import { PhaseTransitionLayer } from "./PhaseTransitionLayer";
import { readPresentationPublication, useMatchSelector } from "./matchStore";
import type { RollPresentationRecord } from "./bakuCorePresentationState";

const rollRecovery = {
  read(key: string): unknown {
    try { return JSON.parse(localStorage.getItem(key) ?? "null"); }
    catch { return null; }
  },
  write(key: string, record: RollPresentationRecord) {
    try { localStorage.setItem(key, JSON.stringify(record)); }
    catch { /* storage unavailable */ }
  },
};

/**
 * The heavyweight match presentation and coordinator tree is mounted only on
 * play routes. Public, account, deck, and reference screens do not download or
 * initialize the complete gameplay layer.
 */
export function GameplayRuntime() {
  const match = useMatchSelector(state => state.route === "match" ? state.match : null);
  const playerId = useMatchSelector(state => state.playerId);
  const publication = readPresentationPublication(match, playerId);
  return (
    <BoardChoiceHudProvider>
    <GameplayAnimationProvider match={match} playerId={playerId} events={publication?.events} observedAt={publication?.observedAt} rollWitnesses={publication?.rollWitnesses}>
      <BakuCorePresentationProvider match={match} playerId={playerId} recovery={rollRecovery}>
        <MatchStateCoordinator>
          <GameplayClient />
          <PhaseTransitionLayer match={match} playerId={playerId} />
          <BrawlExperienceLayer match={match} playerId={playerId} />
          <AlternateWinPresentationLayer match={match} playerId={playerId} />
        </MatchStateCoordinator>
      </BakuCorePresentationProvider>
    </GameplayAnimationProvider>
    </BoardChoiceHudProvider>
  );
}
