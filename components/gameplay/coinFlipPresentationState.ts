import type {CoinFlip, CoinFlipResult} from "../../lib/game";

import {coinTimeline, COIN_PRESENTATION_MS} from "../../lib/coinTiming";
export {COIN_FLIP_ANIMATION_MS} from "../../lib/coinTiming";
export const COIN_FACES = {
  heads: {label: "Heads", symbol: "B-Power", asset: "/assets/symbols/b-power.svg"},
  tails: {label: "Tails", symbol: "Damage", asset: "/assets/symbols/damage.svg"},
} satisfies Record<CoinFlipResult, {label: string; symbol: string; asset: string}>;

export function coinFlipDuration(flip: CoinFlip) {
  const duration = flip.resolveAt - flip.createdAt;
  return Number.isFinite(duration) && duration > 0 ? Math.min(duration, 10000) : COIN_PRESENTATION_MS;
}
export function liveCoinElapsed(flip: CoinFlip, now: number) {
  return Math.max(0, Math.min(coinFlipDuration(flip), Number.isFinite(flip.createdAt) ? now - flip.createdAt : coinFlipDuration(flip)));
}
export function coinFlipPose(result: CoinFlipResult, elapsed: number, reduced = false, duration = COIN_PRESENTATION_MS) {
  const timeline = coinTimeline(duration);
  const end = result === "tails" ? 1980 : 1800;
  const time = reduced || !Number.isFinite(elapsed) ? timeline.reveal : Math.max(0, elapsed);
  let scale = 1, rotation = 0;
  if (time >= timeline.reveal) rotation = end;
  else if (time >= timeline.impact) {
    const u = (time - timeline.impact) / timeline.landing;
    const decay = (1-u)**2;
    scale += .035 * Math.sin(Math.PI*u) * decay;
    rotation = end + 9 * Math.sin(4*Math.PI*u) * decay;
  } else if (time > timeline.intro) {
    const u = (time - timeline.intro) / timeline.flight;
    scale += .6 * 4*u*(1-u);
    rotation = end * u;
  }
  const light = .5 + .5*Math.cos(rotation*Math.PI/180);
  return {scale, rotation, light, revealed: time >= timeline.reveal, transform: `scale(${scale}) rotateX(${rotation}deg)`};
}
export function openingCoinAssignments(sides: Record<CoinFlipResult, string>, players: readonly {id: string; name: string}[]) {
  return (["heads", "tails"] as const).map(side => ({
    side, label: COIN_FACES[side].label, symbol: COIN_FACES[side].symbol,
    name: players.find(player => player.id === sides[side])?.name ?? "Unknown player",
  }));
}
