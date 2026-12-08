"use client";

import { useSyncExternalStore } from "react";

export type BoardChoiceHudState = {
  id: string;
  matchId: string;
  playerId: string;
  prompt: string;
  targetKind?: import("../../lib/rules/choices").ChoiceKind;
  field?: import("../../lib/rules/choices").ChoiceField;
  sourceId?: string;
  sourceName?: string;
  sourceCard?: import("../../lib/game").GameCard;
  sourceEffectId?: string;
  selectedIds?: readonly string[];
  discardOwners?: readonly ("player"|"opponent")[];
  confirmLabel?: string;
  secondaryLabel?:string;
  secondary?:()=>void;
  secondaryDisabled?:boolean;
  controls?:import("react").ReactNode;
  presentation?:"physical"|"binary"|"number"|"options"|"order"|"trigger-order"|"deck-browser";
  canDecline?:boolean;
  decline?:()=>void;
  canBack?:boolean;
  back?:()=>void;
  canCancel: boolean;
  canConfirm: boolean;
  busy: boolean;
  error: string;
  confirm: () => void;
  cancel: () => void;
  clearError: () => void;
};

type BoardChoicePromptInput = {
  sourceName: string;
  fieldLabel: string;
  targetKind: string;
  selectedNames: string[];
  minimum: number;
  maximum: number;
  complete: boolean;
  canCancel: boolean;
};

export function boardChoicePrompt(input:BoardChoicePromptInput){
  const count=input.selectedNames.length;
  const range=input.minimum===input.maximum?String(input.maximum):input.minimum+"–"+input.maximum;
  return input.fieldLabel+" · "+count+"/"+range;
}

let snapshot: BoardChoiceHudState | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return snapshot;
}

export function publishBoardChoiceHud(next: BoardChoiceHudState) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function clearBoardChoiceHud(id: string) {
  if (snapshot?.id !== id) return;
  snapshot = null;
  for (const listener of listeners) listener();
}

export function useBoardChoiceHud() {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}
