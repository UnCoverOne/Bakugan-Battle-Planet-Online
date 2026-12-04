"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { MatchState, PendingEffect } from "../../lib/game";
import { CardToken } from "../cards/CardToken";
import {
  batchHudShouldRender,
  effectAnimationKind,
  orderedBatchEffects,
} from "./brawlState";
import { useBakuCorePresentation } from "./BakuCorePresentation";
import styles from "./BrawlExperienceLayer.module.css";
import { BrawlScoreboard } from "./BrawlScoreboard";
import { useMatchSelector } from "./matchStore";

type ExperienceState = {
  active: boolean;
  match: MatchState | null;
  playerId?: string;
};

type BrawlExperienceLayerProps = {
  match?: MatchState | null;
  playerId?: string;
  presentationMode?: "live" | "replay";
  playbackRate?: number;
};

function effectLabel(effect: PendingEffect) {
  if (effect.alternateWin) return "ULTIMATE WIN";
  if (effect.kind === "trigger") return "TRIGGER";
  if (effect.kind === "copy") return "COPY";
  return effect.card.type.toUpperCase();
}

export function BrawlExperienceLayer({
  match: replayMatch,
  playerId: replayPlayerId,
  presentationMode = "live",
  playbackRate = 1,
}: BrawlExperienceLayerProps = {}) {
  const { rollPresentationPending } = useBakuCorePresentation();
  const liveExperience = useMatchSelector((state): ExperienceState => ({
    active: state.route === "match",
    match: state.match,
    playerId: state.playerId,
  }));
  const experience: ExperienceState = presentationMode === "replay"
    ? { active: true, match: replayMatch ?? null, playerId: replayPlayerId }
    : liveExperience;
  const rate = presentationMode === "replay"
    ? Math.max(0.25, Math.min(4, playbackRate || 1))
    : 1;
  const [batchRevealOpen, setBatchRevealOpen] = useState(false);
  const [resolutionQueue, setResolutionQueue] = useState<PendingEffect[]>([]);
  const [resolvingEffect, setResolvingEffect] = useState<PendingEffect | null>(null);
  const [effectBurst, setEffectBurst] = useState<PendingEffect | null>(null);
  const previousBatch = useRef<PendingEffect[]>([]);
  const resolutionTimer = useRef<number | null>(null);
  const burstTimer = useRef<number | null>(null);

  const batch = useMemo(
    () => orderedBatchEffects(experience.match),
    [experience.match],
  );
  const localChoicePlayerId = experience.playerId ?? experience.match?.players[0]?.id;
  const pendingChoice = experience.match?.pendingChoice;
  const coreTargetChoiceId = pendingChoice
    && localChoicePlayerId
    && pendingChoice.schema.fields.some((field) => (
      field.chooserId === localChoicePlayerId && field.kind === "core"
    ))
    ? pendingChoice.id
    : "";

  useEffect(() => {
    setBatchRevealOpen(false);
  }, [coreTargetChoiceId]);

  useEffect(() => {
    const current = experience.match?.batch ?? [];
    const previous = previousBatch.current;
    const removed = [...previous].reverse().filter((effect) => (
      !current.some((candidate) => candidate.id === effect.id)
    ));
    previousBatch.current = current;
    if (removed.length) {
      setResolutionQueue((queue) => [
        ...queue,
        ...removed.filter((effect) => !queue.some((queued) => queued.id === effect.id)),
      ]);
    }
  }, [experience.match?.version, experience.match?.batch]);

  useEffect(() => {
    if (resolvingEffect || effectBurst || !resolutionQueue.length) return;
    const [next, ...remaining] = resolutionQueue;
    setResolutionQueue(remaining);
    setResolvingEffect(next);
  }, [resolutionQueue, resolvingEffect, effectBurst]);

  useEffect(() => {
    if (!resolvingEffect) return;
    setEffectBurst(resolvingEffect);
    resolutionTimer.current = window.setTimeout(() => setResolvingEffect(null), 760 / rate);
    return () => {
      if (resolutionTimer.current != null) window.clearTimeout(resolutionTimer.current);
    };
  }, [rate, resolvingEffect]);

  useEffect(() => {
    if (!effectBurst) return;
    burstTimer.current = window.setTimeout(() => setEffectBurst(null), 1050 / rate);
    return () => {
      if (burstTimer.current != null) window.clearTimeout(burstTimer.current);
    };
  }, [effectBurst, rate]);

  useEffect(() => () => {
    if (resolutionTimer.current != null) window.clearTimeout(resolutionTimer.current);
    if (burstTimer.current != null) window.clearTimeout(burstTimer.current);
  }, []);

  if (!experience.active || !experience.match) return null;

  const localPlayer = experience.match.players.find((player) => player.id === experience.playerId)
    ?? experience.match.players[0];
  const combinedBatch = resolvingEffect
    && !batch.some((effect) => effect.id === resolvingEffect.id)
    ? [resolvingEffect, ...batch]
    : batch;
  const alternateWinActive = combinedBatch.some((effect) => effect.alternateWin);
  const showBatchHud = combinedBatch.length > 0
    && batchHudShouldRender(experience.match);
  const coreTargetingBatchControl = Boolean(coreTargetChoiceId && showBatchHud);
  const batchVisible = showBatchHud && (!coreTargetingBatchControl || batchRevealOpen);
  return (
    <>
      <BrawlScoreboard match={experience.match} playerId={experience.playerId} rollPresentationPending={rollPresentationPending} presentationMode={presentationMode}/>

      {coreTargetingBatchControl ? (
        <button
          type="button"
          className={styles.batchVisibilityToggle}
          aria-expanded={batchRevealOpen}
          aria-controls="active-batch-hud"
          onClick={() => setBatchRevealOpen((open) => !open)}
        >
          {batchRevealOpen ? "HIDE BATCH" : `SHOW BATCH (${combinedBatch.length})`}
        </button>
      ) : null}

      {batchVisible ? (
        <aside
          id="active-batch-hud"
          className={styles.batchHud}
          aria-label={`${combinedBatch.length} effects in the batch`}
          data-zone-kind="batch"
        >
          <div className={styles.batchTitle} data-alternate-win={alternateWinActive ? "true" : "false"}>
            <strong>{alternateWinActive ? "ULTIMATE EFFECT" : "BATCH"}</strong>
            <span>{alternateWinActive ? "NO CARDS MAY BE PLAYED" : "RESOLVES LEFT TO RIGHT"}</span>
          </div>
          <div className={styles.batchRow}>
            {combinedBatch.map((effect, index) => {
              const local = effect.controllerId === localPlayer?.id;
              const resolving = effect.id === resolvingEffect?.id
                && !batch.some((candidate) => candidate.id === effect.id);
              return (
                <figure
                  className={styles.batchEffect}
                  data-owner={local ? "player" : "opponent"}
                  data-card-id={effect.card.id}
                  data-rule-object-id={effect.id}
                  data-resolving={resolving ? "true" : "false"}
                  data-alternate-win={effect.alternateWin ? "true" : "false"}
                  style={{ "--batch-order": index } as CSSProperties}
                  title={`${effect.card.displayName || effect.card.name}: ${effect.card.effect}`}
                  key={effect.id}
                  tabIndex={0}
                >
                  <CardToken card={effect.card} className={styles.batchHex} />
                  <figcaption>
                    <small>{effectLabel(effect)}</small>
                    <strong>{effect.card.displayName || effect.card.name}</strong>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </aside>
      ) : null}

      {effectBurst ? (
        <div
          className={styles.effectBurst}
          data-kind={effectAnimationKind(effectBurst)}
          data-owner={effectBurst.controllerId === localPlayer?.id ? "player" : "opponent"}
          role="status"
          aria-live="polite"
        >
          <span>{effectLabel(effectBurst)}</span>
          <strong>{effectBurst.card.displayName || effectBurst.card.name}</strong>
          <p>{effectBurst.card.effect || "Effect resolved."}</p>
        </div>
      ) : null}
    </>
  );
}
