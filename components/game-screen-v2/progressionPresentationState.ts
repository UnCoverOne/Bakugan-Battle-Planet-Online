import {describeTurnTransition, type TurnProgressSnapshot, type TurnTransition} from "./turnProgressState";

export const PROGRESSION_TIMING = {
  consolidate: 100, enter: 150, round: 1200, phase: 1000, replace: 100, exit: 200,
  hud: 450, acquire: 180, targetHold: 570, release: 250,
} as const;

export const PROGRESSION_RESOURCES = {
  announcement: "progression:announcement", hud: "progression:hud", targets: "progression:targets",
} as const;

export function progressionCuePolicy(input:{rolling:boolean;coin:boolean;complete:boolean;choice:boolean;batch:boolean}) {
  const announcement = !input.rolling && !input.coin && !input.complete;
  return {announcement, hud: !input.complete, targets: announcement && !input.choice && !input.batch};
}
/** A Draw cue may wait for the real draw-ready window, never for a prior cue. */
export function progressionTargetWait(step: string, mode: "live" | "replay", readyAt: number | undefined, now: number) {
  const readiness = step==="draw" && mode==="live" && Number.isFinite(readyAt) ? Math.max(0,readyAt!-now+25) : 0;
  return Math.max(PROGRESSION_TIMING.consolidate, readiness);
}

export type ProgressObservation = {
  scope: string; version: number; progress: TurnProgressSnapshot | null; complete: boolean;
};

export function observeProgress(previous: ProgressObservation | null, current: ProgressObservation, mode: "live" | "replay", seen: ReadonlySet<string>) {
  if (!previous || previous.scope !== current.scope || current.complete || !current.progress ||
      current.version < previous.version ||
      (mode === "live" && current.version > previous.version + 1)) {
    return {transition: null, settle: true};
  }
  const before = previous.progress, after = current.progress;
  const transition = describeTurnTransition(before, after);
  if (!transition) return {transition: null, settle: false};
  // Rerolls, backwards steps and Undo must not replay old forward cues.
  if (before && (after.round < before.round || (after.round === before.round && after.stepIndex < before.stepIndex))) {
    return {transition: null, settle: true};
  }
  if (seen.has(after.signature)) return {transition: null, settle: true};
  return {transition, settle: false};
}

export type AnnouncementPlan = {
  from: number; wait: number; rise: number; duration: number; replace: boolean; reduced: boolean;
};
export function announcementPlan(scope: "round" | "phase", from: number, reduced: boolean): AnnouncementPlan {
  const replacing = from > 0;
  return {
    from, wait: replacing ? 0 : PROGRESSION_TIMING.consolidate,
    rise: reduced ? 0 : replacing ? Math.ceil(PROGRESSION_TIMING.enter * (1-from)) : PROGRESSION_TIMING.enter,
    duration: PROGRESSION_TIMING[scope], replace: replacing, reduced,
  };
}
export function announcementPose(plan: AnnouncementPlan, time: number) {
  const t = time - plan.wait;
  if (t < 0 || t >= plan.duration) return {opacity:0, emphasis:0};
  const exit = plan.reduced ? 0 : PROGRESSION_TIMING.exit;
  const opacity = t < plan.rise ? plan.from + (1-plan.from)*t/plan.rise :
    exit && t > plan.duration-exit ? (plan.duration-t)/exit : 1;
  return {opacity, emphasis: plan.replace && !plan.reduced ? Math.max(0,1-t/PROGRESSION_TIMING.replace) : 0};
}
export function refreshAnnouncement(current: TurnTransition | null, next: TurnTransition): TurnTransition | null {
  if (next.scope !== "step") return next;
  if (!current || current.round !== next.round || current.phaseKey !== next.phaseKey) return null;
  return {...next, scope: current.scope};
}
export function hudPose(time: number, reduced: boolean) {
  if (reduced || time < 0 || time >= PROGRESSION_TIMING.hud) return 0;
  if (time < 100) return time/100;
  if (time <= 250) return 1;
  return (450-time)/200;
}
export function bracketPose(time: number, reduced: boolean) {
  const {acquire,targetHold,release} = PROGRESSION_TIMING;
  const total = acquire+targetHold+release;
  if (time < 0 || time >= total) return {opacity:0, offset:0};
  if (reduced) return {opacity:1, offset:0};
  if (time < acquire) return {opacity:time/acquire, offset:12*(1-time/acquire)};
  return {opacity:time < acquire+targetHold ? 1 : (total-time)/release, offset:0};
}
export type BracketRect = {left:number;top:number;width:number;height:number};
export function bracketPath(rect: BracketRect, offset: number) {
  const pad=3+offset, x=rect.left-pad,y=rect.top-pad,r=rect.left+rect.width+pad,b=rect.top+rect.height+pad;
  const length=Math.max(4,Math.min(16,rect.width*.23,rect.height*.23));
  return `M${x+length} ${y}H${x}V${y+length} M${r-length} ${y}H${r}V${y+length} M${x} ${b-length}V${b}H${x+length} M${r} ${b-length}V${b}H${r-length}`;
}
