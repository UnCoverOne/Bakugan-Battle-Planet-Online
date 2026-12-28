"use client";
import {useMemo,useRef,useState} from "react";
import {LucideIcon} from "../design-system/LucideIcon";
import {BAKUCORE_SYMBOLS,SYMBOL_ENTRIES} from "../../lib/reference";
import {GameSymbol,GameEffectText} from "../cards/GameEffectText";
import {ActionButton,Field,StatusChip} from "../design-system/primitives";
import {cardTextDiagnostics,printedTextSegments} from "../../lib/content/card-text-diagnostics";
import type {CardDraft} from "../../lib/content/card-authoring";
import type {AuthoredRules} from "../../lib/content/rule-authoring-schema";
import styles from "../routes/AdministratorCardManagement.module.css";

const symbols=[...SYMBOL_ENTRIES,...Object.values(BAKUCORE_SYMBOLS)];
export function PrintedTextEditor({draft,rules,suggested,reviewedText,onChange,onRegenerate,disabled}:{draft:CardDraft;rules:AuthoredRules;suggested?:AuthoredRules;reviewedText:string;onChange:(patch:Partial<CardDraft>)=>void;onRegenerate:()=>void;disabled:boolean}){
  const input=useRef<HTMLTextAreaElement>(null);
  const [query,setQuery]=useState(""),[mechanic,setMechanic]=useState("");
  const quick=symbols.slice(0,8);
  const symbolButton=(symbol:typeof symbols[number],compact=false)=><button data-bb-control="button" type="button" className={styles.symbolButton} disabled={disabled} key={symbol.token} aria-label={"Insert "+symbol.name+" symbol"} title={symbol.name+" "+symbol.token} onMouseDown={event=>event.preventDefault()} onClick={()=>insert(symbol.token)}><GameSymbol token={symbol.token}/>{!compact&&<span>{symbol.name}</span>}</button>;
  const diagnostics=useMemo(()=>cardTextDiagnostics(draft,rules,suggested),[draft,rules,suggested]);
  const insert=(token:string)=>{
    const field=input.current;
    const start=field?.selectionStart??draft.effect.length,end=field?.selectionEnd??start;
    const next=draft.effect.slice(0,start)+token+draft.effect.slice(end);
    onChange({effect:next});
    requestAnimationFrame(()=>{if(field?.isConnected){field.focus();field.setSelectionRange(start+token.length,start+token.length);}});
  };
  return <section className={styles.editorSection}>
    <div data-editor-field="effect" className={styles.effectEditor}>
      <h3>Printed effect</h3>
      <div className={styles.effectInput}>
        <div className={styles.symbolToolbar} aria-label="Common printed symbols">{quick.map(symbol=>symbolButton(symbol,true))}
          <details className={styles.symbolPicker}><summary><LucideIcon name="plus" size={16}/> Symbols</summary><div className={styles.symbolPickerBody}><Field label="Find symbol"><input data-bb-control="field" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search symbols"/></Field><div className={styles.symbols}>{symbols.filter(symbol=>(symbol.name+" "+symbol.token).toLowerCase().includes(query.toLowerCase())).map(symbol=>symbolButton(symbol))}</div></div></details>
        </div>
        <textarea data-bb-control="field" aria-label="Printed effect" ref={input} rows={7} spellCheck={false} disabled={disabled} value={draft.effect} onChange={event=>onChange({effect:event.target.value})}/>
      </div>
      <div className={styles.textPreview} aria-label="Rendered printed effect"><h4>Rendered text</h4>{printedTextSegments(draft.effect,diagnostics.recognized).map((part,i)=>part.kind==="unknown"?<mark data-unknown="true" key={i}>{part.value}</mark>:part.kind==="mechanic"?<mark key={i}>{part.value}</mark>:<GameEffectText key={i} text={part.value}/>)}{!draft.effect&&<span className={styles.hint}>No printed effect.</span>}</div>
    </div>
    <div className={styles.editorSection} data-editor-field="mechanics">
      <h3>Mechanics</h3>
      <div className={styles.chips}>{draft.mechanics.filter(Boolean).map((name,index)=><span className={styles.mechanicTag} key={name+"-"+index}>{name}<button data-bb-control="button" type="button" disabled={disabled} aria-label={"Remove recorded mechanic "+name} onClick={()=>onChange({mechanics:draft.mechanics.filter((_,i)=>i!==index)})}><LucideIcon name="x" size={14}/></button></span>)}</div>
      <div className={styles.inlineAdd}><Field label="Add mechanic"><input data-bb-control="field" disabled={disabled} value={mechanic} onChange={event=>setMechanic(event.target.value)} list="card-editor-mechanics"/></Field><datalist id="card-editor-mechanics">{diagnostics.recognized.map(name=><option key={name} value={name}/>)}</datalist><ActionButton type="button" tone="secondary" disabled={disabled||!mechanic.trim()} onClick={()=>{onChange({mechanics:[...new Set([...draft.mechanics.filter(Boolean),mechanic.trim()])]});setMechanic("");}}><LucideIcon name="plus" size={16}/> Add</ActionButton></div>
      {diagnostics.missing.length>0&&<div className={styles.chips}>{diagnostics.missing.map(name=><StatusChip tone="warning" key={name}>{name}</StatusChip>)}<ActionButton type="button" tone="secondary" disabled={disabled} onClick={()=>onChange({mechanics:[...new Set([...draft.mechanics.filter(Boolean),...diagnostics.missing])]})}>Add detected mechanics</ActionButton></div>}
      <div className={styles.diagnostics} aria-label="Printed text discrepancies">
        {diagnostics.unknownSymbols.length>0&&<p role="status">Unknown symbols: {diagnostics.unknownSymbols.join(", ")}</p>}
        {diagnostics.missing.length>0&&<p>Not recorded: {diagnostics.missing.join(", ")}</p>}
        {diagnostics.recordedOnly.length>0&&<p>Not automatically recognised: {diagnostics.recordedOnly.join(", ")}</p>}
        {draft.effect!==reviewedText&&<p>Printed text differs from reviewed rules.</p>}
        {diagnostics.different&&<p>Suggested rules differ from authored rules. Review timing, targets and effects.</p>}
        {!diagnostics.unknownSymbols.length&&!diagnostics.missing.length&&!diagnostics.recordedOnly.length&&draft.effect===reviewedText&&!diagnostics.different&&<p><LucideIcon name="check" size={16}/> No automatic discrepancies.</p>}
      </div>
    </div>
    {suggested&&<details className={styles.ruleSection}><summary>Compiler suggestion</summary><p className={styles.hint}>Preview generated abilities before replacing your authored rules.</p>{suggested.abilities.map((ability,index)=><div className={styles.comparison} key={ability.id+"-"+index}><strong>{ability.kind} · {ability.trigger?.event??"no trigger"}</strong>{ability.instructions.map(instruction=><div key={instruction.id}><p>{instruction.sourceText}</p><small>{instruction.effects.map(effect=>effect.kind).join(" · ")}</small></div>)}</div>)}</details>}
    <div className={styles.actions}><ActionButton type="button" tone="secondary" disabled={disabled||!suggested} onClick={onRegenerate}><LucideIcon name="sparkles" size={16}/> Generate Rules</ActionButton></div>
  </section>;
}
