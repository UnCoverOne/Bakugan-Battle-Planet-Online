"use client";

import { useCallback, useEffect, useRef } from "react";
import { LucideIcon, type LucideIconName } from "../design-system/LucideIcon";
import { ARTWORK_MIN_ZOOM, ARTWORK_MAX_ZOOM, artworkZoomPercent, type ArtworkTransform } from "../../lib/card-creator/templates";
import styles from "./CardCreator.module.css";

type NudgeButtonProps = { label: string; icon: LucideIconName; disabled: boolean; onStep: (repeating: boolean) => void };

/** Pointer buttons support a precise tap or sustained movement; keyboard/AT activation remains native. */
function NudgeButton({ label, icon, disabled, onStep }: NudgeButtonProps) {
  const action = useRef(onStep);
  action.current = onStep;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);
  useEffect(() => {
    const cancel = () => stop();
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      stop();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [stop]);
  const repeat = () => {
    action.current(true);
    timer.current = setTimeout(repeat, 70);
  };
  return <button className="bb-button" type="button" aria-label={label} title={label} disabled={disabled}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || disabled) return;
      stop();
      event.currentTarget.setPointerCapture(event.pointerId);
      action.current(false);
      timer.current = setTimeout(repeat, 320);
    }}
    onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onBlur={stop}
    onClick={event => { if (event.detail === 0) action.current(false); }}>
    <LucideIcon name={icon} size={19}/>
  </button>;
}

type Props = {
  transform: ArtworkTransform;
  maxX: number;
  maxY: number;
  cropGuide: boolean;
  onGuide: () => void;
  onZoom: (zoom: number) => void;
  onZoomStep: (delta: number) => void;
  onNudge: (x: number, y: number) => void;
  onFit: () => void;
  onCenter: () => void;
  onReset: () => void;
};

export function ArtworkControls({ transform, maxX, maxY, cropGuide, onGuide, onZoom, onZoomStep, onNudge, onFit, onCenter, onReset }: Props) {
  const zoom = artworkZoomPercent(transform.zoom);
  const min = ARTWORK_MIN_ZOOM * 100, max = ARTWORK_MAX_ZOOM * 100;
  const epsilon = 0.000001;
  const centered = Math.abs(transform.x) < epsilon && Math.abs(transform.y) < epsilon;
  const fitted = transform.zoom <= ARTWORK_MIN_ZOOM;
  const direction = (label: string, icon: LucideIconName, x: number, y: number, disabled: boolean) =>
    <NudgeButton label={label} icon={icon} disabled={disabled} onStep={repeat => onNudge(x * (repeat ? 8 : 2), y * (repeat ? 8 : 2))}/>;

  return <div className={styles.artworkControls}>
    <div className={styles.zoomControls}>
      <div className={styles.labelRow}><label htmlFor="creator-artwork-zoom">Zoom</label><output htmlFor="creator-artwork-zoom">{zoom}%</output></div>
      <div className={styles.zoomRow}>
        <button className="bb-button" type="button" aria-label="Zoom out artwork" title="Zoom out" disabled={transform.zoom <= ARTWORK_MIN_ZOOM} onClick={() => onZoomStep(-10)}><LucideIcon name="minus" size={18}/></button>
        <input id="creator-artwork-zoom" type="range" min={min} max={max} step={1} value={zoom}
          aria-label="Artwork zoom" aria-valuetext={zoom + "%"} onChange={event => onZoom(Number(event.target.value) / 100)}/>
        <button className="bb-button" type="button" aria-label="Zoom in artwork" title="Zoom in" disabled={transform.zoom >= ARTWORK_MAX_ZOOM} onClick={() => onZoomStep(10)}><LucideIcon name="plus" size={18}/></button>
      </div>
    </div>
    <div className={styles.positionControls}>
      <div className={styles.positionPadGroup}>
        <span className={styles.controlLabel}>Position</span>
        <div className={styles.positionPad} role="group" aria-label="Artwork position">
          {direction("Move up", "arrow-up", 0, -1, transform.y <= -maxY + epsilon)}
          {direction("Move left", "arrow-left", -1, 0, transform.x <= -maxX + epsilon)}
          <button type="button" className="bb-button" aria-label="Centre artwork" title="Centre artwork" disabled={centered} onClick={onCenter}><span className={styles.centerMark} aria-hidden="true">⊙</span></button>
          {direction("Move right", "arrow-right", 1, 0, transform.x >= maxX - epsilon)}
          {direction("Move down", "arrow-down", 0, 1, transform.y >= maxY - epsilon)}
        </div>
      </div>
      <div className={styles.artworkQuickActions}>
        <button type="button" className="bb-button" disabled={fitted} onClick={onFit}><LucideIcon name="maximize" size={17}/>Fit to frame</button>
        <button type="button" className="bb-button" disabled={fitted && centered} onClick={onReset}><LucideIcon name="refresh-cw" size={17}/>Reset placement</button>
        <button type="button" className="bb-button" aria-pressed={cropGuide} onClick={onGuide}><LucideIcon name={cropGuide ? "eye" : "eye-off"} size={17}/>Crop guide</button>
      </div>
    </div>
  </div>;
}
