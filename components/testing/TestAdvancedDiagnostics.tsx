"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TestAiInspection, TestSeat } from "../../lib/testing/ai";
import { assertionOperators, TEST_ASSERTION_LIMIT, testAssertionFields, type TestAssertion, type TestAssertionField, type TestAssertionResult } from "../../lib/testing/assertions";
import type { TestAnalysis, TestQuery } from "../../lib/testing/protocol";
import { SIMULATION_COMMAND_LIMIT, SIMULATION_RUN_LIMIT, type SimulationOptions, type SimulationRun } from "../../lib/testing/simulation-model";
import type { SimulationProgress } from "../../lib/testing/transport";
import type { TestRuntimeView } from "../../lib/testing/timeline";
import type { PresentationRecording } from "./PresentationRecording";
import styles from "./TestDiagnosticsPanel.module.css";

export type AnalyzeTest = (query: TestQuery) => Promise<TestAnalysis>;
export type SimulateTest = (options: SimulationOptions, signal: AbortSignal, report: (progress: SimulationProgress) => void) => Promise<void>;
export type PresentationOptions = { width: number; reduced: boolean; paused:boolean };

function readable(value: string) { return value.toLowerCase().replaceAll("_", " ").replaceAll("-", " "); }
function errorMessage(cause: unknown) { return cause instanceof Error ? cause.message : "The diagnostic could not be completed."; }

export function AiDiagnostics({ view, seed, busy, analyze, simulate }: {
  view: TestRuntimeView; seed: string; busy: boolean; analyze: AnalyzeTest; simulate: SimulateTest;
}) {
  const [actor, setActor] = useState<TestSeat>("test-a");
  const [inspection, setInspection] = useState<TestAiInspection>();
  const [error,setError] = useState("");
  const inspect = async () => {
    setError("");
    setInspection(undefined);
    try {
      const result = await analyze({ kind: "ai", actor });
      if (result.kind === "ai") setInspection(result.inspection);
    } catch (cause) { setError(errorMessage(cause)); }
  };
  const result = inspection?.node === view.history.cursor && inspection.actor === actor ? inspection : undefined;
  const rows = result?.diagnostics?.beforeFilter ?? [];
  const targets = result?.diagnostics?.rollTargets ?? [];
  const suppressed = new Set(result?.diagnostics?.suppressedCardIds ?? []);
  const selected = result?.command && "cardId" in result.command ? result.command.cardId : undefined;
  return <>
    <div className={styles.form}>
      <label>AI player<select data-bb-control="field" value={actor} onChange={event => {
        setActor(event.target.value as TestSeat);setInspection(undefined);setError("");
      }}>
        <option value="test-a">{view.frame.match.players[0].name} · A</option>
        <option value="test-b">{view.frame.match.players[1].name} · B</option>
      </select></label>
      <button type="button" className="bb-button" onClick={() => void inspect()} disabled={busy}>Inspect decision</button>
    </div>
    {error && <p className={styles.failure} role="alert">{error}</p>}
    {result && <>
      <p className={styles.context}>{result.ready ? `Selected · ${result.command ? readable(result.command.type) : "No command"}` : "This player has no action at the selected step."}</p>
      {result.command && <details className={styles.row}><summary>Command details</summary><pre>{JSON.stringify(result.command,null,2)}</pre></details>}
      {result.metrics && <details className={styles.row}><summary>Planner metrics · {Math.round(result.durationMs ?? 0)} ms</summary><pre>{JSON.stringify({
        path: result.diagnostics?.path, ...result.metrics, elapsedMs: undefined,
      },null,2)}</pre></details>}
      {targets.length>0&&<details className={styles.row} open>
        <summary>Roll targets · {targets.length}</summary>
        <ul className={styles.detailList}>{targets.map((target,index)=><li key={target.cell}>
          <strong>{target.cell} · {index===0?"Selected":"Alternative"}</strong>
          <small>Score {target.value.toFixed(2)} · Open {Math.round(target.openProbability*100)}% · Core {Math.round(target.coreProbability*100)}%</small>
        </li>)}</ul>
      </details>}
      {rows.length > 0 && <details className={styles.row} open>
        <summary>Card candidates · {rows.length}</summary>
        <ul className={styles.detailList}>{rows.map(card => <li key={card.cardId}>
          <strong>{result.cards?.[card.cardId] ?? card.cardId}</strong>
          <small>{card.cardId === selected ? "Selected" : suppressed.has(card.cardId) ? "Reserved by policy" : card.score === null ? "Unavailable to the scorer" : "Alternative"}
            {card.score !== null && ` · Score ${card.score.toFixed(2)}`}{card.paymentCost !== null && ` · ${card.paymentCost} Energy`}{card.error && ` · ${card.error}`}</small>
        </li>)}</ul>
      </details>}
    </>}
    <SimulationControls seed={seed} simulate={simulate}/>
  </>;
}

