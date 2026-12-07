"use client";

import { useEffect, useState } from "react";
import type { MatchState } from "../../lib/game";
import { drawStepTimerState } from "../../lib/turnStart";
import { PhaseTransitionStepIcon } from "./PhaseTransitionStepIcon";
import {
  TURN_PHASES,
  TURN_STEPS,
  formatStepCountdown,
  remainingStepSeconds,
  resolveTurnProgress,
  turnStepsForPhase,
  type TurnPhaseKey,
  type TurnProgressItem,
  type TurnStepKey,
} from "./turnProgressState";
import styles from "./TurnProgressTracker.module.css";
import { LucideIcon } from "../design-system/LucideIcon";

export const TURN_PROGRESS_PHASE_ICON_STEP_BY_KEY = {
  start: "draw",
  roll: "rolling",
  brawl: "power",
  end: "charge",
} as const satisfies Record<TurnPhaseKey, TurnStepKey>;

function ProgressRow<Key extends string>({
  label,
  items,
  activeKey,
  activeIndex,
  iconStepForItem,
}: {
  label: string;
  items: readonly TurnProgressItem<Key>[];
  activeKey: Key;
  activeIndex: number;
  iconStepForItem: (item: TurnProgressItem<Key>) => TurnStepKey;
}) {
  return (
    <div className={styles.row} data-progression-row={label.toLowerCase()}>
      <span className={styles.rowTitle}>{label}</span>
      <ol className={styles.track} data-count={items.length}>
        {items.map((item, index) => {
          const active = item.key === activeKey;
          const completed = index < activeIndex;
          return (
            <li
              className={styles.item}
              data-active={active ? "true" : "false"}
              data-completed={completed ? "true" : "false"}
              data-tooltip={item.label}
              aria-current={active ? "step" : undefined}
              aria-label={`${item.label}${active ? ", active" : completed ? ", completed" : ""}`}
              tabIndex={active ? undefined : 0}
              onClick={event => { if (!active) event.currentTarget.focus(); }}
              key={item.key}
            >
              {active ? <span className={styles.itemLabel}>{item.label}</span> : <PhaseTransitionStepIcon step={iconStepForItem(item)} className={styles.glyph} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepCountdown({ match }: { match: MatchState }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [match.deadline, match.phase, match.stepLabel]);

  const drawTimer = now == null ? null : drawStepTimerState(match, now);
  const seconds = now == null
    ? null
    : drawTimer?.seconds ?? remainingStepSeconds(match.deadline, now);
  const display = seconds == null ? "--:--" : formatStepCountdown(seconds);
  const expiring = seconds != null && seconds <= 10;
  const timerLabel = drawTimer?.label ?? "Step Timer";

  return (
    <time
      className={styles.timer}
      data-expiring={expiring ? "true" : "false"}
      dateTime={seconds == null ? undefined : `PT${seconds}S`}
      aria-label={seconds == null ? "Step timer loading" : `${seconds} seconds remaining for ${timerLabel}`}
    >
      <LucideIcon name="clock" size={18} />
      <strong>{display}</strong>
    </time>
  );
}

export function TurnProgressTracker({ match, mode = "live" }: { match: MatchState | null; mode?: "live" | "replay" }) {
  const progress = resolveTurnProgress(match);
  if (!match) return null;
  if (!progress && mode==="replay") return null;
  if (!progress) return <aside className={styles.tracker} data-hud-region="progression" aria-label="Match progression" />;

  const activePhase = TURN_PHASES[progress.phaseIndex];
  const activeStep = TURN_STEPS[progress.stepIndex];
  const visibleSteps = turnStepsForPhase(progress.phaseKey);
  const visibleStepIndex = visibleSteps.findIndex((step) => step.key === progress.stepKey);
  const round = match.turn ?? 0;

  return (
    <aside
      className={styles.tracker}
      data-hud-region="progression"
      data-turn-progress-tracker
      data-progression-mode={mode}
      aria-label={`Round ${round}: ${activePhase.label}, ${activeStep.label}`}
    >
      <span className={styles.roundLabel} data-progression-round aria-label={`Current round ${round}`}>
        <span>Round</span>
        <strong>{String(round).padStart(2, "0")}</strong>
      </span>

      {mode==="live"?<StepCountdown match={match} />:<span className={styles.replayLabel}>Replay</span>}
      <div className={styles.progressHud} aria-label="Turn progress">
        <ProgressRow
          label="Phase"
          items={TURN_PHASES}
          activeKey={progress.phaseKey}
          activeIndex={progress.phaseIndex}
          iconStepForItem={(item) => TURN_PROGRESS_PHASE_ICON_STEP_BY_KEY[item.key]}
        />
        <ProgressRow
          label="Step"
          items={visibleSteps}
          activeKey={progress.stepKey}
          activeIndex={Math.max(0, visibleStepIndex)}
          iconStepForItem={(item) => item.key}
        />
      </div>

    </aside>
  );
}
