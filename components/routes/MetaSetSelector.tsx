"use client";
import {useEffect,useRef} from "react";
import {META_SEASONS,META_SET_CODES,orderedMetaSets,type MetaSetCode} from "../../lib/meta-formats";
import {CARD_SET_INFO} from "../../lib/content/card-sets.generated";
import styles from "./MetaSetSelector.module.css";

export function metaSetLabel(code:MetaSetCode){return code in CARD_SET_INFO?CARD_SET_INFO[code as keyof typeof CARD_SET_INFO].name:code;}
function SeasonCheckbox({checked,partial,onChange,disabled,label}:{checked:boolean;partial:boolean;onChange:()=>void;disabled:boolean;label:string}){
  const ref=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(ref.current)ref.current.indeterminate=partial;},[partial]);
  return <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label}/>;
}
export function MetaSetSelector({value,onChange,disabled=false}:{value:readonly MetaSetCode[];onChange:(sets:MetaSetCode[])=>void;disabled?:boolean}){
  const toggle=(sets:readonly MetaSetCode[])=>onChange(orderedMetaSets(sets.every(code=>value.includes(code))?value.filter(code=>!sets.includes(code)):[...value,...sets]));
  return <div className={styles.selector}>
    <div className={styles.toolbar}><span>{value.length} of {META_SET_CODES.length} sets enabled</span><button type="button" className="bb-button bb-button--quiet" disabled={disabled} onClick={()=>onChange([...META_SET_CODES])}>Select all</button><button type="button" className="bb-button bb-button--quiet" disabled={disabled} onClick={()=>onChange([])}>Clear</button></div>
    {[...META_SEASONS].reverse().map(season=>{const count=season.sets.filter(code=>value.includes(code)).length;return <fieldset key={season.name} className={styles.season} disabled={disabled}>
      <legend><label><SeasonCheckbox label={season.name} checked={count===season.sets.length} partial={count>0&&count<season.sets.length} disabled={disabled} onChange={()=>toggle(season.sets)}/>{season.name} <small>{count}/{season.sets.length}</small></label></legend>
      <div className={styles.sets}>{season.sets.map(code=><label key={code}><input type="checkbox" checked={value.includes(code)} onChange={()=>toggle([code])}/><span>{metaSetLabel(code)} <small>({code})</small></span></label>)}</div>
    </fieldset>;})}
    {!value.length&&<p role="status">Select at least one set.</p>}
  </div>;
}
