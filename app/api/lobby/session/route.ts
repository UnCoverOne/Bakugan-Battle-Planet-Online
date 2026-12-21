import { lobbyRequestIdentityMatches } from "../../../../lib/lobby-session";
import { activeManagedSeat } from "../../../../lib/lobby-controller-server";
import { createLobbySessionService } from "../../../../lib/lobby-session-server";
import { getDatabase } from "../../../../lib/account-server";
import { resolveLobbyIdentities, issueGuestIdentity } from "../../../../lib/lobby-identity-server";
import { executeLobbyCommand, lobbyRecovery } from "../../../../lib/lobby-session-commands";
import { scheduleLobbySignal } from "../../../../lib/lobby-realtime-server";
import { assertSameOrigin, enforceD1RateLimit, requestClientKey } from "../../../../lib/request-security";
import { serverErrorResponse, ServiceUnavailableError, ValidationError, ConflictError, AuthorizationError } from "../../../../lib/server-errors";

export const dynamic = "force-dynamic";
const json = (body: unknown, cookie?: string) => Response.json(body, { headers: {
  "cache-control": "no-store, max-age=0", ...(cookie ? { "set-cookie": cookie } : {}),
} });
async function handle(request: Request) {
  const correlationId = crypto.randomUUID();
  try {
    assertSameOrigin(request);
    const database = await getDatabase();
    const identities = await resolveLobbyIdentities(database, request);
    // The header is a stale-client fence, not an authorization credential.
    const expected=request.headers.get("x-lobby-identity");
    if(!lobbyRequestIdentityMatches(expected,identities.primary))throw new ConflictError("Lobby identity changed. Refresh and retry.");
    await enforceD1RateLimit(database, `lobby-session:${requestClientKey(request)}`, 120, 60000);
    if (request.method === "GET") return json(await lobbyRecovery(database, identities));
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 1_048_576) throw new ValidationError("Lobby command too large.");
    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      body = parsed;
    } catch { throw new ValidationError("Invalid lobby command."); }
    if (!["checkpoint-training","complete-training"].includes(String(body.action)) && new TextEncoder().encode(raw).byteLength > 196608) throw new ValidationError("Lobby command too large.");
    if (body.scope !== undefined) throw new ValidationError("Lobby identity is determined by authentication.");
    if (body.action === "bootstrap") {
      if (identities.primary) return json(await lobbyRecovery(database, identities));
      return json({ status: "identity-required", retry: true }, await issueGuestIdentity(database, request));
    }
    // Renew membership without running projection queries; push/fallback handles UI state.
    if(body.action==="heartbeat-only"){
      if(!identities.primary||typeof body.membershipId!=="string"||!body.membershipId)throw new AuthorizationError("Verified membership required.");
      if(!await createLobbySessionService(database).heartbeat(identities.primary,body.membershipId))
        throw new ConflictError("Lobby membership expired. Recover your session.");
      return json({status:"alive"});
    }
    const leaving=body.action==="leave"&&identities.primary
      ? await createLobbySessionService(database).activeMembership(identities.primary) : null;
    if(body.action==="claim-controller"||body.action==="leave"){
      const identity=identities.primary;
      const member=identity?await createLobbySessionService(database).activeMembership(identity):null;
      if(member&&member.id===body.membershipId&&identity){
        const seat=await activeManagedSeat(database,identity,member.id,body.action==="claim-controller"&&typeof body.seriesId==="string"?body.seriesId:undefined);
        if(seat){
          if(body.action==="claim-controller"){
            const recovery=await lobbyRecovery(database,identities);
            if(recovery.status!=="member"||recovery.membership.id!==member.id)throw new ConflictError("Active membership changed. Refresh and retry.");
          }
          const {env}=await import("cloudflare:workers");
          const path=body.action==="claim-controller"?"lobby-claim":"lobby-departure";
          const headers=new Headers({"content-type":"application/json"});
          for(const name of ["cookie","x-match-capability","x-match-controller"]){
            const value=request.headers.get(name);if(value)headers.set(name,value);
          }
          const response=await env.MATCHES.getByName(seat.code).fetch(`https://match.internal/${path}?code=${seat.code}`,{
            method:"POST",headers,body:JSON.stringify(body),
          });
          const result=await response.json() as Record<string,unknown>;
          if(!response.ok)return Response.json(result,{status:response.status,headers:{"cache-control":"no-store"}});
          const recovery=await lobbyRecovery(database,identities);
          if(body.action==="leave")await scheduleLobbySignal(member.lobbyId,"lobby.changed");
          return json({...recovery,...(body.action==="claim-controller"?{claim:result}:{})});
        }
      }
      if(body.action==="claim-controller")throw new AuthorizationError("Active series membership required.");
    }
    const result=await executeLobbyCommand(database, identities, body);
    if(body.action==="start-series"&&"series" in result&&result.series?.status==="active"&&result.status==="member"&&result.lobby.mode!=="training"){
      const identity=identities.primary!;
      const seat=await activeManagedSeat(database,identity,result.membership.id,result.series.seriesId);
      if(seat){
        const {env}=await import("cloudflare:workers");
        const response=await env.MATCHES.getByName(seat.code).fetch(`https://match.internal/lobby-activate?code=${seat.code}`,{method:"POST"});
        if(!response.ok){
          await scheduleLobbySignal(result.lobby.id,"lobby.changed");
          throw new ServiceUnavailableError("Series created; retry recovery to activate gameplay.");
        }
      }
    }
    const changed=["create","join","leave","select-decks","set-ready","update-settings","sync-preparation","start-series","complete-training"].includes(String(body.action));
    const roomId=result.status==="member"?result.lobby.id:leaving&&leaving.id===body.membershipId?leaving.lobbyId:null;
    if(changed&&roomId)await scheduleLobbySignal(roomId,"lobby.changed");
    return json(result);
  } catch (error) {
    return serverErrorResponse(error, correlationId, "Lobby session unavailable.", { route: "/api/lobby/session", method: request.method });
  }
}
export const GET = handle;
export const POST = handle;
