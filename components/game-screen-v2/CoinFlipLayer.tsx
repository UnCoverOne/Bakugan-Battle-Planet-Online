"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "../application/useReducedMotion";
import type { CoinFlip, CoinFlipResult, MatchState } from "../../lib/game";
import { GameplayFocusLayer } from "./GameplayFocusLayer";
import styles from "./CoinFlipLayer.module.css";

const COIN_FACES = {
  heads: { label: "Heads", symbol: "B-Power", asset: "/assets/symbols/b-power.svg" },
  tails: { label: "Tails", symbol: "Damage", asset: "/assets/symbols/damage.svg" },
} satisfies Record<CoinFlipResult, { label: string; symbol: string; asset: string }>;

const COIN_FLIP_ANIMATION_MS = 1_450;
const COIN_FLIP_COMPLETION_RETRY_MS = 900;

type CoinFlipPresentationProps = {
  flip?: CoinFlip;
  resolveAt: number;
  title: string;
  assignment?: string;
  outcome?: string;
  completionId: string;
  onComplete?: (id: string) => Promise<void>;
};

function CoinFlipPresentation({ flip, resolveAt, title, assignment, outcome, onComplete, completionId }: CoinFlipPresentationProps) {
  const [startedAt] = useState(Date.now);
  const reducedMotion = useReducedMotion();
  const animationDuration = reducedMotion ? 0 : COIN_FLIP_ANIMATION_MS;
  const revealAt = flip ? flip.createdAt + animationDuration : startedAt;
  const [revealed, setRevealed] = useState(() => revealAt <= startedAt);
  const [completionError, setCompletionError] = useState(false);

  useEffect(() => {
    if (revealed) return;
    const timer = window.setTimeout(() => setRevealed(true), Math.max(0, revealAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [revealed, revealAt]);

  useEffect(() => {
    if (!onComplete) return;
    let cancelled = false;
    let timer: number;
    let failures = 0;
    const scheduleCompletion = (delay: number) => {
      timer = window.setTimeout(() => void attemptCompletion(), delay);
    };
    const attemptCompletion = async () => {
      try {
        await onComplete(completionId);
      } catch {
        if (cancelled) return;
        failures += 1;
        if (failures >= 3) setCompletionError(true);
        scheduleCompletion(COIN_FLIP_COMPLETION_RETRY_MS);
      }
    };
    scheduleCompletion(Math.max(0, resolveAt - Date.now()));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [completionId, onComplete, resolveAt]);

  const settled = revealed || reducedMotion;
  const result = flip ? COIN_FACES[flip.result] : undefined;
  const animationStyle = flip ? {
    "--coin-duration": `${animationDuration}ms`,
    "--coin-elapsed": `-${Math.min(animationDuration, Math.max(0, startedAt - flip.createdAt))}ms`,
  } as CSSProperties : undefined;

  return (
    <GameplayFocusLayer label={title}>
      <section className={styles.presentation} data-coin-flip-id={flip?.id}>
        <h2 className={styles.title}>{title}</h2>
        {assignment && <p className={styles.assignment}>{assignment}</p>}
        {flip && (
          <div className={styles.stage} aria-hidden="true">
            <div className={styles.coin} style={animationStyle} data-result={flip.result} data-settled={settled}>
              {Object.entries(COIN_FACES).map(([side, face]) => (
                <div className={styles.face} data-side={side} key={side}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- Original catalogue symbol. */}
                  <img src={face.asset} alt="" draggable={false} />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className={styles.result} role="status" aria-atomic="true">
          {settled ? (
            <>
              {result && <strong>{result.label} · {result.symbol}</strong>}
              {outcome && <span>{outcome}</span>}
            </>
          ) : <span>Flipping…</span>}
        </div>
        {completionError && <p className={styles.assignment} role="status">Reconnecting to continue…</p>}
      </section>
    </GameplayFocusLayer>
  );
}

type CoinFlipLayerProps = {
  match: MatchState | null;
  playerId?: string;
  onCompleteCoinFlip: (flipId: string) => Promise<void>;
  onBeginPlacement: (openingId: string) => Promise<void>;
};

export function CoinFlipLayer({ match, playerId, onCompleteCoinFlip, onBeginPlacement }: CoinFlipLayerProps) {
  if (!match || match.phase === "result") return null;
  const actorId = playerId ?? match.players[0]?.id;

  if (match.phase === "startingPlayer") {
    const opening = match.startingPlayerCoinFlip;
    const id = opening?.id ?? match.id;
    const mySide = opening && (Object.keys(COIN_FACES) as CoinFlipResult[]).find((side) => opening.sides[side] === actorId);
    const face = mySide ? COIN_FACES[mySide] : undefined;
    const winner = match.players.find((player) => player.id === match.initialStartingPlayer);
    return (
      <CoinFlipPresentation
        key={id}
        flip={opening}
        resolveAt={match.startingPlayerRevealedAt}
        title="First BakuCore placement"
        assignment={face ? `Your side is ${face.label} · ${face.symbol}` : undefined}
        outcome={winner?.id === actorId ? "You place the first BakuCore." : winner && `${winner.name} places the first BakuCore.`}
        onComplete={onBeginPlacement}
        completionId={id}
      />
    );
  }

  const pending = match.pendingCoinFlip;
  if (!pending) return null;
  return (
    <CoinFlipPresentation
      key={pending.id}
      flip={pending}
      resolveAt={pending.resolveAt}
      title={`${pending.sourceName} · Coin flip`}
      onComplete={pending.controllerId === actorId ? onCompleteCoinFlip : undefined}
      completionId={pending.id}
    />
  );
}
