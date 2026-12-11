export type TraceBoundary = "command" | "trigger" | "choice" | "effect";

export type EngineTraceEntry = {
  kind: "event" | "command" | "condition" | "instruction" | "action" | "replacement" | "target" | "modifier" | "trigger" | "choice" | "effect";
  label: string;
  detail?: Record<string, unknown>;
  outcome?: "passed" | "skipped" | "waiting" | "completed" | "rejected" | "faulted";
};

export type EngineTraceSink = (entry: EngineTraceEntry, boundary?: TraceBoundary) => void;

let activeSink: EngineTraceSink | undefined;

/** A synchronous observer scoped to a single isolated reducer invocation. */
export function withEngineTrace<T>(sink: EngineTraceSink, execute: () => T): T {
  const previous = activeSink;
  activeSink = sink;
  try {
    return execute();
  } finally {
    activeSink = previous;
  }
}

/** Build diagnostic details only when an isolated command is being traced. */
export function traceEngine(entry: () => EngineTraceEntry, boundary?: TraceBoundary) {
  activeSink?.(entry(), boundary);
}
