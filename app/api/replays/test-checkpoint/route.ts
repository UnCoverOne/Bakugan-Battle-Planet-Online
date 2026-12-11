import { getDatabase, getSessionUser } from "../../../../lib/account-server";
import { accountIsAdministrator } from "../../../../lib/admin-ai-visibility";
import { buildReplayFrames } from "../../../../lib/engine/replay-playback";
import { normalizeEngineState } from "../../../../lib/engine/events";
import type { ReplayArchive } from "../../../../lib/engine/replay-types";
import { buildReplayArchiveFromEventStore, isPendingReplayArchive } from "../../../../lib/replay-archive-server";
import { AuthenticationError, AuthorizationError, ConflictError, ValidationError, serverErrorResponse } from "../../../../lib/server-errors";
import { assertReplayTestVersion, replayTestCheckpoint, validateReplayTestReference } from "../../../../lib/testing/replay-checkpoint";
import type { MatchState } from "../../../../lib/game";

export const dynamic = "force-dynamic";
const noCache = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const correlationId = crypto.randomUUID();
  try {
    const user = await getSessionUser(request);
    if (!user) throw new AuthenticationError();
    if (!accountIsAdministrator(user)) throw new AuthorizationError("Replay testing requires administrator access.");
    const query = new URL(request.url).searchParams;
    let reference: ReturnType<typeof validateReplayTestReference>;
    try {
      reference = validateReplayTestReference({
        id: query.get("id"), storage: "server", before: Number(query.get("before")),
        after: Number(query.get("after")), command: query.get("command"),
      });
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    const database = await getDatabase();
    const row = await database.prepare(`SELECT r.archive_json, r.match_code, r.completed_at
        FROM match_replays r INNER JOIN match_replay_participants p ON p.replay_id = r.replay_id
        WHERE r.replay_id = ? AND p.user_id = ?`)
      .bind(reference.id, user.id).first<{ archive_json: string; match_code: string; completed_at: number }>();
    if (!row) return Response.json({ error: "Replay not found." }, { status: 404, headers: noCache });

    try {
      const stored: unknown = JSON.parse(row.archive_json);
      let archive = stored as ReplayArchive;
      if (isPendingReplayArchive(stored)) {
        assertReplayTestVersion(stored.versions);
        const retained = await database.prepare("SELECT state_json FROM matches WHERE code = ?")
          .bind(row.match_code).first<{ state_json: string }>();
        const state = retained && JSON.parse(retained.state_json) as MatchState;
        if (!state || state.id !== reference.id || state.phase !== "result") throw Error("The original replay history is no longer retained.");
        archive = await buildReplayArchiveFromEventStore(database, normalizeEngineState(state), row.completed_at);
        if (archive.finalVersion !== stored.finalVersion || archive.finalStateHash !== stored.finalStateHash) {
          throw Error("The current replay reconstruction does not match the recorded result.");
        }
      }
      if (archive.replayId !== reference.id) throw Error("The retained replay identity does not match.");
      assertReplayTestVersion(archive.versions);
      const frames = buildReplayFrames(archive).frames;
      const commands = archive.recording.commands;
      const checkpoint = replayTestCheckpoint(frames, reference, commands.length ? commands : undefined);
      if (!commands.length) {
        const receipt = await database.prepare(`SELECT e.payload_json
          FROM match_commands c INNER JOIN match_events e ON e.code = c.code AND e.command_id = c.command_id
          WHERE c.code = ? AND c.expected_version = ? AND c.result_version = ? AND e.event_type = 'COMMAND_ACCEPTED'`)
          .bind(row.match_code, reference.before, reference.after).first<{ payload_json: string }>();
        if (!receipt || JSON.parse(receipt.payload_json)?.command?.type !== reference.command) {
          throw Error("The next command is missing from the retained authoritative replay history.");
        }
      }
      return Response.json({ checkpoint }, { headers: noCache });
    } catch (error) {
      throw new ConflictError(error instanceof Error ? error.message : "The replay checkpoint is unavailable.");
    }
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Could not open the replay checkpoint.", { route: "/api/replays/test-checkpoint", method: "GET" });
  }
}
