"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { MatchState } from "../../lib/game";
import { LucideIcon } from "../design-system/LucideIcon";
import { GameplayPreviewArtwork } from "./GameplayPreviewArtwork";
import {
  activateCardPreviewTarget,
  cardPreviewRequestIsCurrent,
  clearCardPreviewTarget,
  EMPTY_CARD_PREVIEW_OWNERSHIP,
  type CardPreviewOwnership,
} from "./cardPreviewState";
import {
  decodePreviewArtwork,
  describePreviewElement,
  previewElementFromTarget,
  synchronizeDiscardCardTypes,
  type CardPreviewDescriptor,
  type PreviewElement,
} from "./cardPreviewController";
import styles from "./CardPreviewLayer.module.css";

type PreviewRenderState = {
  status: "idle" | "pending" | "visible" | "fallback";
  descriptor: CardPreviewDescriptor | null;
};

const CARD_PREVIEW_CLEAR_EVENT = "bbp-card-preview-clear";

/**
 * Clicking a hand card gives it DOM focus so it can remain selected. That focus
 * is gameplay state, not inspection intent. Hand previews therefore belong to
 * the live pointer target only; other zones may still use keyboard focus.
 */
export function previewElementFromFocusTarget(target: EventTarget | null): PreviewElement | null {
  const element = previewElementFromTarget(target);
  if (!element || element.closest('[data-zone-kind="hand"]')&&!element.closest("[data-target-valid=true]")) return null;
  return element;
}

