import type { ReactNode } from "react";
import styles from "./GameScreen.module.css";
export function ZoneCounter({children, label, wide = false, energy = false}:{
  children: ReactNode; label?: string; wide?: boolean; energy?: boolean;
}) {
  return <strong className={energy ? styles.energyIndicator : styles.zoneCount}
    data-counter-shape={wide || energy ? "pill" : "circle"} data-floating-energy={energy||undefined}
    aria-label={label} aria-hidden={label ? undefined : true}>{children}</strong>;
}
