import { inspectPriorityResolution } from "../priority-eligibility";
import type { EngineTraceEntry, EngineTraceSink, TraceBoundary } from "../engine/execution-trace";
import { ENGINE_METADATA_KEY, type EngineBackedMatchState, type GameCommand } from "../engine/types";
import type { MatchState } from "../game";
import type { RulesBackedMatchState } from "../rules/state";
import type { TestActor } from "./history";

export const TRACE_LIMIT = 128;
export const REJECTION_LIMIT = 16;
export const CHANGE_LIMIT = 96;

export type TestTrace = {
  entries: EngineTraceEntry[];
  omitted: number;
  boundaries: TraceBoundary[];
};

export type TestRejection = {
  cursor: number;
  actor: TestActor;
  command: GameCommand;
  message: string;
  code?: string;
  trace: TestTrace;
};

export class TestCommandRejected extends Error {
  constructor(readonly diagnostic: TestRejection) {
    super(diagnostic.message);
    this.name = "TestCommandRejected";
  }
}

export function recordTestTrace() {
  const trace: TestTrace = { entries: [], omitted: 0, boundaries: [] };
  const emit: EngineTraceSink = (entry, boundary) => {
    if (boundary && !trace.boundaries.includes(boundary)) trace.boundaries.push(boundary);
    const full = trace.entries.length === TRACE_LIMIT;
    if (full) {
      trace.omitted++;
      if (entry.kind !== "command" || !entry.outcome) return;
      trace.entries.pop();
    }
    // Snapshot diagnostic values while the rule executes. Some are subsequently
    // mutated or removed during the same command.
    const detail = entry.detail ? JSON.stringify(entry.detail) : undefined;
    trace.entries.push({
      ...entry,
      detail: detail && detail.length > 4096
        ? { preview: detail.slice(0, 4096), truncated: true }
        : detail ? JSON.parse(detail) : undefined,
    });
  };
  return { trace, emit };
}

export const breakpointLabels: Record<TraceBoundary, string> = {
  command: "Command completes",
  trigger: "Triggers queue",
  choice: "Choice opens",
  effect: "Effect completes",
};

export function hitTestBreakpoint(trace: TestTrace | undefined, enabled: readonly TraceBoundary[]) {
  // Prefer the most specific stop when multiple boundaries share a command.
  const order: readonly TraceBoundary[] = ["choice", "effect", "trigger", "command"];
  return order.find(boundary => enabled.includes(boundary) && trace?.boundaries.includes(boundary));
}

const stateSections = ["Match", "Battlefield", "Player A", "Player B", "Batch and choices", "Rules", "Engine"] as const;
type StateSection = typeof stateSections[number];
type StateRecord = Record<string, unknown>;

export function inspectTestState(match: MatchState, clock: number): Record<StateSection, unknown> {
  const {
    players, placements, selected, targets, rolls, batch, pendingChoice, triggerOrders,
    log, undoWindow, rules, [ENGINE_METADATA_KEY]: engine, ...remaining
  } = match as EngineBackedMatchState & RulesBackedMatchState;
  return {
    Match: { clock, ...remaining },
    Battlefield: { placements, selected, targets, rolls },
    "Player A": players[0],
    "Player B": players[1],
    "Batch and choices": { resolution: inspectPriorityResolution(match), batch, pendingChoice, triggerOrders },
    Rules: rules,
    Engine: {
      phase: engine?.phase,
      runtimeBudget: engine?.runtimeBudget,
      fault: engine?.fault,
      logEntries: log.length,
      undoAvailable: Boolean(undoWindow),
    },
  };
}

export type StateChange = {
  section: StateSection;
  path: string[];
  before?: string;
  after?: string;
};

export type TestStateDiff = { parent: number; changes: StateChange[]; truncated: boolean };
export type TestStepDiagnostics = { trace: TestTrace; diff: TestStateDiff };

function record(value: unknown): StateRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as StateRecord : undefined;
}

