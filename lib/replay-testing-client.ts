import { loadLocalReplay } from "./replay-local-store";
import { assertReplayTestVersion, replayTestCheckpoint, validateReplayTestCheckpoint, type ReplayTestCheckpoint, type ReplayTestReference } from "./testing/replay-checkpoint";

export async function readReplayTestingSource(reference: ReplayTestReference, account: string, signal: AbortSignal) {
  if (reference.storage === "local") {
    const archive = await loadLocalReplay(reference.id, account);
    if (!archive) throw Error("The recorded battlefield is unavailable for this account on this device.");
    if (signal.aborted) throw Error("Test session cancelled.");
    assertReplayTestVersion(archive.versions);
    if (archive.recording.localTransitions?.length) throw Error("This replay includes older state-only steps and cannot supply an exact command checkpoint.");
    const { buildReplayFrames } = await import("./engine/replay-playback");
    if (signal.aborted) throw Error("Test session cancelled.");
    return replayTestCheckpoint(buildReplayFrames(archive).frames, reference, archive.recording.commands);
  }
  const query = new URLSearchParams({ id: reference.id, before: String(reference.before), after: String(reference.after), command: reference.command });
  const response = await fetch("/api/replays/test-checkpoint?" + query, { cache: "no-store", signal });
  const result = await response.json() as { checkpoint?: ReplayTestCheckpoint; error?: string };
  if (!response.ok || !result.checkpoint) throw Error(result.error ?? "The retained replay checkpoint is unavailable.");
  return validateReplayTestCheckpoint(result.checkpoint, reference);
}