const outcomeNames: Record<SimulationRun["outcome"],string> = {
  A: "Player A wins", B: "Player B wins", "other-result": "Other result",
  "stalled": "Stalls", "decision-failed": "Decision failures", "illegal-command": "Illegal attempts",
  "engine-fault": "Engine faults", "command-limit": "Command limit",
};

function SimulationControls({ seed, simulate }: { seed: string; simulate: SimulateTest }) {
  const [options,setOptions]=useState<SimulationOptions>({seed:seed.slice(0,100),runs:3,maxCommands:250});
  const [progress,setProgress]=useState<SimulationProgress>();
  const [runs,setRuns]=useState<SimulationRun[]>([]);
  const [status,setStatus]=useState("");
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[]);
  const start = async () => {
    if(controller.current)return;
    const run=new AbortController();
    controller.current=run;setProgress({run:0,commands:0});setRuns([]);setStatus("");
    try {
      await simulate(options,run.signal,next=>{
        if(controller.current!==run)return;
        setProgress(next);
        if(next.result){const result=next.result;setRuns(current=>[...current,result]);}
      });
      if(controller.current===run)setStatus("Simulation complete");
    } catch (cause) {
      if(controller.current===run)setStatus(errorMessage(cause));
    } finally {
      if(controller.current===run){controller.current=null;setProgress(undefined);}
    }
  };
  const completed=runs.filter(run=>run.outcome==="A"||run.outcome==="B"||run.outcome==="other-result").length;
  return <details className={styles.row}>
    <summary>AI vs AI simulation</summary>
    <p className={styles.context}>Each run starts from the test opening with its own seed.</p>
    <fieldset className={styles.form} disabled={Boolean(progress)}>
      <label>Simulation seed<input data-bb-control="field" maxLength={100} value={options.seed} onChange={event=>setOptions({...options,seed:event.target.value})}/></label>
      <label>Runs<input data-bb-control="field" type="number" min={1} max={SIMULATION_RUN_LIMIT} value={options.runs||""} onChange={event=>setOptions({...options,runs:Number(event.target.value)})}/></label>
      <label>Commands per run<input data-bb-control="field" type="number" min={1} max={SIMULATION_COMMAND_LIMIT} value={options.maxCommands||""} onChange={event=>setOptions({...options,maxCommands:Number(event.target.value)})}/></label>
      <button type="button" className="bb-button" onClick={()=>void start()}>Run simulation</button>
    </fieldset>
    {progress && <div className={styles.form}>
      <p role="status" className={styles.context}>{progress.run ? `Run ${progress.run} / ${options.runs} · ${progress.commands} commands` : "Starting simulation…"}</p>
      <button type="button" className="bb-button" onClick={()=>controller.current?.abort()}>Stop simulation</button>
    </div>}
    {status&&<p role="status" className={styles.context}>{status}</p>}
    {runs.length>0&&<>
      <dl className={styles.results}>
        {(Object.keys(outcomeNames) as SimulationRun["outcome"][]).map(outcome=>{
          const count=runs.filter(run=>run.outcome===outcome).length;
          return <div key={outcome}><dt>{outcomeNames[outcome]}</dt><dd>{count}{(outcome==="A"||outcome==="B")&&completed>0&&` · ${Math.round(count/completed*100)}% of results`}</dd></div>;
        })}
      </dl>
      {runs.map(run=><details key={run.seed} className={styles.row}>
        <summary>{run.seed} · {outcomeNames[run.outcome]}</summary>
        <p className={styles.context}>{run.commands} commands · Turn {run.turns} · {run.phase} · {run.durationMs} ms runtime · {run.logicalMs/1000} s logical</p>
        {run.detail&&<p className={styles.context}>{run.detail}</p>}
      </details>)}
    </>}
  </details>;
}

