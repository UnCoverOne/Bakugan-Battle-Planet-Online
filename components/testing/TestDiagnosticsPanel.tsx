"use client";
import {TestingWindow} from "./TestingWindow";

import { useEffect, useRef, useState } from "react";
import type { EngineTraceEntry, TraceBoundary } from "../../lib/engine/execution-trace";
import { breakpointLabels, inspectTestState, type TestRejection, type TestTrace } from "../../lib/testing/diagnostics";
import type { TestRuntimeView } from "../../lib/testing/timeline";
import {AiDiagnostics,AssertionDiagnostics,PresentationDiagnostics,type AnalyzeTest,type SimulateTest,type PresentationOptions} from "./TestAdvancedDiagnostics";
import type {PresentationRecording} from "./PresentationRecording";
import type {TestAssertion} from "../../lib/testing/assertions";
import { LucideIcon } from "../design-system/LucideIcon";
import panelStyles from "./TestExecution.module.css";
import styles from "./TestDiagnosticsPanel.module.css";

const pages = ["Trace", "State", "Changes", "AI", "Presentation", "Assertions"] as const;
type DiagnosticPage = typeof pages[number];
const boundaryTypes = Object.keys(breakpointLabels) as TraceBoundary[];
const seatName = { "test-a": "Player A", "test-b": "Player B", system: "System" };

