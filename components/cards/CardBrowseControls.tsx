"use client";
import type { KeyboardEvent } from "react";
import type { GameCard } from "../../lib/game";
import type { cardBrowsePosition } from "../../lib/card-browse";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "./CardBrowseControls.module.css";

export type CardBrowsePosition = ReturnType<typeof cardBrowsePosition>;

export function CardBrowseControls({position,onSelect,disabled=false,segmented=false}:{position:CardBrowsePosition;onSelect:(card:GameCard)=>void;disabled?:boolean;segmented?:boolean}) {
  if (!position) return null;
  return <div className={segmented ? `${styles.navigation} ${styles.segmented}` : styles.navigation} role="group" aria-label="Browse cards">
    <button data-bb-control="button" type="button" aria-label="Previous card" title="Previous card" disabled={disabled||!position.previous} onClick={()=>position.previous&&onSelect(position.previous)}><LucideIcon name="chevron-left" size={18}/></button>
    <span role="status" aria-label="Card position" aria-live="polite">{position.index+1} / {position.total}</span>
    <button data-bb-control="button" type="button" aria-label="Next card" title="Next card" disabled={disabled||!position.next} onClick={()=>position.next&&onSelect(position.next)}><LucideIcon name="chevron-right" size={18}/></button>
  </div>;
}

export function browseCardKey(event:KeyboardEvent<HTMLElement>,position:CardBrowsePosition,onSelect:(card:GameCard)=>void) {
  if (!position||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!["ArrowLeft","ArrowRight"].includes(event.key)) return;
  const target=event.target;
  if (!(target instanceof HTMLElement)||target.closest('input,textarea,select,[contenteditable],[role="tablist"],[role="slider"],[role="spinbutton"],[role="combobox"],[data-printing-navigation]')) return;
  const next=event.key==="ArrowLeft"?position.previous:position.next;
  event.preventDefault();
  event.stopPropagation();
  if(next)onSelect(next);
}