export function PresentationDiagnostics({ view, recording, options, onOptions, onCancel }: {
  view: TestRuntimeView; recording: PresentationRecording; options: PresentationOptions;
  onOptions: (options: PresentationOptions) => void; onCancel: () => void;
}) {
  const rows = useSyncExternalStore(recording.subscribe,recording.getSnapshot,recording.getSnapshot);
  const [filter,setFilter]=useState("all");
  const events=view.diagnostics?.trace.entries.filter(entry=>entry.kind==="event")??[];
  const visible=rows.filter(row=>filter==="all"||row.source===filter);
  return <>
    <fieldset className={styles.form}>
      <label>Battlefield width<select data-bb-control="field" value={options.width} onChange={event=>onOptions({...options,width:Number(event.target.value)})}>
        <option value={0}>Available width</option><option value={390}>390 px</option><option value={768}>768 px</option><option value={1100}>1100 px</option>
      </select></label>
      <label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={options.reduced} onChange={event=>onOptions({...options,reduced:event.target.checked})}/>Force reduced motion</label>
      <button type="button" className="bb-button" aria-pressed={options.paused} onClick={()=>onOptions({...options,paused:!options.paused})}>{options.paused?"Resume motion":"Pause motion"}</button>
      <button type="button" className="bb-button" onClick={onCancel}>Cancel presentation</button>
    </fieldset>
    <details className={styles.row}>
      <summary>Engine events at this step · {events.length}</summary>
      <ul className={styles.detailList}>{events.map((event,index)=><li key={index}><strong>{event.label}</strong><small>{String(event.detail?.actor??"")}</small></li>)}</ul>
    </details>
    <div className={styles.form}>
      <label>Presentation events<select data-bb-control="field" value={filter} onChange={event=>setFilter(event.target.value)}>
        <option value="all">All events</option><option value="event">Semantic events</option><option value="motion">Motion</option>
        <option value="audio">Audio</option><option value="environment">Cleanup</option>
      </select></label>
      <button type="button" className="bb-button" onClick={recording.clear}>Clear recording</button>
    </div>
    {visible.length===0&&<p className={styles.context}>No matching presentation events.</p>}
    {[...visible].reverse().map(row=><details className={styles.row} key={row.id}>
      <summary><span className={styles.kind}>{row.source}</span><strong>{row.label}</strong><small>{row.status} · {row.at} ms</small></summary>
      {row.elapsedMs!==undefined&&<p className={styles.context}>Elapsed {row.elapsedMs} ms</p>}
      {row.detail&&<pre>{JSON.stringify(row.detail,null,2)}</pre>}
    </details>)}
  </>;
}