function indexed(values: unknown[]) {
  const pairs = new Map<string, unknown>();
  for (const value of values) {
    const id = record(value)?.id;
    if (typeof id !== "string" || pairs.has(id)) return undefined;
    pairs.set(id, value);
  }
  return pairs;
}

function preview(value: unknown) {
  if (value === undefined) return undefined;
  const json = JSON.stringify(value);
  return json.length > 420 ? json.slice(0, 419) + "…" : json;
}

export function diffTestState(
  parent: number,
  before: { match: MatchState; clock: number },
  after: { match: MatchState; clock: number },
): TestStateDiff {
  const previous = inspectTestState(before.match, before.clock);
  const current = inspectTestState(after.match, after.clock);
  const changes: StateChange[] = [];
  let truncated = false;
  function compare(section: StateSection, path: string[], a: unknown, b: unknown) {
    if (truncated || Object.is(a, b)) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      const left = indexed(a), right = indexed(b);
      if (left && right) {
        const beforeOrder = [...left.keys()].filter(id => right.has(id));
        const afterOrder = [...right.keys()].filter(id => left.has(id));
        if (beforeOrder.some((id, i) => afterOrder[i] !== id)) {
          add(section, [...path, "order"], beforeOrder, afterOrder);
        }
        for (const id of new Set([...left.keys(), ...right.keys()])) {
          compare(section, [...path, id], left.get(id), right.get(id));
        }
      } else {
        for (let i = 0; i < Math.max(a.length, b.length) && !truncated; i++) {
          compare(section, [...path, String(i + 1)], a[i], b[i]);
        }
      }
      return;
    }
    const left = record(a), right = record(b);
    if (left && right) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        compare(section, [...path, key], left[key], right[key]);
      }
      return;
    }
    add(section, path, a, b);
  }
  function add(section: StateSection, path: string[], a: unknown, b: unknown) {
    if (changes.length === CHANGE_LIMIT) {
      truncated = true;
      return;
    }
    changes.push({ section, path, before: preview(a), after: preview(b) });
  }
  for (const section of stateSections) compare(section, [], previous[section], current[section]);
  return { parent, changes, truncated };
}

export function traceNewChoices(before: MatchState, after: MatchState, emit: EngineTraceSink) {
  const pending = after.pendingChoice;
  if (pending && pending.id !== before.pendingChoice?.id) {
    emit({
      kind: "choice", label: pending.schema.sourceName, outcome: "waiting",
      detail: { choiceId: pending.id, kind: pending.kind, fields: pending.schema.fields.map(field => field.label) },
    }, "choice");
  }
  const reroll = after.pendingReroll;
  if (reroll && reroll.id !== before.pendingReroll?.id) {
    emit({
      kind: "choice", label: reroll.sourceName, outcome: "waiting",
      detail: { choiceId: reroll.id, kind: "reroll", controllerId: reroll.playerId, mandatory: reroll.mandatory },
    }, "choice");
  }
  const play = after.pendingEffectPlay, previousPlay = before.pendingEffectPlay;
  if (play && (play.parentEffectId !== previousPlay?.parentEffectId || play.instructionIndex !== previousPlay.instructionIndex)) {
    emit({
      kind: "choice", label: play.sourceName, outcome: "waiting",
      detail: { kind: "effect-play", effectId: play.parentEffectId, controllerId: play.controllerId, optional: play.optional },
    }, "choice");
  }
  const previousOrder = before.triggerOrders.find(order => !order.orderedIds);
  const order = after.triggerOrders.find(order => !order.orderedIds);
  if (order && order.id !== previousOrder?.id) {
    emit({
      kind: "choice", label: "Order simultaneous triggers", outcome: "waiting",
      detail: { choiceId: order.id, controllerId: order.controllerId, triggers: order.triggerIds },
    }, "choice");
  }
  if (after.phase === "handLimit" && before.phase !== after.phase) {
    emit({ kind: "choice", label: "Discard to hand limit", outcome: "waiting" }, "choice");
  }
}

