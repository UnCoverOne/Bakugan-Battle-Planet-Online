"use client";
import {useLayoutEffect,useRef} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {GameSymbol} from "../cards/GameEffectText";
import type {MatchEndView} from "../../lib/match-result-navigation";
import styles from "./MatchEndWindow.module.css";

const labels:Record<MatchEndView["outcome"],string>={victory:"Victory",defeat:"Defeat",draw:"Draw",cancelled:"Cancelled",abandoned:"Abandoned",unknown:"Game ended"};

export function MatchEndWindow({view,busy,error,onClose,onContinue,celebrate,continueLabel}:{continueLabel?:string;celebrate?:boolean;view:MatchEndView;busy:boolean;error:string;onClose:()=>void;onContinue:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),close=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const element=dialog.current;if(!element)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    element.showModal();close.current?.focus();
    return()=>{
      if(element.open)element.close();
      requestAnimationFrame(()=>{
        if(document.querySelector("dialog[open]:modal"))return;
        const reopen=document.querySelector<HTMLButtonElement>('[data-hud-region="action"] [data-action="exit"]');
        if(reopen?.isConnected&&!reopen.disabled)reopen.focus();else if(previous?.isConnected)previous.focus();
      });
    };
  },[view.key]);
  return <dialog ref={dialog} className={styles.window} data-match-end="true" data-match-celebrate={celebrate||undefined} data-outcome={view.outcome} aria-labelledby="match-end-title" aria-describedby={view.reason?"match-end-reason":undefined} aria-busy={busy}
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header className={styles.header}><button ref={close} className={styles.close} type="button" aria-label="Close result window" title="Close" disabled={busy} onClick={onClose}><LucideIcon name="x" size={24}/></button></header>
    <div className={styles.body}>
      {!view.complete&&<span className={styles.game}>Game {view.gameNumber}</span>}
      <span data-outcome-symbol className={styles.symbol} aria-hidden="true">{view.outcome==="victory"?<GameSymbol token="[Victor]" className={styles.victor}/>:view.outcome==="defeat"?<LucideIcon name="x" size={44}/>:view.outcome==="draw"?<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 9h14M5 15h14"/></svg>:<LucideIcon name="flag" size={44}/>}</span>
      <h2 id="match-end-title">{labels[view.outcome]}</h2>
      {view.reason&&<p id="match-end-reason" className={styles.reason}>{view.reason}</p>}
      {view.format==="bo3"&&view.score.every(n=>n!==null)&&<div data-result-score className={styles.score} aria-label={`Series score: you ${view.score[0]}, opponent ${view.score[1]}`}><strong>{view.score[0]}</strong><span>:</span><strong>{view.score[1]}</strong></div>}
    </div>
    <footer className={styles.footer}>
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      <button type="button" className={styles.proceed} disabled={busy} onClick={onContinue}>{busy?"Continuing…":continueLabel??(view.complete?"View Match Result":"Continue")}<LucideIcon name="arrow-right" size={18}/></button>
    </footer>
  </dialog>;
}
