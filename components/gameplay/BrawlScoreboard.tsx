"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import type {MatchState} from "../../lib/game";
import {BAKUCORE_SYMBOLS} from "../../lib/reference";
import {GameEffectText,GameSymbol} from "../cards/GameEffectText";
import {CardToken} from "../cards/CardToken";
import {LucideIcon} from "../design-system/LucideIcon";
import {brawlCombatants,brawlStanding,brawlVictorStat,type BrawlCombatantView,type BrawlContribution,type BrawlSourceRow,type BrawlStanding} from "./brawlState";
import styles from "./BrawlScoreboard.module.css";
import {TweenedStatValue} from "./TweenedStatValue";
import {useReducedMotion} from "../application/useReducedMotion";
import {minimalBrawlAnchor} from "./brawlPreviewLayout";
import {useBoardChoiceHud} from "./boardChoiceHud";

const statTokens={power:"[B]",damage:"[Damage Rating]",frost:"[FrostStrike]",shadow:"[ShadowStrike]",double:"[DoubleStrike]"} as const;
function Symbol({token}:{token:string}){return <GameSymbol token={token} className={styles.symbol}/>;}
function EffectText({text}:{text:string}){return <GameEffectText text={text} symbolClassName={styles.symbol}/>;}
function Contribution({value}:{value:BrawlContribution}){
  if(value.kind==="ability")return <div className={styles.ability} data-scope={value.scope}>{value.scope==="controller"&&<small>Controller ability · </small>}{value.scope==="scheduled"&&<small>Scheduled · </small>}<EffectText text={value.text}/></div>;
  if(value.kind==="note")return <span className={styles.note}><EffectText text={value.text}/></span>;
  const boolean=value.stat==="shadow"||value.stat==="double";
  const number=value.kind==="base"?String(value.amount):value.amount>0?"+"+value.amount:String(value.amount);
  return <span className={styles.contribution} data-prevented={value.kind==="prevented"} data-negative={value.amount<0} title={value.kind==="prevented"?"Prevented by protection":value.kind==="base"?"Base value":undefined}>
    {!boolean&&<span>{number}</span>}<Symbol token={statTokens[value.stat]}/>{value.kind==="prevented"&&<LucideIcon name="shield" size={14}/>}
  </span>;
}
function SourceRow({row}:{row:BrawlSourceRow}){
  const {source,contributions}=row;
  return <li data-brawl-source className={styles.sourceRow}>
    {source.kind==="core"?<button className={styles.coreSource} type="button" data-core-cell={source.cell} data-brawl-core="true" aria-label={source.core.type+" BakuCore"} title={source.core.name}><Symbol token={BAKUCORE_SYMBOLS[source.core.type].token}/></button>:source.kind==="card"?<button className={styles.sourceName} type="button" data-zone-kind="brawl-source" data-card-id={source.card.id} title={source.card.displayName||source.card.name}>{source.card.displayName||source.card.name}</button>:<span className={styles.systemSource}>{source.label}</span>}
    <div className={styles.contributions}>{contributions.map(c=><Contribution key={c.kind+":"+c.id} value={c}/>)}</div>
  </li>;
}
function RollIndicator({view}:{view:BrawlCombatantView}){
  const roll=view.roll;
  return <span className={styles.roll} data-status={roll.status}>
    {roll.status==="closed"?<LucideIcon name="x" size={14}/>:roll.status==="pending"?<LucideIcon name="clock" size={14}/>:roll.coreCount===0?<LucideIcon name="check" size={14}/>:roll.coreTypes.length?roll.coreTypes.map((type,index)=><Symbol key={index} token={BAKUCORE_SYMBOLS[type].token}/>):roll.coreCount===2?<Symbol token="[DoubleCore]"/>:<LucideIcon name="hexagon" size={14}/>}
    <span>{roll.label}</span>{roll.reroll&&<Symbol token="[Reroll]"/>}
  </span>;
}
function Combatant({view,owner,compact,selected,onSelect,deciding,standing,version,reduced,disabled=false}:{version:number;reduced:boolean;view:BrawlCombatantView;owner:"player"|"opponent";compact:boolean;selected:boolean;onSelect:()=>void;disabled?:boolean;deciding:"power"|"damage";standing:BrawlStanding}){
  const leading=standing.playerId===view.playerId;
  return <article className={styles.combatant} data-owner={owner} data-target-player-id={view.playerId} data-participating={view.participating} data-leading={leading} data-victor={leading&&standing.kind==="victor"}>
    <button className={styles.identity} type="button" aria-expanded={selected} aria-controls={selected?"brawl-breakdown":undefined} disabled={disabled} aria-label={`${owner}: ${view.bakuganName}, ${view.roll.label}. Show effects`} onClick={onSelect}>
      {!compact&&<CardToken card={view.card} className={styles.portrait}/>}
      <span className={styles.identityCopy}>
        {!compact&&<span className={styles.name}>{view.factions.map(f=><Symbol key={f} token={"["+f+"]"}/>)}<strong>{view.bakuganName}</strong></span>}
        <RollIndicator view={view}/>
      </span>
      {leading&&standing.kind==="victor"?<Symbol token="[Victor]"/>:<LucideIcon name={selected?"chevron-right":"chevron-left"} size={16}/>}
    </button>
    <div className={styles.stats}>
      {(["power","damage"] as const).map(stat=><div key={stat} className={styles.stat} data-test-stat={view.statsAvailable?stat:undefined} data-deciding={deciding===stat} role="group" aria-label={(stat==="power"?"B-Power":"Damage Rating")+": "+(view.statsAvailable?view[stat]:"Not participating")}>
        <Symbol token={statTokens[stat]}/><TweenedStatValue stat={stat} value={view.statsAvailable?view[stat]:null} version={version} reduced={reduced}/>
      </div>)}
    </div>
    {view.keywords.length>0&&<div className={styles.keywords}>{view.keywords.map(k=><span key={k.name}><Symbol token={"["+k.name+"]"}/>{k.amount??null}</span>)}</div>}
  </article>;
}
function StandingIndicator({standing,local,opponent,label,announce=true}:{standing:BrawlStanding;local:BrawlCombatantView;opponent:BrawlCombatantView;label:string;announce?:boolean}){
  return <span className={styles.standing} data-owner={standing.playerId===local.playerId?"player":standing.playerId===opponent.playerId?"opponent":"neutral"} role={announce?"status":undefined} aria-label={label}>
        {standing.kind==="victor"?<Symbol token="[Victor]"/>:standing.kind==="unknown"?<span>—</span>:standing.kind==="tie"?<span>=</span>:<LucideIcon name={standing.playerId===local.playerId?"chevron-down":"chevron-up"} size={announce?20:14}/>}
        {standing.kind==="ahead"&&<strong>{standing.difference?.toLocaleString()}</strong>}
        {standing.kind==="automatic"&&<LucideIcon name="check" size={announce?16:12}/>}
      </span>;
}
function MinimalCombatant({view,owner,standing,deciding,version,reduced}:{version:number;reduced:boolean;view:BrawlCombatantView;owner:"player"|"opponent";standing:BrawlStanding;deciding:"power"|"damage"}){
  return <span className={styles.minimalCombatant} data-owner={owner} data-target-player-id={view.playerId} data-leading={standing.playerId===view.playerId}>
    {(["power","damage"] as const).map(stat=><span key={stat} className={styles.minimalStat} data-test-stat={view.statsAvailable?stat:undefined} data-deciding={deciding===stat}>
      <Symbol token={statTokens[stat]}/><TweenedStatValue stat={stat} value={view.statsAvailable?view[stat]:null} version={version} reduced={reduced}/>
    </span>)}
  </span>;
}
export function BrawlScoreboard({match,playerId,rollPresentationPending,presentationMode="live",authoredCheckpoint=false,portalRoot}:{match:MatchState;playerId?:string;rollPresentationPending:boolean;presentationMode?:"live"|"replay";authoredCheckpoint?:boolean;portalRoot?:HTMLElement|null}){
  const reduced=useReducedMotion();
  const views=useMemo(()=>brawlCombatants(match,playerId,authoredCheckpoint),[match,playerId,authoredCheckpoint]);
  const [narrow,setNarrow]=useState(false),[collapsedPreference,setCollapsedPreference]=useState<boolean|null>(null),[selected,setSelected]=useState<string|null>(null);
  const root=useRef<HTMLDivElement>(null),detailClose=useRef<HTMLButtonElement>(null),toggleRef=useRef<HTMLButtonElement>(null),restoreToggleFocus=useRef(false);
  const returnFocus=useRef<HTMLElement|null>(null);
  const active=!rollPresentationPending&&views.length===2;
  const scope=match.id+":"+match.gameNumber+":"+match.turn+":"+views.map(v=>v.bakuganId).join("|");
  const statScope=JSON.stringify([scope,presentationMode,playerId??match.players[0]?.id]);
  const targetSession=useBoardChoiceHud();
  const targeting=presentationMode==="live"&&Boolean(match.pendingReroll||targetSession?.matchId===match.id||match.pendingChoice?.schema.fields.some(f=>f.chooserId===(playerId??match.players[0]?.id)&&f.kind==="core"));
  const minimized=targeting||(collapsedPreference??narrow);
  const minimal=minimized&&narrow;
  useLayoutEffect(()=>{
    const scopeRoot=portalRoot??root.current?.closest("[data-testing-workspace]")??document;
    const viewport=scopeRoot.querySelector<HTMLElement>("[data-persistent-gameplay-hud]")??portalRoot;
    const update=()=>setNarrow((viewport?.clientWidth||innerWidth)<=760||(viewport?.clientHeight||innerHeight)<=500);
    const observer=new ResizeObserver(update);
    if(viewport)observer.observe(viewport);
    update();window.addEventListener("resize",update);
    window.addEventListener("gameplay-viewport-moved",update);
    return()=>{observer.disconnect();window.removeEventListener("resize",update);window.removeEventListener("gameplay-viewport-moved",update);};
  },[active,portalRoot]);
  // Minimal owns a stable, non-animated coordinate surface. Position the
  // frame directly at the visible card-zone midpoint, not relative to a
  // flex-centred or translated dock. Follow position-only changes as well
  // as resizes (e.g. embedded workspace movement or viewport transitions).
  useLayoutEffect(()=>{
    const dock=root.current;
    if(!active||!minimal||!dock)return;
    const scopeRoot=portalRoot??dock.closest("[data-testing-workspace]")??document;
    const boardSelector='[data-presentation-mode="'+presentationMode+'"] [data-gameplay-surface="true"]';
    let board:HTMLElement|null=null,characters:HTMLElement[]=[],hero:HTMLElement|null=null;
    let previousX=NaN,previousY=NaN,frame=0;
    const update=()=>{
      if(!board?.isConnected||!hero?.isConnected||!characters.length||characters.some(c=>!c.isConnected)){
        board=scopeRoot.querySelector<HTMLElement>(boardSelector);
        characters=Array.from(board?.querySelectorAll<HTMLElement>('[data-zone-owner="opponent"][data-zone-kind="character-card"]')??[]);
        hero=board?.querySelector<HTMLElement>('[data-zone-owner="player"][data-zone-kind="hero"]')??null;
      }
      if(!board||!hero||!characters.length)return;
      const surface=dock.getBoundingClientRect(),h=hero.getBoundingClientRect();
      const cards=characters.map(c=>c.getBoundingClientRect()).filter(c=>c.width>0&&c.height>0);
      if(!surface.width||!surface.height||!dock.clientWidth||!dock.clientHeight||!h.width||!h.height||!cards.length)return;
      const anchor=minimalBrawlAnchor(cards,h);
      const x=(anchor.right-surface.left)*dock.clientWidth/surface.width;
      const y=(anchor.centerY-surface.top)*dock.clientHeight/surface.height;
      if(x!==previousX||y!==previousY){
        previousX=x;previousY=y;
        dock.style.setProperty("--minimal-brawl-anchor-x",x+"px");
        dock.style.setProperty("--minimal-brawl-anchor-y",y+"px");
      }
      dock.dataset.minimalPositioned="true";
    };
    const tick=()=>{update();frame=requestAnimationFrame(tick);};
    update();frame=requestAnimationFrame(tick);
    return()=>{
      cancelAnimationFrame(frame);
      dock.style.removeProperty("--minimal-brawl-anchor-x");
      dock.style.removeProperty("--minimal-brawl-anchor-y");
      delete dock.dataset.minimalPositioned;
    };
  },[active,minimal,presentationMode,portalRoot,match.id]);
  useEffect(()=>{setSelected(null);},[scope,active,targeting,minimized]);
  useLayoutEffect(()=>{if(restoreToggleFocus.current){restoreToggleFocus.current=false;toggleRef.current?.focus();}},[minimized,minimal]);
  const selectedView=active&&!targeting?views.find(v=>v.bakuganId===selected):undefined;
  const closeDetails=()=>{setSelected(null);requestAnimationFrame(()=>{if(returnFocus.current?.isConnected)returnFocus.current.focus();});};
  useEffect(()=>{
    if(!selectedView)return;
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape"||e.defaultPrevented||document.querySelector("dialog[open]:modal,[role=dialog][aria-modal=true]")||!root.current?.contains(document.activeElement))return;
      e.preventDefault();e.stopPropagation();closeDetails();
    };
    document.addEventListener("keydown",escape);
    return()=>document.removeEventListener("keydown",escape);
  },[selectedView]);
  if(!active)return null;
  const [local,opponent]=views,standing=brawlStanding(match,views),deciding=brawlVictorStat(match);
  const standingLabel=standing.kind==="unknown"?"Statistics unavailable":standing.kind==="tie"?"Tied":standing.kind==="victor"?"Victor: "+views.find(v=>v.playerId===standing.playerId)?.bakuganName:standing.kind==="automatic"?"Only one Bakugan opened":`Lead: ${standing.difference} ${deciding==="power"?"B-Power":"Damage Rating"}`;
  const describe=(view:BrawlCombatantView,owner:string)=>owner+", "+view.bakuganName+": "+(view.statsAvailable?view.power.toLocaleString()+" B-Power, "+view.damage.toLocaleString()+" Damage Rating":"Not participating");

  const select=(view:BrawlCombatantView)=>{
    if(targeting)return;
    if(selected===view.bakuganId){closeDetails();return;}
    returnFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setSelected(view.bakuganId);
    requestAnimationFrame(()=>detailClose.current?.focus());
  };
  return <div ref={root} className={styles.dock} data-brawl-scoreboard="true" data-compact={minimized} data-minimal={minimal} data-narrow={narrow} data-targeting={targeting}>
    {selectedView&&<aside id="brawl-breakdown" className={styles.breakdown} aria-label={selectedView.bakuganName+" effects and modifiers"}>
      <header className={styles.header}><CardToken card={selectedView.card} className={styles.detailPortrait}/><strong>{selectedView.bakuganName}</strong><button ref={detailClose} type="button" className={styles.iconButton} aria-label="Close Brawl breakdown" onClick={closeDetails}><LucideIcon name="x"/></button></header>
      <div className={styles.ledger}><div className={styles.rollDetail}><RollIndicator view={selectedView}/></div><ul>{selectedView.sources.map(row=><SourceRow key={row.source.kind+":"+row.source.id} row={row}/>)}</ul></div>
    </aside>}
    {minimal?<aside className={styles.minimalFrame} aria-label="Brawl Preview"><button ref={toggleRef} type="button" className={styles.minimalScoreboard} aria-expanded={false} aria-label={"Expand Brawl Preview. "+describe(opponent,"Opponent")+". "+standingLabel+". "+describe(local,"You")} disabled={targeting} onClick={()=>{restoreToggleFocus.current=document.activeElement===toggleRef.current;setCollapsedPreference(false);setSelected(null);}}>
      <MinimalCombatant key={statScope+":opponent"} version={match.version} reduced={reduced} view={opponent} owner="opponent" standing={standing} deciding={deciding}/>
      <span className={styles.minimalMiddle}><StandingIndicator standing={standing} local={local} opponent={opponent} label={standingLabel} announce={false}/><LucideIcon name="chevron-left" size={14}/></span>
      <MinimalCombatant key={statScope+":local"} version={match.version} reduced={reduced} view={local} owner="player" standing={standing} deciding={deciding}/>
    </button></aside>:<aside className={styles.scoreboard} aria-label="Brawl Preview">
      <header className={styles.header}><LucideIcon name="swords" size={18}/>{!minimized&&<strong>Brawl</strong>}<button ref={toggleRef} type="button" className={styles.iconButton} aria-label={minimized?"Expand Brawl Preview":"Collapse Brawl Preview"} aria-expanded={!minimized} disabled={targeting} onClick={()=>{restoreToggleFocus.current=document.activeElement===toggleRef.current;setCollapsedPreference(!minimized);setSelected(null);}}><LucideIcon name={minimized?"chevron-left":"chevron-right"}/></button></header>
      <Combatant key={statScope+":opponent"} version={match.version} reduced={reduced} view={opponent} owner="opponent" compact={minimized} selected={selected===opponent.bakuganId} onSelect={()=>select(opponent)} deciding={deciding} standing={standing} disabled={targeting}/>
      <StandingIndicator standing={standing} local={local} opponent={opponent} label={standingLabel}/>
      <Combatant key={statScope+":local"} version={match.version} reduced={reduced} view={local} owner="player" compact={minimized} selected={selected===local.bakuganId} onSelect={()=>select(local)} deciding={deciding} standing={standing} disabled={targeting}/>
    </aside>}
  </div>;
}
