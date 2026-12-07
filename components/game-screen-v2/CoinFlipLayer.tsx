"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {useReducedMotion} from "../application/useReducedMotion";
import type {CoinFlip, MatchState} from "../../lib/game";
import {GameplayFocusLayer} from "./GameplayFocusLayer";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {FOCUS_FADE_OUT_MS} from "./gameplayFocusState";
import {COIN_FACES, COIN_FLIP_ANIMATION_MS, coinFlipDuration, coinFlipPose, liveCoinElapsed, openingCoinAssignments} from "./coinFlipPresentationState";
import styles from "./CoinFlipLayer.module.css";

const COIN_FLIP_COMPLETION_RETRY_MS = 900;
type CoinFlipPresentationProps = {
  flip?: CoinFlip;
  resolveAt: number;
  title: string;
  assignments?: ReturnType<typeof openingCoinAssignments>;
  outcome?: string;
  completionId: string;
  onComplete?: (id: string) => Promise<void>;
  mode: "live" | "replay";
  animateReplay: boolean;
  onPresentationStart?: () => void;
  onPresentationEnd?: () => void;
};

function CoinFlipPresentation({flip, resolveAt, title, assignments, outcome, onComplete, completionId, mode, animateReplay, onPresentationStart, onPresentationEnd}: CoinFlipPresentationProps) {
  const runtime = useMotionRuntime();
  const reducedMotion = useReducedMotion();
  const total = flip ? coinFlipDuration(flip) : 0;
  const [initialElapsed] = useState(() => !flip ? 0 : mode === "live" ? liveCoinElapsed(flip, Date.now()) : animateReplay ? 0 : total);
  const elapsed = useRef(initialElapsed);
  const coin = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const [revealed, setRevealed] = useState(() => !flip || reducedMotion || initialElapsed >= COIN_FLIP_ANIMATION_MS);
  const [focusActive, setFocusActive] = useState(() => Boolean(flip && initialElapsed < total));
  const [completionError, setCompletionError] = useState(false);
  const result = flip ? COIN_FACES[flip.result] : undefined;
  const flipResult = flip?.result;

  // MotionRuntime owns the toss AND result hold. Wall time is only a live
  // reconnect seed; recorded timestamps never drive replay presentation.
  useLayoutEffect(() => {
    if (!flipResult) return;
    let disposed = false;
    const start = elapsed.current;
    const paint = (time: number, settle = false) => {
      elapsed.current = time;
      const pose = coinFlipPose(flipResult, time, reducedMotion || settle);
      if (coin.current) coin.current.style.transform = pose.transform;
      if (pose.revealed) setRevealed(true);
      // Spend the final portion of the result hold fading the scrim, so the
      // opening scene can hand over to placement without abruptly cutting it.
      if (time >= total - (reducedMotion ? 0 : FOCUS_FADE_OUT_MS)) setFocusActive(false);
    };
    if (start >= total || document.hidden) { paint(total, true); setFocusActive(false); return; }
    paint(start);
    if (mode === "replay") onPresentationStart?.();
    const cancel = runtime.schedule({
      id: "coin:" + completionId + ":" + ++sequence.current,
      resource: "gameplay:coin-flip",
      duration: total - start,
      essential: true,
      onFrame: progress => paint(start + progress * (total - start)),
      onSettle: () => {
        if (disposed) return;
        paint(total, true);
        setFocusActive(false);
        if (mode === "replay") onPresentationEnd?.();
      },
    });
    return () => { disposed = true; cancel(); };
  }, [runtime, completionId, flipResult, total, reducedMotion, mode, onPresentationStart, onPresentationEnd]);

  // This is a rules-liveness acknowledgement, NOT a visual animation clock.
  // Never run it in replay or send a command before the authoritative deadline.
  useEffect(() => {
    if (mode !== "live" || !onComplete) return;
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
        setFocusActive(false);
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
  }, [mode, completionId, onComplete, resolveAt]);

  const settled = revealed || reducedMotion;
  return (
    <GameplayFocusLayer owner={completionId} level="standard" active={focusActive} label={title}>
      <section className={styles.presentation} data-coin-flip-id={flip?.id}>
        <h2 className={styles.title}>{title}</h2>
        {assignments && <div className={styles.assignments} aria-label="Coin side assignments">
          {assignments.map(({side, label, symbol, name}) => (
            <p className={styles.assignment} key={side}><strong>{label} · {symbol}</strong><span>{name}</span></p>
          ))}
        </div>}
        {flip && (
          <div className={styles.stage} aria-hidden="true">
            <div ref={coin} className={styles.coin} data-result={flip.result} data-settled={settled}
              style={{transform: coinFlipPose(flip.result, initialElapsed, settled).transform}}>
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
  onCompleteCoinFlip?: (flipId: string) => Promise<void>;
  onBeginPlacement?: (openingId: string) => Promise<void>;
  mode?: "live" | "replay";
  onPresentationStart?: () => void;
  onPresentationEnd?: () => void;
};

export function CoinFlipLayer({match, playerId, onCompleteCoinFlip, onBeginPlacement, mode = "live", onPresentationStart, onPresentationEnd}: CoinFlipLayerProps) {
  const opening = match?.phase === "startingPlayer";
  const flip = opening ? match?.startingPlayerCoinFlip : match?.pendingCoinFlip;
  const key = match && match.phase !== "result" ? (opening ? flip?.id ?? match.id : flip?.id ?? "") : "";
  const previousKey = useRef<string | null>(null);
  const animateReplay = mode === "replay" && previousKey.current !== null && previousKey.current !== key;
  useLayoutEffect(() => { previousKey.current = key; }, [key]);
  if (!match || !key) return null;
  const actorId = playerId ?? match.players[0]?.id;

  if (opening) {
    const openingFlip = match.startingPlayerCoinFlip;
    const winner = match.players.find(player => player.id === match.initialStartingPlayer);
    return (
      <CoinFlipPresentation
        key={key}
        flip={openingFlip}
        resolveAt={match.startingPlayerRevealedAt}
        title="First BakuCore placement"
        assignments={openingFlip ? openingCoinAssignments(openingFlip.sides, match.players) : undefined}
        outcome={winner && `${winner.name} places the first BakuCore.`}
        onComplete={onBeginPlacement}
        completionId={key}
        mode={mode}
        animateReplay={animateReplay}
        onPresentationStart={onPresentationStart}
        onPresentationEnd={onPresentationEnd}
      />
    );
  }

  const pending = match.pendingCoinFlip;
  if (!pending) return null;
  return (
    <CoinFlipPresentation
      key={key}
      flip={pending}
      resolveAt={pending.resolveAt}
      title={`${pending.sourceName} · Coin flip`}
      onComplete={pending.controllerId === actorId ? onCompleteCoinFlip : undefined}
      completionId={pending.id}
      mode={mode}
      animateReplay={animateReplay}
      onPresentationStart={onPresentationStart}
      onPresentationEnd={onPresentationEnd}
    />
  );
}
