import type { MatchState } from "./game";
import { flushLocalReplayJournalAndWait } from "./replay-journal";
import { trainingAiTraceForExport } from "./training-ai-trace";

function downloadJsonFile(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function engineHistoryFilename(match: MatchState, exportedAt: number) {
  const identity = (match.code || match.id).replace(/[^A-Za-z0-9_-]+/g, "-");
  const timestamp = new Date(exportedAt).toISOString().replace(/[:.]/g, "-");
  return `bakugan-engine-history-${identity}-${timestamp}.json`;
}

/** Loaded only after an administrator requests the match log. */
export async function exportMatchEngineHistory(match: MatchState, online: boolean, administratorId: string | undefined, exportedAt: number) {
  let history: unknown;

  if (online) {
    const response = await fetch(
      `/api/admin?section=match-engine-history&code=${encodeURIComponent(match.code)}`,
      { cache: "no-store" },
    );
    const result = await response.json() as { history?: unknown; error?: string };
    if (!response.ok || !result.history) {
      throw new Error(result.error ?? "The engine history could not be downloaded.");
    }
    history = result.history;
  } else {
    await flushLocalReplayJournalAndWait();
    const { loadLocalReplayHistory } = await import("./replay-local-store");
    const journal = await loadLocalReplayHistory(match.id);
    history = {
      format: "bakugan-engine-history",
      schemaVersion: 1,
      source: "local",
      exportedAt,
      exportedByAdministratorId: administratorId,
      match: {
        id: match.id,
        code: match.code,
        updatedAt: exportedAt,
        currentState: match,
      },
      journal,
    };
  }

  // Augment either the local journal or authoritative server history at download
  // time. AI trace data is never written to match state or the database.
  if (history && typeof history === "object" && !Array.isArray(history)) {
    history = { ...history, aiTrace: trainingAiTraceForExport(match.id) };
  }
  downloadJsonFile(engineHistoryFilename(match, exportedAt), history);
}
