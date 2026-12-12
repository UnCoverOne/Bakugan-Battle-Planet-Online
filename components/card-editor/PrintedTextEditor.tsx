"use client";
import {useMemo,useRef} from "react";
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
  const diagnostics=useMemo(()=>cardTextDiagnostics(draft,rules,suggested),[draft,rules,suggested]);
  const insert=(token:string)=>{
    const field=input.current;
    const start=field?.selectionStart??draft.effect.length,end=field?.selectionEnd??start;
    const next=draft.effect.slice(0,start)+token+draft.effect.slice(end);
    onChange({effect:next});
    requestAnimationFrame(()=>{if(field?.isConnected){field.focus();field.setSelectionRange(start+token.length,start+token.length);}});
  };
  return <section className={styles.editorSection}>
    <h3>Printed effect text</h3>
    <p className={styles.hint}>Transcribe the printed wording. Symbol tokens use the same assets and syntax as the Compendium.</p>
    <div className={styles.symbols} aria-label="Insert printed symbol">
      {symbols.map(symbol=><button type="button" className={styles.symbolButton} disabled={disabled} key={symbol.token} aria-label={"Insert "+symbol.name+" symbol"} title={symbol.name+" "+symbol.token} onMouseDown={event=>event.preventDefault()} onClick={()=>insert(symbol.token)}><GameSymbol token={symbol.token}/><span>{symbol.name}</span></button>)}
    </div>
    <Field label="Printed effect"><textarea aria-label="Printed effect" ref={input} rows={7} spellCheck={false} disabled={disabled} value={draft.effect} onChange={event=>onChange({effect:event.target.value})}/></Field>
    <div className={styles.textPreview} aria-label="Rendered printed effect"><h4>Rendered text</h4>{draft.effect?<GameEffectText text={draft.effect}/>:<span className={styles.hint}>No printed effect.</span>}</div>
    <div className={styles.textPreview} aria-label="Printed syntax review"><h4>Printed syntax</h4>{printedTextSegments(draft.effect,diagnostics.recognized).map((part,i)=>part.kind==="text"?<span key={i}>{part.value}</span>:<mark key={i} data-unknown={part.kind==="unknown"}>{part.value}</mark>)}</div>
    <h4>Recognised mechanics</h4><div className={styles.chips}>{diagnostics.recognized.length?diagnostics.recognized.map(mechanic=><StatusChip key={mechanic} tone={diagnostics.missing.includes(mechanic)?"warning":"neutral"}>{mechanic}</StatusChip>):<span className={styles.hint}>No mechanics recognised.</span>}</div>
    <Field label="Recorded mechanics" hint="Add or remove comma-separated mechanics; recognition is advisory."><input disabled={disabled} value={draft.mechanics.join(", ")} onChange={event=>onChange({mechanics:event.target.value.split(",").map(value=>value.trimStart())})}/></Field>
    <ActionButton type="button" tone="secondary" disabled={disabled||!diagnostics.missing.length} onClick={()=>onChange({mechanics:[...new Set([...draft.mechanics.filter(Boolean),...diagnostics.missing])]})}>Add recognised mechanics</ActionButton>
    <div className={styles.diagnostics} aria-label="Printed text discrepancies">
      {diagnostics.unknownSymbols.length>0&&<p role="status">Unrecognised symbols: {diagnostics.unknownSymbols.join(", ")}</p>}
      {diagnostics.missing.length>0&&<p>Recognised but not recorded: {diagnostics.missing.join(", ")}</p>}
      {diagnostics.recordedOnly.length>0&&<p>Recorded but not recognised automatically: {diagnostics.recordedOnly.join(", ")}. Verify against the scan.</p>}
      {draft.effect!==reviewedText&&<p>Printed text differs from the reviewed definition. The existing instructions have not been overwritten.</p>}
      {diagnostics.different&&<p>The compiler suggestion differs from the current authored rules. Compare and review the timing, targets and effects; a difference is not proof of an error.</p>}
      {!diagnostics.unknownSymbols.length&&!diagnostics.missing.length&&!diagnostics.recordedOnly.length&&draft.effect===reviewedText&&!diagnostics.different&&<p>No automatic discrepancies detected. Human rules review is still required.</p>}
    </div>
    <ActionButton type="button" tone="secondary" disabled={disabled||!suggested} onClick={onRegenerate}>Regenerate suggested rules</ActionButton>
  </section>;
}
