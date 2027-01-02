import styles from "./MechanicsReference.module.css";

type Point = readonly [number, number];

function Hex({ x, y, target = false }: { x: number; y: number; target?: boolean }) {
  const radius = 33;
  const points = Array.from({ length: 6 }, (_, index) => {
    const angle = index * Math.PI / 3;
    return `${x + radius * Math.cos(angle)},${y + radius * Math.sin(angle)}`;
  }).join(" ");
  return <polygon points={points} className={target ? styles.target : styles.picked}/>;
}

function Arrow({ from, to, noPickup = false, tipOnly = false }: {
  from: Point; to: Point; noPickup?: boolean; tipOnly?: boolean;
}) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length, uy = dy / length;
  const wing = (side: number) => `${to[0] - ux * 9 - uy * 5 * side} ${to[1] - uy * 9 + ux * 5 * side}`;
  return <path className={noPickup ? styles.noPickupPath : styles.rollPath}
    d={`${tipOnly ? "" : `M${from[0]} ${from[1]} L${to[0]} ${to[1]} `}M${wing(-1)} L${to[0]} ${to[1]} L${wing(1)}`}/>;
}

const start: Point = [220, 290];
const target: Point = [220, 145];
const undershoot: Point = [220, 202];
const overshoot: Point = [220, 88];
const left: Point = [170.5, 116.5];
const right: Point = [269.5, 116.5];
const closed: Point = [55, 215];
const open: Point = [385, 215];

export function DeviationIllustration() {
  return <figure className={styles.deviationFigure}>
    <svg viewBox="0 0 440 320" role="img" aria-label="Six alternative roll deviation outcomes on one shared Hide Matrix, rolling from bottom to top: undershoot before the intended Core, overshoot beyond it, left or right adjacent pickup, remaining closed, or opening without a BakuCore.">
      <Hex x={target[0]} y={target[1]} target/>
      {[undershoot, overshoot, left, right].map(([x, y]) => <Hex key={x + "," + y} x={x} y={y}/>)}
      <Arrow from={start} to={closed} noPickup/>
      <Arrow from={start} to={open} noPickup/>
      <Arrow from={start} to={left}/>
      <Arrow from={start} to={right}/>
      <Arrow from={start} to={overshoot}/>
      <Arrow from={start} to={undershoot} tipOnly/>
      <text className={styles.deviationLabel} x={220} y={48}>Overshoot</text>
      <text className={styles.deviationLabel} x={120} y={78}>Left deviation</text>
      <text className={styles.deviationLabel} x={320} y={78}>Right deviation</text>
      <path className={styles.deviationLeader} d="M253 145 H280"/>
      <text className={styles.deviationLabel} x={286} y={141} textAnchor="start">Intended</text>
      <text className={styles.deviationLabel} x={286} y={157} textAnchor="start">BakuCore</text>
      <text className={styles.deviationLabel} x={263} y={203} textAnchor="start">Undershoot</text>
      <text className={styles.deviationLabel} x={55} y={237}>Remains</text>
      <text className={styles.deviationLabel} x={55} y={253}>closed</text>
      <text className={styles.deviationLabel} x={385} y={237}>Opens without</text>
      <text className={styles.deviationLabel} x={385} y={253}>a BakuCore</text>
      <text className={styles.deviationLabel} x={220} y={311}>Rolling direction</text>
    </svg>
  </figure>;
}
