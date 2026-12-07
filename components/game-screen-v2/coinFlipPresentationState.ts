import type {CoinFlip, CoinFlipResult} from "../../lib/game";

export const COIN_FLIP_ANIMATION_MS = 1450;
export const COIN_FACES = {
  heads: {label: "Heads", symbol: "B-Power", asset: "/assets/symbols/b-power.svg"},
  tails: {label: "Tails", symbol: "Damage", asset: "/assets/symbols/damage.svg"},
} satisfies Record<CoinFlipResult, {label: string; symbol: string; asset: string}>;

export function coinFlipDuration(flip: CoinFlip) {
  const duration = flip.resolveAt - flip.createdAt;
  return Number.isFinite(duration) && duration > 0 ? Math.min(duration, 10000) : 2200;
}
export function liveCoinElapsed(flip: CoinFlip, now: number) {
  return Math.max(0, Math.min(coinFlipDuration(flip), Number.isFinite(flip.createdAt) ? now - flip.createdAt : coinFlipDuration(flip)));
}
export function coinFlipPose(result: CoinFlipResult, elapsed: number, reduced = false) {
  const progress = reduced || !Number.isFinite(elapsed) ? 1 : Math.max(0, Math.min(1, elapsed / COIN_FLIP_ANIMATION_MS));
  const landing = result === "tails" ? 180 : 0;
  const keys = [
    {t: 0, y: 12, spin: 0, tilt: -8},
    {t: .4, y: -45, spin: 600, tilt: 9},
    {t: .76, y: -12, spin: 1140, tilt: -3},
    {t: 1, y: 0, spin: 1440 + landing, tilt: 0},
  ];
  const end = keys.findIndex((key, index) => index > 0 && progress <= key.t);
  const a = keys[end - 1], b = keys[end];
  const f = (progress - a.t) / (b.t - a.t);
  const lerp = (x: number, y: number) => x + (y - x) * f;
  return {revealed: progress === 1, transform: `translateY(${lerp(a.y,b.y)}%) rotateY(${lerp(a.spin,b.spin)}deg) rotateZ(${lerp(a.tilt,b.tilt)}deg)`};
}
export function openingCoinAssignments(sides: Record<CoinFlipResult, string>, players: readonly {id: string; name: string}[]) {
  return (["heads", "tails"] as const).map(side => ({
    side, label: COIN_FACES[side].label, symbol: COIN_FACES[side].symbol,
    name: players.find(player => player.id === sides[side])?.name ?? "Unknown player",
  }));
}
