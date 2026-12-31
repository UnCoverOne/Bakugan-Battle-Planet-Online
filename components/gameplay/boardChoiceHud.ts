"use client";

import { createContext, createElement, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {createBoardChoiceStore} from "./boardChoiceStore";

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

type Store=ReturnType<typeof createBoardChoiceStore<BoardChoiceHudState>>;
const BoardChoiceContext=createContext<Store|null>(null);
const emptySnapshot=()=>null;
const emptySubscribe=()=>()=>{};

export function BoardChoiceHudProvider({children}:{children:ReactNode}){
  const [store]=useState(()=>createBoardChoiceStore<BoardChoiceHudState>());
  return createElement(BoardChoiceContext.Provider,{value:store},children);
}

export function useBoardChoiceHud(){
  const store=useContext(BoardChoiceContext);
  return useSyncExternalStore(store?.subscribe??emptySubscribe,store?.getSnapshot??emptySnapshot,emptySnapshot);
}

/** Publish presentation changes only. Commands always delegate to the latest
 * committed callbacks, even when a parent rerenders with new function identities. */
export function usePublishBoardChoiceHud(session:BoardChoiceHudState|null,revision:string){
  const store=useContext(BoardChoiceContext);
  const [owner]=useState(()=>Symbol("decision-hud"));
  const latest=useRef(session);
  const id=session?.id;
  useLayoutEffect(()=>{latest.current=session;});
  useLayoutEffect(()=>{
    if(!store||!id)return;
    return()=>store.clear(owner,id);
  },[store,owner,id]);
  useLayoutEffect(()=>{
    const next=latest.current;
    if(!store||!next||next.id!==id)return;
    const invoke=(key:"confirm"|"cancel"|"clearError"|"secondary"|"decline"|"back")=>()=>{
      const active=latest.current;
      if(active?.id===id&&id&&store.owns(owner,id))active[key]?.();
    };
    store.publish(owner,{
      ...next,confirm:invoke("confirm"),cancel:invoke("cancel"),clearError:invoke("clearError"),
      secondary:next.secondary?invoke("secondary"):undefined,
      decline:next.decline?invoke("decline"):undefined,
      back:next.back?invoke("back"):undefined,
    },revision);
  },[store,owner,id,revision]);
}
