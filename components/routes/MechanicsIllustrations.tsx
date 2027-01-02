import styles from "./MechanicsReference.module.css";

function Hex({ x, y, kind = "core", radius = 19 }: { x: number; y: number; kind?: "core" | "target" | "picked"; radius?: number }) {
  const points = Array.from({ length: 6 }, (_, index) => {
    const angle = index * Math.PI / 3;
    return `${x + radius * Math.cos(angle)},${y + radius * Math.sin(angle)}`;
  }).join(" ");
  return <polygon points={points} className={styles[kind]}/>;
}

function Arrow({ from, to, opposing = false, dashed = false }: {
  from: readonly [number, number]; to: readonly [number, number]; opposing?: boolean; dashed?: boolean;
}) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length, uy = dy / length;
  const wing = (side: number) => `${to[0] - ux * 7 - uy * 4 * side} ${to[1] - uy * 7 + ux * 4 * side}`;
  return <path className={dashed ? styles.intended : opposing ? styles.opposingPath : styles.rollPath}
    d={`M${from[0]} ${from[1]} L${to[0]} ${to[1]} M${wing(-1)} L${to[0]} ${to[1]} L${wing(1)}`}/>;
}

const target = [80, 65] as const;
const candidates = {
  undershoot: [80, 98] as const,
  overshoot: [80, 32] as const,
  left: [51.5, 48.5] as const,
  right: [108.5, 48.5] as const,
};
const deviations = [
  { title: "Remains closed", end: [20, 118] as const },
  { title: "Opens without a BakuCore", end: [140, 36] as const },
  { title: "Undershoot", end: candidates.undershoot },
  { title: "Overshoot", end: candidates.overshoot },
  { title: "Left deviation", end: candidates.left },
  { title: "Right deviation", end: candidates.right },
];

export function DeviationIllustration() {
  return <div className={styles.schematicGrid} aria-label="Examples of roll deviations">
    {deviations.map(({ title, end }) => <figure className={styles.schematic} key={title}>
      <svg viewBox="0 0 160 148" role="img" aria-label={title + ": dashed intended path and solid resolved path"}>
        {Object.values(candidates).map(([x, y]) => <Hex key={x + "," + y} x={x} y={y} kind={end[0] === x && end[1] === y ? "picked" : "core"}/>)}
        <Hex x={target[0]} y={target[1]} kind="target"/>
        <Arrow from={[80, 142]} to={target} dashed/>
        <Arrow from={[80, 142]} to={end}/>
      </svg>
      <figcaption>{title}</figcaption>
    </figure>)}
  </div>;
}

export function ContestIllustration() {
  return <div className={styles.contestGrid}>
    <figure className={styles.schematic}>
      <svg viewBox="0 0 220 145" role="img" aria-label="Two opposing rolls contest one primary Core. The winning roll collects it and the opposing roll opens without a Core.">
        <Hex x={110} y={72} kind="picked" radius={25}/>
        <Arrow from={[110, 140]} to={[110, 72]}/>
        <Arrow from={[110, 5]} to={[110, 42]} opposing/>
        <text className={styles.svgLabel} x={160} y={40}>Opens</text>
        <text className={styles.svgLabel} x={160} y={52}>without Core</text>
        <text className={styles.svgLabel} x={165} y={94}>Core collected</text>
      </svg>
      <figcaption>Contested primary pickup</figcaption>
    </figure>
    <figure className={styles.schematic}>
      <svg viewBox="0 0 220 145" role="img" aria-label="Each Bakugan collects its own primary Core. The attempted secondary pickup yields to the opposing primary pickup.">
        <Hex x={110} y={51} kind="picked" radius={25}/>
        <Hex x={110} y={94.3} kind="picked" radius={25}/>
        <Arrow from={[110, 5]} to={[110, 51]} opposing/>
        <Arrow from={[110, 140]} to={[110, 94.3]}/>
        <Arrow from={[110, 94.3]} to={[110, 51]} dashed/>
        <text className={styles.svgLabel} x={169} y={49}>Primary wins</text>
        <text className={styles.svgLabel} x={54} y={69}>Second Core</text>
        <text className={styles.svgLabel} x={54} y={81}>denied</text>
      </svg>
      <figcaption>Primary pickup takes precedence</figcaption>
    </figure>
  </div>;
}
