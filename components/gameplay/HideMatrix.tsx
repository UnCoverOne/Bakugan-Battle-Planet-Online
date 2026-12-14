"use client";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { MATRIX_EDGE_PATH, MATRIX_VIEW_BOX, GRID_CENTER_X, GRID_CENTER_Y, MATRIX_HEIGHT, GRID_WIDTH, GRID_HEIGHT, MATRIX_VIEW_WIDTH, portraitMatrixScale } from "./hideMatrixGeometry";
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
export function LiveHideMatrix({cells,placement=false}:{cells:readonly string[];placement?:boolean}) {
  const ref=useRef<HTMLDivElement>(null);
  const cellKey=[...new Set(cells)].sort().join(",");
  useLayoutEffect(()=>{
    const region=ref.current,board=region?.closest<HTMLElement>('[data-gameplay-surface]');
    if(!region||!board)return;
    const groups=Array.from(board.querySelectorAll<HTMLElement>('[data-zone-group]'));
    const update=()=>{
      if(placement||getComputedStyle(region).getPropertyValue("--portrait-matrix-enabled").trim()!=="1"){
        region.style.removeProperty("--portrait-matrix-width");return;
      }
      const width=board.clientWidth,height=board.clientHeight;
      if(!width||!height)return;
      // The four zone groups are direct, absolutely positioned children of
      // the playmat. Layout-space offsets avoid viewport/zoom transforms.
      const obstacles=groups.filter(g=>getComputedStyle(g).visibility!=="hidden").map(g=>({
        left:g.offsetLeft,top:g.offsetTop,right:g.offsetLeft+g.offsetWidth,bottom:g.offsetTop+g.offsetHeight,
      }));
      const scale=portraitMatrixScale(width,height,cellKey?cellKey.split(","):[],obstacles);
      region.style.setProperty("--portrait-matrix-width",Math.max(0,scale*MATRIX_VIEW_WIDTH)+"px");
    };
    const observer=new ResizeObserver(update);
    observer.observe(board);groups.forEach(g=>observer.observe(g));
    window.addEventListener("resize",update);update();
    return()=>{observer.disconnect();window.removeEventListener("resize",update);region.style.removeProperty("--portrait-matrix-width");};
  },[cellKey,placement]);
  return <div ref={ref} className={styles.liveRegion} data-hide-matrix-region="true"><HideMatrix /></div>;
}
