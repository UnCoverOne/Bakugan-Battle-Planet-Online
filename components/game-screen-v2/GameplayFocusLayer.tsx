"use client";

import {createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {useReducedMotion} from "../application/useReducedMotion";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {FOCUS_FADE_IN_MS, FOCUS_FADE_OUT_MS, type GameplayFocusLevel} from "./gameplayFocusState";
import styles from "./GameplayFocusLayer.module.css";

type FocusContextValue = {
  acquire: (owner: string, level: GameplayFocusLevel) => () => void;
  registerSurface: (surface: HTMLDivElement | null) => void;
  foreground: HTMLElement | null;
  mode: "live" | "replay";
};
const FocusContext = createContext<FocusContextValue>({
  acquire: () => () => undefined, registerSurface: () => undefined, foreground: null, mode: "live",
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
  const leases = runtime.focus;
  useLayoutEffect(()=>{const update=()=>setTarget(leases.opacity);update();return runtime.subscribe(update);},[runtime,leases]);
  const scrim = useRef<HTMLDivElement>(null);
  const opacity = useRef(0);
  const sequence = useRef(0);
  useLayoutEffect(() => { if (mode === "live") setLiveRoot(document.body); }, [mode]);
  const foreground = mode === "replay" ? portalRoot ?? null : liveRoot;
  const value = useMemo<FocusContextValue>(() => ({
    acquire: (owner, level) => leases.acquire(owner, level), registerSurface, foreground, mode,
  }), [leases, foreground, mode]);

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

  // A cancelled surface presentation must not retain a dimming lease, even
  // if its owner survives a viewport change or a backgrounded document.
  useLayoutEffect(() => {
    const cancel = () => {
      leases.clear();
      opacity.current = 0;
      if (scrim.current) scrim.current.style.opacity = "0";
    };
    const visibility = () => { if (document.hidden) cancel(); };
    window.addEventListener("resize", cancel);
    window.addEventListener("orientationchange", cancel);
    window.visualViewport?.addEventListener("resize", cancel);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancel();
      window.removeEventListener("resize", cancel);
      window.removeEventListener("orientationchange", cancel);
      window.visualViewport?.removeEventListener("resize", cancel);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [leases]);
  const hadSurface = useRef(false);
  useLayoutEffect(() => {
    if (surface) hadSurface.current = true;
    else if (hadSurface.current) { hadSurface.current = false; leases.clear(); }
  }, [surface, leases]);

  return <FocusContext.Provider value={value}>
    {children}
    {surface && createPortal(<div ref={scrim} className={styles.scrim} data-gameplay-focus-scrim aria-hidden="true"/>, surface)}
  </FocusContext.Provider>;
}

/** A visual owner with its own scoped geometry can share the one scrim. */
export function useGameplayFocusLease(owner:string,level:GameplayFocusLevel,active:boolean){
  const {acquire}=useContext(FocusContext);
  useLayoutEffect(()=>{if(active)return acquire(owner,level);},[acquire,owner,level,active]);
}

/** Visual-only foreground. Rules, not a modal or a focus trap, govern interaction. */
export function GameplayFocusLayer({owner, level = "standard", active = true, label, children}: {
  owner: string; level?: GameplayFocusLevel; active?: boolean; label: string; children: ReactNode;
}) {
  const {acquire, foreground, mode} = useContext(FocusContext);
  useLayoutEffect(() => {
    if (active) return acquire(owner, level);
  }, [acquire, active, owner, level]);
  if (!foreground) return null;
  return createPortal(
    <div className={styles.foreground} data-focus-mode={mode} data-gameplay-focus-presentation>
      <section className={styles.content} aria-label={label}>{children}</section>
    </div>, foreground,
  );
}
