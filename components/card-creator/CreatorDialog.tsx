"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "./CardCreator.module.css";

export function CreatorDialog({ title, children, onClose, fullScreen = false }: { title: string; children: ReactNode; onClose: () => void; fullScreen?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (document.activeElement === document.body && previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true});
    };
  }, []);
  return <dialog ref={ref} data-bb-control="dialog" className={fullScreen ? styles.inspectionDialog : styles.creatorSheet} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.dialogContent}>
      <header className={styles.dialogHeader}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="bb-button bb-button--quiet" aria-label="Close dialog" onClick={onClose}><LucideIcon name="x" size={22}/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

type Point = { x: number; y: number };

export function InspectionDialog({ canvasRef, width, height, onClose }: { canvasRef: RefObject<HTMLCanvasElement | null>; width: number; height: number; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const updateZoom = (value: number) => setZoom(Math.max(1, Math.min(3, value)));
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId), target = viewport.current;
    if (!previous || !target) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      if (before > 0) setZoom(value => Math.max(1, Math.min(3, value * after / before)));
    } else {
      target.scrollLeft += previous.x - next.x;
      target.scrollTop += previous.y - next.y;
    }
  }
  return <CreatorDialog title="Card preview" onClose={onClose} fullScreen>
    <div ref={viewport} className={styles.inspectionViewport} onPointerDown={event => {
      if (event.button !== 0) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={move}
      onPointerUp={event => pointers.current.delete(event.pointerId)}
      onPointerCancel={event => pointers.current.delete(event.pointerId)}
      onLostPointerCapture={event => pointers.current.delete(event.pointerId)}>
      <div className={styles.inspectionStage} style={{ "--inspection-zoom": zoom, "--inspection-aspect": width / height } as CSSProperties}>
        <canvas ref={canvasRef} width={width} height={height} aria-label="Full-size card preview"/>
      </div>
    </div>
    <div className={styles.inspectionControls}>
      <button type="button" className="bb-button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => updateZoom(zoom - .25)}><LucideIcon name="minus"/></button>
      <button type="button" className="bb-button bb-button--quiet" aria-label="Reset preview zoom" onClick={() => { updateZoom(1); viewport.current?.scrollTo(0, 0); }}>{Math.round(zoom * 100)}%</button>
      <button type="button" className="bb-button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => updateZoom(zoom + .25)}><LucideIcon name="plus"/></button>
    </div>
  </CreatorDialog>;
}
