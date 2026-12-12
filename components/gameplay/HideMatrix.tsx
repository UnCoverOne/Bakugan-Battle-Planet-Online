"use client";
import { useId, type ReactNode } from "react";
import { MATRIX_EDGE_PATH, MATRIX_VIEW_BOX, GRID_CENTER_X, GRID_CENTER_Y, MATRIX_HEIGHT, GRID_WIDTH, GRID_HEIGHT } from "./hideMatrixGeometry";
import styles from "./HideMatrix.module.css";

export function HideMatrix({children,label}:{children?:ReactNode;label?:string}) {
  const maskId=useId(), gradientId=useId();
  return <svg className={styles.canvas} viewBox={MATRIX_VIEW_BOX} preserveAspectRatio="xMidYMid meet" aria-label={label} aria-hidden={label ? undefined : true}>
    <defs>
      <radialGradient id={gradientId} gradientUnits="userSpaceOnUse" cx={GRID_CENTER_X} cy={GRID_CENTER_Y} r={MATRIX_HEIGHT/2}>
        <stop offset="0%" stopColor="white" stopOpacity=".65" />
        <stop offset="50%" stopColor="white" stopOpacity=".45" />
        <stop offset="100%" stopColor="white" stopOpacity=".2" />
      </radialGradient>
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={GRID_WIDTH} height={GRID_HEIGHT}>
        <rect width={GRID_WIDTH} height={GRID_HEIGHT} fill={`url(#${gradientId})`} />
      </mask>
    </defs>
    <path className={styles.edges} d={MATRIX_EDGE_PATH} mask={`url(#${maskId})`} />
    {children}
  </svg>;
}
export function LiveHideMatrix() {
  return <div className={styles.liveRegion} data-hide-matrix-region="true"><HideMatrix /></div>;
}
