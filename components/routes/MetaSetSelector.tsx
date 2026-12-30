"use client";

import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {META_SEASONS,META_SET_CODES,orderedMetaSets,type MetaSetCode} from "../../lib/meta-formats";
import {CARD_SET_INFO} from "../../lib/content/card-sets.generated";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./MetaSetSelector.module.css";

export function metaSetLabel(code:MetaSetCode){
  return code in CARD_SET_INFO?CARD_SET_INFO[code as keyof typeof CARD_SET_INFO].name:code;
}

function SeasonCheckbox({checked,partial,onChange,disabled,label}:{checked:boolean;partial:boolean;onChange:()=>void;disabled:boolean;label:string}){
  const ref=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(ref.current)ref.current.indeterminate=partial;},[partial]);
  return <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label}/>;
}

type SelectorProps={
  value:readonly MetaSetCode[];
  onChange?:(sets:MetaSetCode[])=>void;
  disabled?:boolean;
  readOnly?:boolean;
  availableSets?:readonly MetaSetCode[];
  dialog?:boolean;
  footer?:ReactNode;
  error?:string;
};

/** One season/set hierarchy for the Ranked Control Center and both lobby
 * dialogs. The checkbox changes selection; only the disclosure expands it. */
export function MetaSetSelector({value,onChange,disabled=false,readOnly=false,availableSets=META_SET_CODES,dialog=false,footer,error}:SelectorProps){
  const id=useId();
  const available=orderedMetaSets(availableSets);
  const selected=available.filter(code=>value.includes(code));
  const seasons=[...META_SEASONS].reverse().map(season=>({...season,sets:season.sets.filter(code=>available.includes(code))})).filter(season=>season.sets.length);
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set(seasons.filter(season=>{
    const count=season.sets.filter(code=>selected.includes(code)).length;
    return readOnly?count>0:count>0&&count<season.sets.length;
  }).map(season=>season.name)));
  const locked=disabled||readOnly;
  const toggle=(sets:readonly MetaSetCode[])=>{
    if(locked)return;
    const next=sets.every(code=>selected.includes(code))?selected.filter(code=>!sets.includes(code)):[...selected,...sets];
    onChange?.(orderedMetaSets(next));
  };
  function disclose(name:string){
    setExpanded(previous=>{const next=new Set(previous);if(next.has(name))next.delete(name);else next.add(name);return next;});
  }
  return <div className={`${styles.selector} ${dialog?styles.inDialog:""}`} data-meta-set-selector="" data-readonly={readOnly}>
    <div className={styles.toolbar}>
      <span className={styles.summary} role="status">{selected.length} of {available.length} sets {readOnly?"enabled":"selected"}</span>
      {!readOnly&&<div className={styles.bulk}>
        <button type="button" className="bb-button bb-button--quiet" disabled={locked||selected.length===available.length} onClick={()=>onChange?.(available)}>Select all</button>
        <button type="button" className="bb-button bb-button--quiet" disabled={locked||!selected.length} onClick={()=>onChange?.([])}>Clear</button>
      </div>}
    </div>
    <div className={styles.scroll}>
      <div className={styles.seasons}>
        {seasons.map((season,index)=>{
          const count=season.sets.filter(code=>selected.includes(code)).length;
          const open=expanded.has(season.name);
          const panelId=`${id}-season-${index}`;
          return <section key={season.name} className={styles.season} aria-labelledby={`${panelId}-label`}>
            <div className={styles.seasonHeader}>
              <label className={styles.seasonCheck}>
                <SeasonCheckbox label={season.name} checked={count===season.sets.length} partial={count>0&&count<season.sets.length} disabled={locked} onChange={()=>toggle(season.sets)}/>
              </label>
              <button type="button" className={styles.disclosure} aria-expanded={open} aria-controls={panelId} onClick={()=>disclose(season.name)}>
                <span className={styles.seasonText}><span id={`${panelId}-label`}>{season.name}</span><small>{count} of {season.sets.length} sets</small></span>
                <LucideIcon name={open?"chevron-up":"chevron-down"} size={18}/>
              </button>
            </div>
            <div id={panelId} className={styles.sets} hidden={!open}>
              {season.sets.map(code=><label key={code} className={styles.setRow} data-selected={selected.includes(code)}>
                <input type="checkbox" checked={selected.includes(code)} disabled={locked} onChange={()=>toggle([code])}/>
                <span className={styles.setName}>{metaSetLabel(code)}{!(code in CARD_SET_INFO)&&<small>Not yet available</small>}</span>
                <span className={styles.code}>{code}</span>
              </label>)}
            </div>
          </section>;
        })}
      </div>
      {!available.length&&<p className={styles.notice}>No card sets are available.</p>}
    </div>
    <div className={styles.footerArea}>
      {!readOnly&&!selected.length&&<p className={styles.notice}>Select at least one set.</p>}
      {error&&<p className={styles.error} role="alert">{error}</p>}
      {footer&&<div className={styles.actions}>{footer}</div>}
    </div>
  </div>;
}
