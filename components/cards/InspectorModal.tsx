"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from "react";
import styles from "./InspectorModal.module.css";

// Both the Inspector and its artwork zoom can be open simultaneously. A shared
// lock prevents closing the upper dialog from re-enabling background scrolling.
let openDialogCount = 0;
let originalBodyOverflow = "";

type InspectorModalProps = {
  children: ReactNode;
  dataUi: string;
  titleId: string;
  describedBy?: string;
  onClose?: () => void;
  /** Return true when a nested disclosure consumed Escape before the dialog. */
  onEscape?: () => boolean;
  returnFocusRef?: { current: HTMLElement | null };
  className?: string;
  elevated?: boolean;
  onKeyDown?: (event:ReactKeyboardEvent<HTMLElement>)=>void;
};

export function InspectorModal({
  children,
  dataUi,
  titleId,
  describedBy,
  onClose,
  onEscape,
  returnFocusRef,
  className,
  elevated=false,
  onKeyDown: onPanelKeyDown,
}: InspectorModalProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const onEscapeRef = useRef(onEscape);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    onCloseRef.current = onClose;
    onEscapeRef.current = onEscape;
  }, [onClose, onEscape]);

  useEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current;
    const activeElement = document.activeElement;
    const returnFocus = returnFocusRef?.current
      ?? (activeElement instanceof HTMLElement ? activeElement : null);
    if (openDialogCount === 0) originalBodyOverflow = document.body.style.overflow;
    openDialogCount += 1;
    document.body.style.overflow = "hidden";
    const focusableSelector = [
      "button:not([disabled])",
      "[href]",
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(",");
    const focusable = () => Array.from(panel?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
      .filter((element) => !element.hidden && element.getClientRects().length > 0);
    const frame = window.requestAnimationFrame(() => {
      const first = focusable()[0];
      (first ?? panel)?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      // An enlarged card image opens a second dialog above the Inspector.
      // Only the topmost dialog may handle Escape or trap the Tab key.
      const stack=document.querySelectorAll('[data-inspector-dialog="true"]');
      if(stack[stack.length-1]!==panel)return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!onEscapeRef.current?.()) onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const candidates = focusable();
      if (!candidates.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      if (!panel.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown, true);
      openDialogCount = Math.max(0, openDialogCount - 1);
      if (openDialogCount === 0) document.body.style.overflow = originalBodyOverflow;
      if (returnFocus?.isConnected) window.requestAnimationFrame(() => returnFocus.focus());
    };
  }, [mounted, returnFocusRef, dataUi]);

  if (!mounted) return null;
  return createPortal(
    <div
      data-ui={`${dataUi}-backdrop`}
      className={styles.backdrop}
      data-elevated={elevated||undefined}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current?.();
      }}
    >
      <aside
        ref={panelRef}
        onKeyDown={onPanelKeyDown}
        data-ui={dataUi}
        data-inspector-dialog="true"
        className={[styles.panel, className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {children}
      </aside>
    </div>,
    document.body,
  );
}
