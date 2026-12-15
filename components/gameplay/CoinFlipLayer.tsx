"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {useReducedMotion} from "../application/useReducedMotion";
import type {CoinFlip, MatchState} from "../../lib/game";
import {openingSeatReady} from "../../lib/game";
import {GameplayFocusLayer} from "./GameplayFocusLayer";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {usePresentationTransition} from "./animation/events/PresentationEventsProvider";
import type {PresentationEvent} from "./animation/events/presentationEvents";
import {coinDefinition,dispatchPresentation} from "./animation/definitions/presentationDefinitions";
import {COIN_FACES, COIN_FLIP_ANIMATION_MS, coinFlipPose, liveCoinElapsed, openingCoinAssignments} from "./coinFlipPresentationState";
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
  event: PresentationEvent<"coin-flip">|null;
  fresh:boolean;
  animateReplay: boolean;
};

function CoinFlipPresentation({flip, resolveAt, title, assignments, outcome, onComplete, completionId, mode, event, animateReplay,fresh}: CoinFlipPresentationProps) {
  const runtime = useMotionRuntime();
  const reducedMotion = useReducedMotion();
  const total = event?.payload.duration??0;
  const [initialElapsed] = useState(() => !flip ? 0 : mode === "live" ? liveCoinElapsed(flip, Date.now()) : animateReplay ? 0 : total);
  const elapsed = useRef(initialElapsed);
  const audioAllowed=useRef(fresh);
  const replayAllowed=useRef(animateReplay);replayAllowed.current=animateReplay;
  const cancelMotion=useRef<(()=>void)|null>(null);
  const coin = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(() => !flip || (reducedMotion && (mode!=="live"||Date.now()>=flip.createdAt)) || initialElapsed >= COIN_FLIP_ANIMATION_MS);
  const [completionError, setCompletionError] = useState(false);
  const result = flip ? COIN_FACES[flip.result] : undefined;
  const flipResult = flip?.result;
  const flipCreatedAt = flip?.createdAt;

  // MotionRuntime owns the toss AND result hold. Wall time is only a live
  // reconnect seed; recorded timestamps never drive replay presentation.
  useLayoutEffect(() => {
    if (!flipResult||!event) return;
    let disposed = false;
    const paint = (time: number, settle = false) => {
      elapsed.current = time;
      const pose = coinFlipPose(flipResult, time, reducedMotion || settle);
      if (coin.current) coin.current.style.transform = pose.transform;
      if (pose.revealed) setRevealed(true);
    };
    let cancel:(()=>void)|undefined;
    const startMotion=()=>{
      if(disposed)return;
      const start=mode==="live"&&flipCreatedAt!==undefined?Math.max(elapsed.current,Math.min(total,Math.max(0,Date.now()-flipCreatedAt))):elapsed.current;
      if (start >= total || document.hidden || mode==="replay"&&!replayAllowed.current) { paint(total, true); return; }
      paint(start);
      cancel=dispatchPresentation(runtime,coinDefinition,event,{reduced:reducedMotion,elapsed:start,attemptId:runtime.nextId(event.id),audio:audioAllowed.current},{
        onFrame: progress => paint(start + progress * (total - start)),
        onSettle: () => { if (!disposed) paint(total, true); },
      });
      cancelMotion.current=cancel;
    };
    const delay=mode==="live"&&flipCreatedAt!==undefined?Math.max(0,flipCreatedAt-Date.now()):0;
    const timer=delay>0?window.setTimeout(startMotion,delay):undefined;
    if(timer===undefined)startMotion();
    return () => { disposed = true; if(timer!==undefined)window.clearTimeout(timer); cancelMotion.current=null; cancel?.(); };
  }, [runtime, event, flipCreatedAt, flipResult, total, reducedMotion, mode]);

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
        cancelMotion.current?.();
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

  const settled = revealed;
  return (
    <GameplayFocusLayer label={title}>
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
};

export function CoinFlipLayer({match, playerId, onCompleteCoinFlip, onBeginPlacement, mode = "live"}: CoinFlipLayerProps) {
  const opening = match?.phase === "startingPlayer";
  const flip = opening ? match?.startingPlayerCoinFlip : match?.pendingCoinFlip;
  const key = match && match.phase !== "result" ? (opening ? flip?.id ?? match.id : flip?.id ?? "") : "";
  const transition=usePresentationTransition();
  const event=transition.coin;
  const fresh=Boolean(event&&transition.events.some(candidate=>candidate.kind==="coin-flip"&&candidate.id===event.id));
  const animateReplay=mode==="replay"&&fresh;
  if (!match || !key) return null;
  const actorId = playerId ?? match.players[0]?.id;

  if (opening && match.openingGameplayReady) {
    return <GameplayFocusLayer label="Waiting for players"><section className={styles.presentation} data-opening-waiting="true">
      <h2 className={styles.title}>First BakuCore placement</h2>
      <div className={styles.assignments} aria-label="Gameplay readiness">{match.players.map(player=><p key={player.id} className={styles.assignment}><strong>{player.name}</strong><span>{openingSeatReady(match,player.id)?"Ready":"Loading…"}</span></p>)}</div>
      <p className={styles.result} role="status">Waiting for both players to enter the battlefield…</p>
    </section></GameplayFocusLayer>;
  }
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
        event={event}
        fresh={fresh}
        animateReplay={animateReplay}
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
      event={event}
      fresh={fresh}
      animateReplay={animateReplay}
    />
  );
}
