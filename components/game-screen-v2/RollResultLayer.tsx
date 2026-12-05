"use client";
import type {CSSProperties} from "react";
import type {MatchState} from "../../lib/game";
import {CardToken} from "../cards/CardToken";
import {GameSymbol} from "../cards/GameEffectText";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {rollPresentationViews} from "./rollPresentationView";
import type {RollPresentationPhase} from "./bakuCorePresentationState";
import styles from "./RollResultLayer.module.css";

/** Non-modal territory annotations; no backdrop, focus trap or dismissal requirement. */
export function RollResultLayer({match,playerId,phase,onSkip,playbackRate=1}:{match:MatchState;playerId?:string;phase:RollPresentationPhase;onSkip:()=>void;playbackRate?:number}){
  if(phase==="settled")return null;
  const views=rollPresentationViews(match,playerId);
  return <div className={styles.overlay} data-roll-presentation={phase}>
    {phase==="results"&&views.map(view=><article key={view.outcome.playerId} className={styles.panel} data-owner={view.owner}
      style={{"--roll-accent":view.colors.at(-1),"--roll-accent-start":view.colors[0],"--roll-panel-enter":`${160/playbackRate}ms`,"--roll-core-stagger":`${100/playbackRate}ms`} as CSSProperties}
      role="status" aria-label={(view.owner==="player"?"You":"Opponent")+": "+view.name+", "+view.headline}>
      {view.card?<CardToken card={view.card} className={styles.token}/>:null}
      <div className={styles.copy}>
        <div className={styles.identity}>{view.factions.map(f=><GameSymbol key={f} token={"["+f+"]"} className={styles.faction}/>)}<strong>{view.name}</strong></div>
        <strong className={styles.outcome}>{view.headline}</strong>
        {(view.secondary||view.contested||view.secondaryYielded||view.outcome.rerollSource)&&<div className={styles.qualifiers}>
          {view.secondary&&<span>{view.secondary}</span>}
          {view.contested&&<span>Contested Core</span>}
          {view.secondaryYielded&&<span>Second Core contested</span>}
          {view.outcome.rerollSource&&<span>Reroll</span>}
        </div>}
      </div>
      {view.cores.length>0&&<div className={styles.cores}>{view.cores.map((p,i)=><BakuCoreArt key={p.cell} core={p.core} className={styles.core} title={p.core.name} style={{"--core-order":i} as CSSProperties} draggable={false}/>)}</div>}
    </article>)}
    {phase!=="transfer"&&<button type="button" className={styles.skip} onClick={onSkip}>Skip animation</button>}
  </div>;
}
