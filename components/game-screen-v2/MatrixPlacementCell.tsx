import type { KeyboardEvent } from "react";
import { cellPosition, cellPolygon, MATRIX_CORE_SIZE } from "./hideMatrixGeometry";
import styles from "./CorePlacementLayer.module.css";
export function MatrixPlacementCell({cellId,oppositePerspective,available,art,onSelect}:{
  cellId:string;oppositePerspective:boolean;available:boolean;art?:string;onSelect:()=>void;
}) {
  const position=cellPosition(cellId,oppositePerspective);
  if (!position) return null;
  const activate=()=>{if(available)onSelect();};
  const keyDown=(event:KeyboardEvent<SVGGElement>)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate();}};
  return <g className={styles.matrixCell} data-core-cell={cellId} data-occupied={Boolean(art)} data-legal={available}
    role={available?"button":undefined} tabIndex={available?0:undefined} aria-label={art?`Occupied cell ${cellId}`:`Place BakuCore at ${cellId}`}
    onClick={activate} onKeyDown={keyDown}>
    <polygon points={cellPolygon(cellId,oppositePerspective)} />
    {art?<image href={art} x={position.x-MATRIX_CORE_SIZE/2} y={position.y-MATRIX_CORE_SIZE/2} width={MATRIX_CORE_SIZE} height={MATRIX_CORE_SIZE} preserveAspectRatio="xMidYMid meet" />:available?<text x={position.x} y={position.y} dominantBaseline="central" textAnchor="middle">+</text>:null}
  </g>;
}