export function AssertionDiagnostics({ view, assertions, busy, analyze, onAssertions, onExport, hasReplay }: {
  view:TestRuntimeView;assertions:TestAssertion[];busy:boolean;analyze:AnalyzeTest;
  onAssertions:(assertions:TestAssertion[])=>void;onExport:(source:boolean,includeCheckpoint:boolean)=>void;hasReplay:boolean;
}) {
  const [field,setField]=useState<TestAssertionField>("phase");
  const [operator,setOperator]=useState<TestAssertion["operator"]>("equal");
  const [seat,setSeat]=useState<"A"|"B">("A");
  const [expected,setExpected]=useState("");
  const [cardId,setCardId]=useState("");
  const [results,setResults]=useState<TestAssertionResult[]>([]);
  const [error,setError]=useState("");
  const [includeCheckpoint,setIncludeCheckpoint]=useState(false);
  const selection=testAssertionFields[field];
  const checkpointNames=new Map(view.history.checkpoints.map(checkpoint=>[checkpoint.node,checkpoint.name]));
  const check=async(items:TestAssertion[])=>{
    setError("");
    try{
      const answer=await analyze({kind:"assertions",assertions:items});
      if(answer.kind==="assertions"){onAssertions(items);setResults(answer.results);}
    }catch(cause){setError(errorMessage(cause));}
  };
  return <>
    <fieldset disabled={busy} className={styles.form}>
      <label>Check<select data-bb-control="field" value={field} onChange={event=>{setField(event.target.value as TestAssertionField);setOperator("equal");setExpected("");setCardId("");}}>
        {Object.entries(testAssertionFields).map(([field,definition])=><option key={field} value={field}>{definition.label}</option>)}
      </select></label>
      {selection.perPlayer&&<label>Player<select data-bb-control="field" value={seat} onChange={event=>setSeat(event.target.value as "A"|"B")}><option>A</option><option>B</option></select></label>}
      {selection.card&&<label>Catalogue ID<input data-bb-control="field" maxLength={80} value={cardId} onChange={event=>setCardId(event.target.value)}/></label>}
      {!selection.options&&<label>Comparison<select data-bb-control="field" value={operator} onChange={event=>setOperator(event.target.value as TestAssertion["operator"])}>
        {Object.entries(assertionOperators).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>}
      <label>Expected {selection.options?<select data-bb-control="field" value={expected} onChange={event=>setExpected(event.target.value)}>
        <option value="">Choose value</option>{selection.options.map(option=><option key={option} value={option}>{option}</option>)}
      </select>:<input data-bb-control="field" type="number" min={0} max={100000} value={expected} onChange={event=>setExpected(event.target.value)}/>}</label>
      <button type="button" className="bb-button" disabled={!expected||(selection.card&&!cardId.trim())||assertions.length>=TEST_ASSERTION_LIMIT} onClick={()=>void check([
        ...assertions,{node:view.history.cursor,field,seat:selection.perPlayer?seat:undefined,cardId:selection.card?cardId.trim():undefined,operator,expected:selection.options?expected:Number(expected)},
      ])}>Add assertion at step {view.history.cursor}</button>
    </fieldset>
    {error&&<p className={styles.failure} role="alert">{error}</p>}
    <ul className={styles.detailList}>
      {assertions.map((assertion,index)=>{
        const result=results[index],checkpoint=checkpointNames.get(assertion.node);
        return <li key={index}>
          <strong>{testAssertionFields[assertion.field].label} {assertion.seat&&`· ${assertion.seat}`} {assertion.cardId&&`· ${assertion.cardId}`} {assertionOperators[assertion.operator]} {assertion.expected}</strong>
          <small>Step {assertion.node}{checkpoint&&` · ${checkpoint}`}{result&&` · ${result.passed?"Pass":"Fail"} · Actual ${result.actual}`}</small>
          <button type="button" className="bb-button bb-button--quiet" aria-label={`Remove assertion ${index+1}`} disabled={busy} onClick={()=>{
            onAssertions(assertions.filter((_,i)=>i!==index));setResults(results.filter((_,i)=>i!==index));
          }}>Remove</button>
        </li>;
      })}
    </ul>
    {assertions.length>0&&<button type="button" className="bb-button" disabled={busy} onClick={()=>void check(assertions)}>Check all assertions</button>}
    <details className={styles.row}>
      <summary>Regression export</summary>
      <div className={styles.form}>
        {hasReplay&&<label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={includeCheckpoint} onChange={event=>setIncludeCheckpoint(event.target.checked)} disabled={busy}/>Include private replay checkpoint</label>}
        {hasReplay&&!includeCheckpoint&&<p className={styles.context}>Running this fixture requires an authorized replay checkpoint.</p>}
        <button type="button" className="bb-button" disabled={busy} onClick={()=>onExport(false,includeCheckpoint)}>Download fixture</button>
        <button type="button" className="bb-button" disabled={busy} onClick={()=>onExport(true,includeCheckpoint)}>Download regression test</button>
      </div>
    </details>
  </>;
}
