"use client";
import type { ReactNode } from "react";
import { HideMatrix } from "./HideMatrix";
import styles from "./CorePlacementLayer.module.css";
export function CorePlacementMatrix({label,oppositePerspective,children}:{label:string;oppositePerspective:boolean;children:ReactNode}) {
  return <div className={styles.matrix} data-perspective={oppositePerspective ? "opposite" : "local"}><HideMatrix label={label}>{children}</HideMatrix></div>;
}