function json(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function TraceEntry({ entry }: { entry: EngineTraceEntry }) {
  const card = typeof entry.detail?.card === "string" ? entry.detail.card : undefined;
  return <details className={styles.row}>
    <summary>
      <span className={styles.kind}>{entry.kind}</span>
      <strong>{entry.label}</strong>
      {entry.outcome && <small data-outcome={entry.outcome}>{entry.outcome}</small>}
    </summary>
    {card && <p className={styles.context}>{card}</p>}
    {entry.detail && <pre>{json(entry.detail)}</pre>}
  </details>;
}

function Trace({ trace }: { trace: TestTrace }) {
  return <>
    {trace.entries.map((entry, index) => <TraceEntry key={index} entry={entry} />)}
    {trace.omitted > 0 && <p className={styles.context}>{trace.omitted} additional trace entries omitted.</p>}
  </>;
}

type Props = {
  view: TestRuntimeView;
  rejections: TestRejection[];
  breakpoints: TraceBoundary[];
  stoppedAt?: TraceBoundary;
  error: string;
  onToggleBreakpoint: (boundary: TraceBoundary) => void;
  onClose: () => void;
  busy:boolean;
  seed:string;
  hasReplay:boolean;
  analyze:AnalyzeTest;
  simulate:SimulateTest;
  assertions:TestAssertion[];
  onAssertions:(assertions:TestAssertion[])=>void;
  onExport:(source:boolean,includeCheckpoint:boolean)=>void;
  recording:PresentationRecording;
  presentation:PresentationOptions;
  onPresentation:(options:PresentationOptions)=>void;
  onCancelPresentation:()=>void;
};

export function TestDiagnosticsPanel({ view, rejections, breakpoints, stoppedAt, error, onToggleBreakpoint, onClose,
  busy, seed, hasReplay, analyze, simulate, assertions, onAssertions, onExport,
  recording, presentation, onPresentation, onCancelPresentation }: Props) {
  const [page, setPage] = useState<DiagnosticPage>("Trace");
  const content = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  const step = view.history.cursor;
  const { diagnostics } = view;
  const states = page === "State" ? Object.entries(inspectTestState(view.frame.match, view.frame.clock)) : [];
  return <TestingWindow
    label="Rules diagnostics" size="wide" modal={false} onClose={onClose}
    className={`${panelStyles.panel} ${styles.panel}`}
    onKeyDown={event => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }}
  >
    <header>
      <h2>Diagnostics</h2>
      <button data-bb-control="button" ref={close} type="button" className={panelStyles.icon} aria-label="Close diagnostics" onClick={onClose}>
        <LucideIcon name="x" />
      </button>
    </header>
    <nav className={`${panelStyles.seats} ${styles.navigation}`} aria-label="Diagnostic views">
      {pages.map(name => <button data-bb-control="button" key={name} type="button" aria-pressed={page === name} onClick={() => {
        setPage(name);
        if (content.current) content.current.scrollTop = 0;
      }}>{name}</button>)}
    </nav>
    {pages.indexOf(page)<3&&<details className={styles.breakpoints}>
      <summary>Breakpoints{breakpoints.length > 0 && <small>{breakpoints.length} enabled</small>}</summary>
      <fieldset>
        <legend className={styles.visuallyHidden}>Pause timeline playback after</legend>
        {boundaryTypes.map(boundary => <label key={boundary}>
          <input data-bb-control="choice" type="checkbox" checked={breakpoints.includes(boundary)} onChange={() => onToggleBreakpoint(boundary)} />
          {breakpointLabels[boundary]}
        </label>)}
      </fieldset>
    </details>}
    <div className={styles.content} ref={content} tabIndex={0} role="region" aria-label={page}>
      {error && !rejections.some(attempt => attempt.message === error) && <p className={styles.failure} role="alert">{error}</p>}
      {stoppedAt && <p className={styles.breakpointHit} role="status">Paused · {breakpointLabels[stoppedAt]}</p>}
      <p className={styles.context}>{step === 0 ? "Test opening" : `Step ${step}`}</p>
      {page === "Trace" && <>
        {diagnostics && <div key={step}><Trace trace={diagnostics.trace} /></div>}
        {rejections.length > 0 && <>
          <h3 className={styles.rejections}>Rejected actions · {rejections.length}</h3>
          {rejections.map((attempt, index) => <details className={styles.row} key={index} open={index === rejections.length - 1}>
            <summary><span className={styles.kind}>{seatName[attempt.actor]}</span><strong>{attempt.command.type}</strong></summary>
            <p className={styles.failure} role={index === rejections.length - 1 && attempt.message === error ? "alert" : undefined}>{attempt.message}</p>
            {attempt.code && <p className={styles.context}>{attempt.code}</p>}
            <Trace trace={attempt.trace} />
          </details>)}
        </>}
        {!diagnostics && rejections.length === 0 && <p className={styles.context}>Run an action to see its trace.</p>}
      </>}
      <div hidden={page!=="AI"}><AiDiagnostics view={view} seed={seed} busy={busy} analyze={analyze} simulate={simulate}/></div>
      {page==="Presentation"&&<PresentationDiagnostics view={view} recording={recording} options={presentation} onOptions={onPresentation} onCancel={onCancelPresentation}/>}
      <div hidden={page!=="Assertions"}><AssertionDiagnostics view={view} assertions={assertions} busy={busy} analyze={analyze} onAssertions={onAssertions} onExport={onExport} hasReplay={hasReplay}/></div>
      {page === "State" && states.map(([label, value], index) => <StateSection key={label} name={label} value={value} initiallyOpen={index === 0} />)}
      {page === "Changes" && (diagnostics ? <>
        <p className={styles.context}>{diagnostics.diff.parent ? `Compared with step ${diagnostics.diff.parent}` : "Compared with test opening"}</p>
        <ul className={styles.changes}>
          {diagnostics.diff.changes.map(change => <li key={JSON.stringify([change.section, change.path])}>
            <strong>{[change.section, ...change.path].join(" / ")}</strong>
            <dl>
              <dt>Before</dt><dd>{change.before ?? "Absent"}</dd>
              <dt>After</dt><dd>{change.after ?? "Absent"}</dd>
            </dl>
          </li>)}
        </ul>
        {diagnostics.diff.changes.length === 0 && <p className={styles.context}>No state changes.</p>}
        {diagnostics.diff.truncated && <p className={styles.context}>Additional changes omitted.</p>}
      </> : <p className={styles.context}>The opening has no previous step.</p>)}
    </div>
  </TestingWindow>;
}

function StateSection({ name, value, initiallyOpen }: { name: string; value: unknown; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const fields = value && typeof value === "object" ? Object.entries(value) : [];
  return <details className={styles.row} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><strong>{name}</strong></summary>
    {open && (fields.length === 0
      ? <p className={styles.context}>Empty</p>
      : <dl className={styles.stateFields}>
        {fields.map(([key, field]) => <StateField key={key} name={key} value={field} />)}
      </dl>)}
  </details>;
}

function StateField({ name, value }: { name: string; value: unknown }) {
  const [open, setOpen] = useState(false);
  const label = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const expandable = value !== null && typeof value === "object";
  return <div>
    <dt>{label}</dt>
    <dd>{expandable
      ? <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>{Array.isArray(value) ? `${value.length} entries` : "Details"}</summary>
        {open && <pre>{json(value)}</pre>}
      </details>
      : value === undefined ? "Absent" : typeof value === "string" ? value || "Empty" : json(value)}</dd>
  </div>;
}