export function CardPreviewLayer({ match,playerId }: { match?: MatchState | null;playerId?:string }) {
  const [renderState, setRenderState] = useState<PreviewRenderState>({
    status: "idle",
    descriptor: null,
  });
  const matchRef = useRef<MatchState | null>(match ?? null);
  const viewerRef=useRef(playerId);viewerRef.current=playerId;
  const pointerElement = useRef<PreviewElement | null>(null);
  const focusElement = useRef<PreviewElement | null>(null);
  const elementTokens = useRef(new WeakMap<PreviewElement, string>());
  const nextElementToken = useRef(1);
  const ownership = useRef<CardPreviewOwnership>(EMPTY_CARD_PREVIEW_OWNERSHIP);
  const pendingFrame = useRef<number | null>(null);
  const previewRef=useRef<HTMLElement|null>(null);
  const linger=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [dock,setDock]=useState<{left:number;maxWidth:number}|null>(null);

  matchRef.current = match ?? null;

  const cancelPendingFrame = useCallback(() => {
    if (pendingFrame.current == null) return;
    window.cancelAnimationFrame(pendingFrame.current);
    pendingFrame.current = null;
  }, []);

  const tokenForElement = useCallback((element: PreviewElement) => {
    const existing = elementTokens.current.get(element);
    if (existing) return existing;
    const token = `preview-target-${nextElementToken.current}`;
    nextElementToken.current += 1;
    elementTokens.current.set(element, token);
    return token;
  }, []);

  const clearPreview = useCallback(() => {
    cancelPendingFrame();
    ownership.current = clearCardPreviewTarget(ownership.current);
    setRenderState((previous) => ({ status: "idle", descriptor: previous.descriptor }));
  }, [cancelPendingFrame]);

  const requestPreview = useCallback((descriptor: CardPreviewDescriptor | null) => {
    if (!descriptor) {
      if (ownership.current.targetId) clearPreview();
      return;
    }
    if (ownership.current.targetId === descriptor.targetId) return;

    cancelPendingFrame();
    const nextOwnership = activateCardPreviewTarget(ownership.current, descriptor.targetId);
    ownership.current = nextOwnership;
    setRenderState({ status: "pending", descriptor });

    pendingFrame.current = window.requestAnimationFrame(() => {
      pendingFrame.current = null;
      void decodePreviewArtwork(descriptor.src).then((loaded) => {
        if (!cardPreviewRequestIsCurrent(
          ownership.current,
          descriptor.targetId,
          nextOwnership.generation,
        )) return;
        setRenderState({
          status: loaded ? "visible" : "fallback",
          descriptor,
        });
      });
    });
  }, [cancelPendingFrame, clearPreview]);

  const reconcileTargets = useCallback(() => {
    if(document.documentElement.dataset.cardDragActive==="true"){pointerElement.current=null;focusElement.current=null;requestPreview(null);return;}
    const unavailable=(element:PreviewElement|null)=>Boolean(element&&(!element.isConnected||element.closest('[data-batch-pass-through="true"],[data-batch-terminal="true"],[data-animation-owned="true"]')));
    if (unavailable(pointerElement.current)) pointerElement.current = null;
    if (unavailable(focusElement.current)) focusElement.current = null;
    const activeElement = pointerElement.current ?? focusElement.current;
    requestPreview(activeElement
      ? describePreviewElement(matchRef.current, activeElement, tokenForElement(activeElement),viewerRef.current)
      : null);
  }, [requestPreview, tokenForElement]);

  useEffect(() => {
    synchronizeDiscardCardTypes(match ?? null, document);
    reconcileTargets();
  }, [match, reconcileTargets]);

  useEffect(() => {
    const cancelLinger=()=>{if(linger.current!==null){clearTimeout(linger.current);linger.current=null;}};
    const inPreview=(target:EventTarget|null)=>target instanceof Node&&Boolean(previewRef.current?.contains(target));
    const setPointerTarget = (element: PreviewElement | null) => {
      cancelLinger();
      if(document.documentElement.dataset.cardDragActive==="true")return;
      if (pointerElement.current === element) return;
      pointerElement.current = element;
      reconcileTargets();
    };
    const setFocusTarget = (element: PreviewElement | null) => {
      if(document.documentElement.dataset.cardDragActive==="true")return;
      if (focusElement.current === element) return;
      focusElement.current = element;
      reconcileTargets();
    };
    const clearAllTargets = () => {
      pointerElement.current = null;
      focusElement.current = null;
      clearPreview();
    };

    let touchInspectTimer:number|null=null;
    let touchOrigin:{x:number;y:number}|null=null;
    const cancelTouchInspect=()=>{if(touchInspectTimer!==null)window.clearTimeout(touchInspectTimer);touchInspectTimer=null;touchOrigin=null;};
    const onTouchMove=(event:PointerEvent)=>{if(touchOrigin&&Math.hypot(event.clientX-touchOrigin.x,event.clientY-touchOrigin.y)>10)cancelTouchInspect();};
    const onPointerDown = (event: PointerEvent) => {
      if (document.documentElement.dataset.cardDragActive==="true"||event.pointerType !== "touch"||inPreview(event.target)) return;
      cancelTouchInspect();
      const candidate=event.target instanceof Element?event.target.closest("[data-target-candidate]"):null;
      if(candidate){const element=previewElementFromTarget(event.target);setPointerTarget(null);touchOrigin={x:event.clientX,y:event.clientY};if(element)touchInspectTimer=window.setTimeout(()=>{touchInspectTimer=null;setPointerTarget(element);},450);return;}
      // Touch devices have no persistent hover target. Keep the tapped card as
      // the inspection target until the player taps another card or UI area.
      setPointerTarget(previewElementFromTarget(event.target));
    };
    const onPointerOver = (event: PointerEvent) => {
      if (document.documentElement.dataset.cardDragActive==="true"||event.pointerType === "touch") return;
      if(inPreview(event.target)){cancelLinger();return;}
      const next=previewElementFromTarget(event.target);
      if(next)setPointerTarget(next);
      else if(!linger.current)setPointerTarget(null);
    };
    const onPointerOut = (event: PointerEvent) => {
      if (document.documentElement.dataset.cardDragActive==="true"||event.pointerType === "touch") return;
      if(inPreview(event.relatedTarget)){cancelLinger();return;}
      const current = previewElementFromTarget(event.target);
      if(!inPreview(event.target)&&(!current||pointerElement.current!==current))return;
      const next=previewElementFromTarget(event.relatedTarget);
      if(next&&next!==current)setPointerTarget(next);
      else if(!next){cancelLinger();linger.current=setTimeout(()=>{linger.current=null;setPointerTarget(null);},180);}
    };
    const onFocusIn = (event: FocusEvent) => {
      if(!inPreview(event.target))setFocusTarget(previewElementFromFocusTarget(event.target));
    };
    const onFocusOut = (event: FocusEvent) => {
      if(inPreview(event.relatedTarget))return;
      if(inPreview(event.target)){setFocusTarget(previewElementFromFocusTarget(event.relatedTarget));return;}
      const current = previewElementFromFocusTarget(event.target);
      if (!current || focusElement.current !== current) return;
      const next = previewElementFromFocusTarget(event.relatedTarget);
      if (next !== current) setFocusTarget(next);
    };
    const onVisibilityChange = () => {
      if (document.hidden) clearAllTargets();
    };

    let mutationFrame = 0;
    const observer = new MutationObserver(() => {
      if (mutationFrame) return;
      mutationFrame = window.requestAnimationFrame(() => {
        mutationFrame = 0;
        synchronizeDiscardCardTypes(matchRef.current, document);
        if (
          (pointerElement.current && (!pointerElement.current.isConnected||pointerElement.current.closest('[data-batch-pass-through="true"],[data-batch-terminal="true"],[data-animation-owned="true"]')))
          || (focusElement.current && (!focusElement.current.isConnected||focusElement.current.closest('[data-batch-pass-through="true"],[data-batch-terminal="true"],[data-animation-owned="true"]')))
        ) reconcileTargets();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes:true, attributeFilter:["data-batch-pass-through","data-batch-terminal","data-animation-owned"] });

    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"&&ownership.current.targetId&&!document.querySelector("dialog[open]:modal,[role=dialog][aria-modal=true]")){event.preventDefault();event.stopPropagation();clearAllTargets();}};
    document.addEventListener("keydown",escape,true);
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointermove",onTouchMove,{passive:true});document.addEventListener("pointerup",cancelTouchInspect);document.addEventListener("pointercancel",cancelTouchInspect);
    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerout", onPointerOut, { passive: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", clearAllTargets);
    window.addEventListener(CARD_PREVIEW_CLEAR_EVENT, clearAllTargets);
    return () => {
      if (mutationFrame) window.cancelAnimationFrame(mutationFrame);
      observer.disconnect();
      cancelLinger();
      document.removeEventListener("keydown",escape,true);
      cancelPendingFrame();
      ownership.current = clearCardPreviewTarget(ownership.current);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointermove",onTouchMove);document.removeEventListener("pointerup",cancelTouchInspect);document.removeEventListener("pointercancel",cancelTouchInspect);cancelTouchInspect();
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", clearAllTargets);
      window.removeEventListener(CARD_PREVIEW_CLEAR_EVENT, clearAllTargets);
    };
  }, [cancelPendingFrame, clearPreview, reconcileTargets]);

  const descriptor = renderState.descriptor;
  const visible = renderState.status === "visible" || renderState.status === "fallback";
  useEffect(()=>{if(descriptor?.dock!=="event-log"){setDock(null);return;}const el=document.getElementById("match-event-log-panel");if(!el)return;const update=()=>{const rect=el.getBoundingClientRect();const room=innerWidth-rect.right-14;if(room>=160)setDock({left:rect.right+8,maxWidth:room});else if(rect.left>=160)setDock({left:8,maxWidth:rect.left-14});else setDock({left:8,maxWidth:innerWidth-16});};update();const observer=new ResizeObserver(update);observer.observe(el);window.addEventListener("resize",update);return()=>{observer.disconnect();window.removeEventListener("resize",update);};},[descriptor?.dock]);
  const fallback = renderState.status === "fallback";

  return (
    <aside
      ref={previewRef}
      className={styles.preview}
      style={dock?{left:dock.left,right:"auto",maxWidth:dock.maxWidth,"--preview-available-width":dock.maxWidth+"px"} as CSSProperties:undefined}
      data-interaction={descriptor?.targets?.length?"true":"false"}
      aria-hidden={!visible}
      aria-label={visible && descriptor ? `${descriptor.label} enlarged preview` : undefined}
      data-card-preview="true"
      data-card-preview-visible={visible ? "true" : "false"}
      data-card-preview-status={renderState.status}
      data-card-preview-side={descriptor?.side ?? "left"}
      data-card-preview-orientation={descriptor?.orientation ?? "vertical"}
      data-card-preview-kind={descriptor?.previewKind ?? "card"}
      data-card-preview-type={descriptor?.cardType}
    >
      {descriptor&&visible&&<div className={styles.row}>
        <GameplayPreviewArtwork key={descriptor.targetId} item={descriptor} initialLoaded={!fallback}/>
        {Boolean(descriptor.targets?.length)&&<>
          <span className={styles.arrow} aria-label={descriptor.targets?.some(t=>t.relation==="target")?"Targets":"Affects"}><LucideIcon name="arrow-right" size={24}/></span>
          <div className={styles.targets} tabIndex={0} aria-label="Affected and targeted elements">
            {descriptor.targets?.map((target,index)=><GameplayPreviewArtwork key={target.key??index} item={target}/>)}
          </div>
        </>}
      </div>}
    </aside>
  );
}
