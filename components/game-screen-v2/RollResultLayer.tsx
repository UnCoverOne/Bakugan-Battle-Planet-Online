"use client";
import type {CSSProperties} from "react";
import type {MatchState} from "../../lib/game";
import {CardToken} from "../cards/CardToken";
import {GameSymbol} from "../cards/GameEffectText";
import {BakuCoreArt} from "../bakucore/BakuCoreArt";
import {rollPresentationViews} from "./rollPresentationView";
import type {RollPresentationPhase} from "./bakuCorePresentationState";
import {useRollVisualElapsed} from "./BakuCorePresentation";
import {unitProgress} from "./animation/primitives/elementMotion";
import styles from "./RollResultLayer.module.css";

/** Non-modal territory annotations following the shared presentation timeline. */
export function RollResultLayer({match,playerId,phase,onSkip,reducedMotion=false}:{match:MatchState;playerId?:string;phase:RollPresentationPhase;onSkip:()=>void;reducedMotion?:boolean}){
  const elapsed=useRollVisualElapsed();
  if(phase==="settled")return null;
  const views=rollPresentationViews(match,playerId);
  return <div className={styles.overlay} data-roll-presentation={phase} data-reduced-motion={reducedMotion}>
    {phase==="results"&&views.map(view=><article key={view.outcome.playerId} className={styles.panel} data-owner={view.owner}
      style={{"--roll-accent":view.colors.at(-1),"--roll-accent-start":view.colors[0],"--roll-panel-progress":reducedMotion?1:unitProgress(elapsed,160)} as CSSProperties}
      role="status" aria-label={[view.owner==="player"?"You":"Opponent",view.name,view.headline,view.secondary,view.contested?"Contested Core lost":null,view.secondaryYielded?"Second Core lost":null,...view.cores.map(p=>p.core.name)].filter(Boolean).join(", ")}>
      {view.card?<CardToken card={view.card} className={styles.token}/>:null}
      <div className={styles.copy}>
        <div className={styles.identity}>{view.factions.map(f=><GameSymbol key={f} token={"["+f+"]"} className={styles.faction}/>)}<strong>{view.name}</strong></div>
        <strong className={styles.outcome}>{view.headline}</strong>
        {(view.secondary||view.contested||view.secondaryYielded||view.outcome.rerollSource)&&<div className={styles.qualifiers}>
          {view.secondary&&<span>{view.secondary}</span>}
          {view.contested&&<span>Contested Core Lost</span>}
          {view.secondaryYielded&&<span>Second Core Lost</span>}
          {view.outcome.rerollSource&&<span>Reroll</span>}
        </div>}
      </div>
      {view.cores.length>0&&<div className={styles.cores}>{view.cores.map((p,i)=><BakuCoreArt key={p.cell} core={p.core} className={styles.core} title={p.core.name} style={{"--roll-core-progress":reducedMotion?1:unitProgress(elapsed-i*100,160)} as CSSProperties} draggable={false}/>)}</div>}
    </article>)}
    <button type="button" className={styles.skip} onClick={onSkip}>Skip animation</button>
  </div>;
}
