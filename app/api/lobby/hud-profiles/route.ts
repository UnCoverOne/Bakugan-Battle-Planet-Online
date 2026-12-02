import { getDatabase } from "../../../../lib/account-server";
import { resolveLobbyIdentities } from "../../../../lib/lobby-identity-server";
import { lobbyRequestIdentityMatches } from "../../../../lib/lobby-session";
import { loadPreparation } from "../../../../lib/lobby-preparation-server";
import { publicBrawlerProfile } from "../../../../lib/public-profile-server";
import { assertSameOrigin, enforceD1RateLimit, requestClientKey } from "../../../../lib/request-security";
import { AuthorizationError, ConflictError, serverErrorResponse } from "../../../../lib/server-errors";

export const dynamic = "force-dynamic";

// Only participants in the requested active series can resolve its public HUD metadata.
// The account identifiers and complete profile objects never leave the server.
export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
    const database = await getDatabase();
    const { primary } = await resolveLobbyIdentities(database, request);
    if (!primary) throw new AuthorizationError("Active lobby membership required.");
    if (!lobbyRequestIdentityMatches(request.headers.get("x-lobby-identity"), primary)) {
      throw new ConflictError("Lobby identity changed. Refresh and retry.");
    }
    await enforceD1RateLimit(database, `lobby-hud:${requestClientKey(request)}`, 30, 60000);
    const room = await loadPreparation(database, primary);
    const seriesId = new URL(request.url).searchParams.get("seriesId");
    if (!room || !seriesId || room.currentSeriesId !== seriesId
      || !room.members.some(member => member.id === room.ownId && member.expires_at > Date.now())) {
      throw new AuthorizationError("Active series membership required.");
    }
    const profiles = await Promise.all(room.members.filter(member => member.identity_key.startsWith("account:")).map(async member => {
      const profile = await publicBrawlerProfile(database, member.identity_key.slice(8));
      return profile ? { playerId: member.id, avatar: profile.avatar, rank: room.mode === "ranked" ? profile.ranked?.rank ?? null : null } : null;
    }));
    return Response.json({ seriesId, profiles: profiles.filter(Boolean) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return serverErrorResponse(error, crypto.randomUUID(), "Player HUD profiles unavailable.", { route: "/api/lobby/hud-profiles", method: "GET" });
  }
}
