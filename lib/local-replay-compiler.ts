import {
  archiveReplayRecording,
  compactReplayCommand,
  createReplayRecording,
} from "./engine/replay-codec";
import { buildFrozenReplayPlayback, buildReplayFrames } from "./engine/replay-playback";
import {
  buildSegmentedReplayTimeline,
  type ReplayRecoveryCheckpoint,
  type SegmentedReplayStep,
} from "./engine/replay-segmented";
import type { ReplayArchive } from "./engine/replay-types";
import { isReplayStatePatch } from "./engine/replay-transition";
import {
  isLocalEngineHistoryDraft,
  normalizeLocalReplayState,
  type LocalEngineHistoryDraft,
  type LocalEngineHistoryTransition,
} from "./local-replay-history";

function replayStep(transition: LocalEngineHistoryTransition): SegmentedReplayStep {
  const accepted = transition.events.find((event) => (
    event.type === "COMMAND_ACCEPTED" && event.commandId === transition.envelope.commandId
  ));
  const patch = accepted?.payload?.replayStatePatch;
  return {
    envelope: transition.envelope,
    resultVersion: transition.resultVersion,
    beforeStateHash: transition.beforeStateHash,
    resultStateHash: transition.resultStateHash,
    ...(isReplayStatePatch(patch) ? { statePatch: patch } : {}),
  };
}

function recoveryCheckpoints(draft: LocalEngineHistoryDraft): ReplayRecoveryCheckpoint[] {
  const checkpoints = (draft.checkpoints ?? []).map((checkpoint) => ({
    state: checkpoint.state,
    at: checkpoint.at,
    label: checkpoint.reason === "integrity-resync"
      ? `Replay gap — resumed from engine checkpoint v${checkpoint.version}`
      : undefined,
  }));
  if (draft.finalState && draft.completedAt) {
    checkpoints.push({
      state: normalizeLocalReplayState(draft.finalState),
      at: draft.completedAt,
      label: "Replay gap — recovered final battlefield",
    });
  }
  return checkpoints;
}

/**
 * Compile a frozen replay only when the player asks to watch it. Replay remains
 * a projection of engine history: exact transition patches are preferred, while
 * authoritative engine checkpoints are only used to bridge damaged or missing
 * ranges. A gap therefore lowers fidelity locally instead of discarding every
 * trustworthy frame that follows it.
 */
export function compileLocalReplayHistory(draft: LocalEngineHistoryDraft): ReplayArchive {
  if (!draft.finalState || !draft.completedAt) {
    throw new Error("Local engine history is not complete yet.");
  }

  if (!isLocalEngineHistoryDraft(draft)) throw new Error("Unsupported replay journal.");

  const steps = draft.transitions.map(replayStep);
  const timeline = buildSegmentedReplayTimeline(
    draft.genesis,
    steps,
    draft.startedAt,
    recoveryCheckpoints(draft),
  );

  const recording = createReplayRecording(draft.genesis);
  recording.commands = timeline.appliedSteps.map((step) => compactReplayCommand(step.envelope));
  const archive = archiveReplayRecording(recording, draft.finalState, draft.completedAt);
  archive.startedAt = draft.startedAt;
  archive.playback = buildFrozenReplayPlayback(timeline.frames, timeline.markers);
  buildReplayFrames(archive);
  return archive;
}
