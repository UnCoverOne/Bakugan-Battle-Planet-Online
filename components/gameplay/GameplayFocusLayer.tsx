"use client";

import {createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {FOCUS_FADE_IN_MS, FOCUS_FADE_OUT_MS} from "./gameplayFocusState";
import styles from "./GameplayFocusLayer.module.css";

type FocusContextValue = {
  registerSurface: (surface: HTMLDivElement | null) => void;
  foreground: HTMLElement | null;
  mode: "live" | "replay";
};
const FocusContext = createContext<FocusContextValue>({
  registerSurface: () => undefined, foreground: null, mode: "live",
});

export function useGameplayFocusSurface() {
  return useContext(FocusContext).registerSurface;
}

/** One scrim per registered battlefield, independent of dialogs and input eligibility. */
export function GameplayFocusProvider({children, mode, portalRoot}: {
  children: ReactNode; mode: "live" | "replay"; portalRoot?: HTMLElement | null;
}) {
  const runtime = useMotionRuntime();
  const reduced = useReducedMotion();
  const [surface, registerSurface] = useState<HTMLDivElement | null>(null);
  const [liveRoot, setLiveRoot] = useState<HTMLElement | null>(null);
  const [target, setTarget] = useState(0);
  useLayoutEffect(()=>{const update=()=>setTarget(runtime.focusOpacity);update();return runtime.subscribe(update);},[runtime]);
  const scrim = useRef<HTMLDivElement>(null);
  const opacity = useRef(0);
  const sequence = useRef(0);
  useLayoutEffect(() => { if (mode === "live") setLiveRoot(document.body); }, [mode]);
  const foreground = mode === "replay" ? portalRoot ?? null : liveRoot;
  const value = useMemo<FocusContextValue>(() => ({
    registerSurface, foreground, mode,
  }), [foreground, mode]);

  useLayoutEffect(() => {
    const paint = (next: number) => {
      opacity.current = next;
      if (scrim.current) scrim.current.style.opacity = String(next);
    };
    if (!surface) { paint(0); return; }
    const from = opacity.current;
    paint(from);
    if (reduced || document.hidden || from === target) { paint(document.hidden ? 0 : target); return; }
    let disposed = false;
    const cancel = runtime.schedule({
      id: "gameplay-focus:" + ++sequence.current,
      resource: "gameplay-focus:surface",
      duration: target > from ? FOCUS_FADE_IN_MS : FOCUS_FADE_OUT_MS,
      onFrame: progress => paint(from + (target - from) * progress),
      onSettle: reason => {
        if (!disposed) paint(reason === "complete" ? target : 0);
      },
    });
    return () => { disposed = true; cancel(); };
  }, [runtime, surface, target, reduced]);

  return <FocusContext.Provider value={value}>
    {children}
    {surface && createPortal(<div ref={scrim} className={styles.scrim} data-gameplay-focus-scrim aria-hidden="true"/>, surface)}
  </FocusContext.Provider>;
}

/** Visual-only foreground. Rules, not a modal or a focus trap, govern interaction. */
export function GameplayFocusLayer({label, children}: {label:string;children:ReactNode}) {
  const {foreground, mode} = useContext(FocusContext);
  if (!foreground) return null;
  return createPortal(
    <div className={styles.foreground} data-focus-mode={mode} data-gameplay-focus-presentation>
      <section className={styles.content} aria-label={label}>{children}</section>
    </div>, foreground,
  );
}
