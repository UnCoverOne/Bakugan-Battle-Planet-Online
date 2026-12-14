/** All dimensions are expressed in single-card zone widths. */
export const BOARD_ZONE = {
  cardHeight: 1.4, gap: .08, wide: 2.08, artworkWidth: .9,
  artworkHeight: 1.26, coreHeight: .3, gearReserve: .42,
} as const;

/** Narrow board uses tighter gutters and larger artwork; desktop is unchanged. */
export const PORTRAIT_BOARD_ZONE = {
  ...BOARD_ZONE, gap: .06, wide: 2.06, artworkWidth: .94, artworkHeight: 1.316,
} as const;

type StackGeometry = {wide:number;artworkWidth:number;artworkHeight:number};

/** Centre every card using its actual rotated footprint. A bounded spread
 * keeps even large stacks inside the zone, without shrinking artwork. */
export function boardStackPositions(tapped: readonly boolean[], geometry:StackGeometry=BOARD_ZONE) {
  const count = tapped.length;
  if (!count) return [];
  const widths = tapped.map(value => value ? geometry.artworkHeight : geometry.artworkWidth);
  const maxWidth = Math.max(...widths);
  const spread = Math.min(.25 * (count - 1), geometry.wide - maxWidth - .10);
  const step = count > 1 ? spread / (count - 1) : 0;
  const centers = widths.map((_, i) => i * step);
  const left = Math.min(...centers.map((x,i) => x-widths[i]/2));
  const right = Math.max(...centers.map((x,i) => x+widths[i]/2));
  const offset = (geometry.wide-left-right)/2;
  return centers.map(x => (x+offset-geometry.artworkWidth/2)/geometry.wide*100);
}
export function gearOffsets(count: number) {
  return Array.from({length:count}, (_,i) => .18 + i * Math.min(.12, .24/Math.max(1,count-1)));
}
export function deckOffsets(count: number) {
  return Array.from({length:count},(_,i) => (count<=1?0:(i/(count-1)-.5)*.08));
}
