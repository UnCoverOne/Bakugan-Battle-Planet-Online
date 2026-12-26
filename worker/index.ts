import { canonicalAssetPath } from "../lib/asset-paths";
import {withInvitationNotificationContext} from "../lib/invitation-notification-context";
import { withSecurityHeaders } from "../lib/security-headers";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { POST as executeGamePost } from "../app/api/game/route";
import { runWithExecutionContext } from "vinext/shims/request-context";
import { normalizeMatchState, type MatchState } from "../lib/game";
import { normalizeEngineState, persistTransition, projectEventsForPlayer, projectMatchForPlayer, reduceMatch, type CommandEnvelope, type EngineBackedMatchState, type GameCommand, type GameEvent } from "../lib/engine";
import { claimManagedController, publicControllerClaim } from "../lib/lobby-controller-server";
import { managedSeriesForCode, hydrateManagedPresence, managedIdentityOwnsSeat } from "../lib/lobby-series-access";
import { finalizeManagedSeries, managedSeriesMaintenanceCodes, reconcileManagedSeries, requestManagedDeparture } from "../lib/lobby-series-bridge";
import { resolveLobbyIdentities, lobbySocketSessionProof, lobbySocketSessionActive } from "../lib/lobby-identity-server";
import { sendLobbySignal, type LobbySignal } from "../lib/lobby-realtime-server";
import { activeLobbySocketMember } from "../lib/lobby-realtime-access";
import { LOBBY_DISCONNECTED_AFTER_MS } from "../lib/lobby-session";
import { createLobbySessionService } from "../lib/lobby-session-server";
import { nextMatchAlarmAt } from "../lib/deadlines";
import { markInternalMatchRequest, markInternalMatchSocketSeat, markInternalCompactMatchReceipt, stripInternalMatchHeaders } from "../lib/internal-request";
import { withMatchPublication } from "../lib/match-command-context";
import { recoverCommittedPublication } from "../lib/match-publication-recovery";
import { createCompactMatchPatch, parseMatchCommandFrame } from "../lib/match-realtime-protocol";
import { isCompletedSeriesResult } from "../lib/match-result-navigation";
import {
  MATCH_CAPABILITY_HEADER,
  MATCH_CONTROLLER_HEADER,
  SESSION_REPLACED_CLOSE_CODE,
  SESSION_REPLACED_REASON,
  authenticateMatchSeat,
  loadMatchSeatCredential,
  loadAuthorizedMatchSocketSeat,
  validMatchControllerId,
} from "../lib/match-seat-auth";
import { MATCH_RECONNECT_GRACE_MS } from "../lib/match-constants";
import { archiveCompletedMatch } from "../lib/replay-archive-server";
import { getSessionUserFromDatabase } from "../lib/account-server";
import { MAX_MUSIC_TRACK_BYTES, storeMusicUploadObject } from "../lib/music-server";
import { assertSameOrigin } from "../lib/request-security";
import { AuthorizationError, ValidationError, serverErrorResponse } from "../lib/server-errors";
import { loadSocialAccount } from "../lib/social-server";
import { ensureMatchSessionSchema } from "../lib/match-session-schema";
import { SOCIAL_AWAY_MS, socialIsAway, resolveSocialPresence, socialPresenceShard, type SocialAccountSummary } from "../lib/social";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MUSIC_BUCKET: R2Bucket;
  MATCHES: DurableObjectNamespace;
  SOCIAL_PRESENCE: DurableObjectNamespace;
  LOBBY_ROOMS: DurableObjectNamespace;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

type HibernatingState = {
  acceptWebSocket(socket: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  waitUntil(promise: Promise<unknown>): void;
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(timestamp: number): Promise<void>;
  };
};

type SocialSocketAttachment = {
  userId: string;
  account: SocialAccountSummary;
  lastActiveAt?: number;
  lastActivityReportAt?: number;
};

function socialSocketSend(socket: WebSocket, payload: unknown) {
  try {
    socket.send(JSON.stringify(payload));
  } catch (error) {
    console.error(JSON.stringify({
      event: "social_socket_send_failed",
      message: error instanceof Error ? error.message : String(error),
    }));
    try { socket.close(1011, "Transport failure"); } catch {}
  }
}

/** Hibernating, sharded online-presence coordinator. Durable relationships remain in D1. */
export class SocialPresence {
  constructor(private state: HibernatingState, private env: Env) {}

  private accounts(userId?: string) {
    const accounts = new Map<string, SocialAccountSummary>();
    const now = Date.now();
    for (const socket of this.state.getWebSockets(userId)) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const attachment = socket.deserializeAttachment?.() as SocialSocketAttachment | undefined;
      if (attachment?.userId && attachment.account) {
        const previous = accounts.get(attachment.userId);
        const away = socialIsAway(attachment.lastActiveAt ?? now, now) && (!previous || previous.presence?.kind === "away");
        accounts.set(attachment.userId, { ...attachment.account, online: true, presence: resolveSocialPresence(true, away), relationship: "none" });
      }
    }
    return [...accounts.values()];
  }

  private broadcast(payload: unknown, except?: WebSocket) {
    for (const socket of this.state.getWebSockets()) {
      if (socket !== except) socialSocketSend(socket, payload);
    }
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/snapshot") {
      return Response.json({ accounts: this.accounts() }, { headers: { "cache-control": "no-store" } });
    }
    if (request.method === "POST" && url.pathname === "/notify") {
      const userId = String(url.searchParams.get("userId") ?? "");
      const event = await request.json().catch(() => null);
      for (const socket of this.state.getWebSockets(userId)) socialSocketSend(socket, event);
      return new Response(null, { status: 204 });
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    const userId = String(url.searchParams.get("userId") ?? "");
    const encodedAccount = request.headers.get("x-bbp-social-account") ?? "";
    let account: SocialAccountSummary | null = null;
    try {
      account = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encodedAccount), (character) => character.charCodeAt(0)))) as SocialAccountSummary;
    } catch {}
    if (!userId || account?.userId !== userId) return new Response("Forbidden", { status: 403 });
    const protocols = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((value) => value.trim());
    if (!protocols.includes("bbp-social-v1")) return new Response("Social protocol required", { status: 400 });
    const wasOnline = this.state.getWebSockets(userId).some(socket => socket.readyState === WebSocket.OPEN);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.serializeAttachment?.({ userId, account, lastActiveAt: Date.now() } satisfies SocialSocketAttachment);
    this.state.acceptWebSocket(server, [userId]);
    socialSocketSend(server, { type: "presence.snapshot" });
    if (!wasOnline) this.broadcast({ type: "presence.changed" }, server);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "sec-websocket-protocol": "bbp-social-v1" },
    } as ResponseInit & { webSocket: WebSocket });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") { socialSocketSend(socket, { type: "pong" }); return; }
    // A client reports elapsed time since its own last interaction, never a game mode or another account.
    if (typeof message !== "string" || !/^activity:[0-9]{1,6}$/.test(message)) return;
    const age = Math.min(SOCIAL_AWAY_MS, Number(message.slice(9)));
    const attachment = socket.deserializeAttachment?.() as SocialSocketAttachment | undefined;
    if (!attachment?.userId) return;
    const now = Date.now();
    if (attachment.lastActivityReportAt && now - attachment.lastActivityReportAt < 1000) return;
    const before = this.accounts(attachment.userId)[0]?.presence?.kind;
    socket.serializeAttachment?.({ ...attachment, lastActiveAt: now - age, lastActivityReportAt: now } satisfies SocialSocketAttachment);
    const after = this.accounts(attachment.userId)[0]?.presence?.kind;
    if (before !== after) this.broadcast({ type: "presence.changed" });
  }

  webSocketClose(socket: WebSocket) {
    const attachment = socket.deserializeAttachment?.() as SocialSocketAttachment | undefined;
    if (!attachment?.userId) return;
    // A closing active tab can leave only inactive tabs behind.
    this.broadcast({ type: "presence.changed" }, socket);
  }

  webSocketError(socket: WebSocket) { this.webSocketClose(socket); }
}


type LobbySocketAttachment = {
  identity:{kind:"account"|"guest";id:string};
  membershipId:string;
  lobbyId:string;
  proof:string;
};

/** Read-only, identity-scoped invalidation channel. Never broadcasts private lobby state. */
export class LobbyRoom {
  constructor(private state:HibernatingState,private env:Env){}
  private async permitted(attachment:LobbySocketAttachment){
    return await lobbySocketSessionActive(this.env.DB,attachment.identity,attachment.proof)
      && await activeLobbySocketMember(this.env.DB,attachment.identity,attachment.lobbyId,attachment.membershipId);
  }
  private async broadcast(type:LobbySignal,lobbyId:string,except?:WebSocket){
    const started=Date.now();
    let delivered=0;
    await Promise.all(this.state.getWebSockets().filter(socket=>socket!==except).map(async socket=>{
      const attachment=socket.deserializeAttachment?.() as LobbySocketAttachment|undefined;
      try{
        if(!attachment||attachment.lobbyId!==lobbyId||!await this.permitted(attachment)){
          socket.close(4003,"Lobby session expired");return;
        }
        if(socket.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type}));delivered++;}
      }catch(error){console.warn("Lobby socket invalidation failed",String(error));try{socket.close(1011,"Lobby transport failure");}catch{}}
    }));
    console.info(JSON.stringify({event:"lobby_realtime_delivery",kind:type,recipients:delivered,durationMs:Date.now()-started}));
  }
  async fetch(request:Request){
    const url=new URL(request.url);
    if(url.pathname==="/notify"&&request.method==="POST"){
      const payload=await request.json().catch(()=>null) as {type?:string;lobbyId?:string}|null;
      if(payload?.type!=="lobby.changed"&&payload?.type!=="lobby.chat-changed")return new Response("Invalid event",{status:400});
      if(!payload.lobbyId)return new Response("Missing room",{status:400});
      await this.broadcast(payload.type,payload.lobbyId);
      return new Response(null,{status:204});
    }
    if(url.pathname!=="/socket"||request.headers.get("upgrade")?.toLowerCase()!=="websocket")return new Response("WebSocket required",{status:426});
    const protocols=(request.headers.get("sec-websocket-protocol")??"").split(",").map(value=>value.trim());
    if(!protocols.includes("bbp-lobby-v1"))return new Response("Lobby protocol required",{status:400});
    let identity:LobbySocketAttachment["identity"]|null=null;
    try{identity=JSON.parse(request.headers.get("x-bbp-lobby-identity")??"null");}catch{}
    const membershipId=request.headers.get("x-bbp-lobby-membership")??"";
    const lobbyId=request.headers.get("x-bbp-lobby-id")??"";
    const proof=request.headers.get("x-bbp-lobby-proof")??"";
    if(!identity||!["account","guest"].includes(identity.kind)||typeof identity.id!=="string"||!membershipId||!lobbyId||!proof)return new Response("Forbidden",{status:403});
    const attachment={identity,membershipId,lobbyId,proof};
    if(!await this.permitted(attachment))return new Response("Membership expired",{status:403});
    // Bound the number of tabs per membership without invalidating the seat itself.
    const sockets=this.state.getWebSockets(membershipId);
    for(const old of sockets.slice(0,Math.max(0,sockets.length-5)))try{old.close(4008,"Too many lobby connections");}catch{}
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    server.serializeAttachment?.(attachment);
    this.state.acceptWebSocket(server,[membershipId]);
    try{server.send(JSON.stringify({type:"lobby.connected"}));}catch{}
    // Admission has just renewed the membership lease; peers can reconcile immediately.
    this.state.waitUntil(this.broadcast("lobby.changed",lobbyId,server).catch(error=>{
      console.warn("Lobby reconnect invalidation unavailable",String(error));
    }));
    return new Response(null,{status:101,webSocket:client,headers:{"sec-websocket-protocol":"bbp-lobby-v1"}} as ResponseInit&{webSocket:WebSocket});
  }
  webSocketMessage(socket:WebSocket,message:string|ArrayBuffer){
    if(message==="ping")try{socket.send(JSON.stringify({type:"pong"}));}catch{}
  }
  async webSocketClose(socket:WebSocket){
    const attachment=socket.deserializeAttachment?.() as LobbySocketAttachment|undefined;
    if(attachment&&this.state.getWebSockets().some(peer=>peer!==socket&&peer.readyState===WebSocket.OPEN))
      await this.state.storage.setAlarm(Date.now()+LOBBY_DISCONNECTED_AFTER_MS+100);
  }
  async webSocketError(socket:WebSocket){await this.webSocketClose(socket);}
  async alarm(){
    const socket=this.state.getWebSockets().find(peer=>peer.readyState===WebSocket.OPEN);
    const attachment=socket?.deserializeAttachment?.() as LobbySocketAttachment|undefined;
    if(attachment)await this.broadcast("lobby.changed",attachment.lobbyId);
  }
}

const FORWARDED_MATCH_URL_HEADER = "x-bbp-forwarded-match-url";

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (item) => item.toString(16).padStart(2, "0")).join("");
}

function alarmSeed() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

type MatchSocketAttachment = {
  playerId: string;
  identity: {kind:"account"|"guest";id:string};
  sessionProof: string;
  origin: string;
  capabilityVersion: number;
  controllerId: string;
  connectionId: string;
};



function matchRoomJson(payload: unknown, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "cache-control": "no-store, max-age=0" },
  });
}

export class MatchRoom {
  private sessionMutation: Promise<void> = Promise.resolve();
  // This is an opportunistic per-connection cache, never an authority for
  // match state or access. Hibernation drops it; the next frame is then full.
  private delivered = new Map<string,{matchId:string;version:number;state:MatchState}>();

  constructor(private state: HibernatingState, private env: Env) {}

  private async withSessionMutation<T>(operation: () => Promise<T>) {
    const previous = this.sessionMutation;
    let release: () => void = () => undefined;
    this.sessionMutation = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private async publish(match: MatchState, events: readonly GameEvent[] = []) {
    const started=performance.now();
    let storageMs=0,recipientAuthMs=0,projectionMs=0,sendMs=0;
    const recipients=this.state.getWebSockets().map(socket=>({
      socket,attachment:socket.deserializeAttachment?.() as MatchSocketAttachment|undefined,
    }));
    const activeConnections=new Set(recipients.map(({attachment})=>attachment?.connectionId).filter((id):id is string=>Boolean(id)));
    for(const id of this.delivered.keys())if(!activeConnections.has(id))this.delivered.delete(id);

    // D1 authorisation and durable storage are independent. Wait for BOTH
    // before delivering private state, but don't pay their latencies in series.
    const writes=(async()=>{
      const began=performance.now();
      await Promise.all([
        this.state.storage.put("snapshot",match),
        this.state.storage.setAlarm(nextMatchAlarmAt(match)),
      ]);
      storageMs=performance.now()-began;
    })();
    const authorise=(async()=>{
      const began=performance.now();
      const results=await Promise.all(recipients.map(async ({attachment})=>{
        if(!attachment?.playerId||!attachment.identity||!attachment.sessionProof)return false;
        const seat=await loadAuthorizedMatchSocketSeat(
          this.env.DB,match.code,attachment.playerId,attachment.identity,attachment.sessionProof,
        );
        return Boolean(seat&&seat.capability_version===attachment.capabilityVersion&&seat.controller_id===attachment.controllerId);
      }));
      recipientAuthMs=performance.now()-began;
      return results;
    })();
    const [,authorizations]=await Promise.all([writes,authorise]);
    const projected=new Map<string,{state:MatchState;full:string}>();
    const commandId=(match as EngineBackedMatchState).__engine?.lastCommandId;
    for(const [index,{socket,attachment}] of recipients.entries()){
      try{
        if(!authorizations[index]){
          if(attachment?.connectionId)this.delivered.delete(attachment.connectionId);
          try{socket.close(SESSION_REPLACED_CLOSE_CODE,SESSION_REPLACED_REASON);}catch{}
          continue;
        }
        if(!attachment?.playerId||!attachment.connectionId)continue;
        const projectionStarted=performance.now();
        let data=projected.get(attachment.playerId);
        if(!data){
          const next=projectMatchForPlayer(match,attachment.playerId);
          const visibleEvents=events.length?projectEventsForPlayer(events,attachment.playerId):[];
          const full=JSON.stringify({type:"state",commandId,state:next,events:visibleEvents});
          data={state:next,full};
          projected.set(attachment.playerId,data);
        }
        let payload=data.full;
        const previous=this.delivered.get(attachment.connectionId);
        if(previous?.matchId===match.id&&previous.version+1===match.version){
          const delta=createCompactMatchPatch(previous.state,data.state);
          if(delta){
            const visibleEvents=events.length?projectEventsForPlayer(events,attachment.playerId):[];
            const patch=JSON.stringify({type:"patch",commandId,baseVersion:previous.version,
              version:match.version,patch:delta,events:visibleEvents});
            if(patch.length<data.full.length*0.8)payload=patch;
          }
        }
        projectionMs+=performance.now()-projectionStarted;
        const sendStarted=performance.now();
        socket.send(payload);
        sendMs+=performance.now()-sendStarted;
        this.delivered.set(attachment.connectionId,{matchId:match.id,version:match.version,state:data.state});
      }catch(error){
        if(attachment?.connectionId)this.delivered.delete(attachment.connectionId);
        console.error(JSON.stringify({
          event:"match_socket_publish_failed",code:match.code,
          message:error instanceof Error?error.message:String(error),
        }));
        try{socket.close(1011,"Transport failure");}catch{}
      }
    }
    const finalizationStarted=performance.now();
    if(isCompletedSeriesResult(match)){
      // Terminal series finalization still precedes the publication marker.
      if(await finalizeManagedSeries(this.env.DB,match.code)){
        const finished=await managedSeriesForCode(this.env.DB,match.code);
        if(finished)this.state.waitUntil(sendLobbySignal(this.env.LOBBY_ROOMS,finished.lobby_id,"lobby.changed").catch(error=>{
          console.error("Lobby series completion notification failed",String(error));
        }));
      }
    }
    await this.state.storage.put("publishedVersion",match.version);
    console.info(JSON.stringify({
      event:"match_publication_latency",code:match.code,version:match.version,recipients:recipients.length,
      storageMs:Math.round(storageMs),recipientAuthMs:Math.round(recipientAuthMs),
      projectionMs:Math.round(projectionMs),sendMs:Math.round(sendMs),
      finalizationMs:Math.round(performance.now()-finalizationStarted),
      durationMs:Math.round(performance.now()-started),
    }));
  }

  private async reconcileCommittedVersion(code: string, requiredVersion: number) {
    await recoverCommittedPublication(
      this.env.DB,this.state.storage,code,requiredVersion,(latest)=>this.publish(latest),
    );
  }

  async fetch(request: Request) {
    await ensureMatchSessionSchema(this.env.DB);
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/publish") {
      const match = await request.json() as MatchState;
      await this.publish(match);
      return new Response(null, { status: 204 });
    }

    if (request.method === "POST" && url.pathname === "/action") {
      return this.withSessionMutation(async () => {
      const originalUrl = request.headers.get(FORWARDED_MATCH_URL_HEADER) ?? "https://match.invalid/api/game";
      const headers = new Headers(request.headers);
      headers.delete(FORWARDED_MATCH_URL_HEADER);
      stripInternalMatchHeaders(headers);
      markInternalMatchRequest(headers, originalUrl);
      const internalRequest = new Request(originalUrl, {
        method: "POST",
        headers,
        body: request.body,
        duplex: "half",
      } as RequestInit & { duplex: "half" });
      const context: ExecutionContext = {
        waitUntil: (promise) => this.state.waitUntil(promise),
        passThroughOnException: () => undefined,
      };
      let committed: {state:MatchState;events:readonly GameEvent[]} | undefined;
      const response = await withMatchPublication((match,events) => { committed = {state:match,events}; }, () =>
        runWithExecutionContext(context, () => executeGamePost(internalRequest)));
      if (committed) await this.publish(committed.state,committed.events);
      else if (response.ok) {
        const version = response.headers.get("x-bbp-duplicate-version");
        if (version !== null) await this.reconcileCommittedVersion(String(url.searchParams.get("code") ?? "").toUpperCase(), Number(version));
      }
      return response;
      });
    }

    // These private paths are only reachable through the MATCHES binding;
    // the public Worker never forwards arbitrary paths to this object.
    if (request.method === "POST" && url.pathname === "/lobby-claim") {
      return this.withSessionMutation(async () => {
        try {
          const code=String(url.searchParams.get("code")??"").toUpperCase();
          if(!/^[A-Z2-9]{6}$/.test(code)) throw new ValidationError("Invalid series code.");
          const identities=await resolveLobbyIdentities(this.env.DB,request);
          if(!identities.primary)throw new AuthorizationError("Verified membership required.");
          const body=await request.json() as Record<string,unknown>;
          const claim=await claimManagedController(this.env.DB,request,identities.primary,body,code,(playerId,version)=>
            this.state.getWebSockets(playerId).some(socket=>{
              const a=socket.deserializeAttachment?.() as MatchSocketAttachment|undefined;
              return !a || a.capabilityVersion===version;
            }));
          if(claim.rotated)for(const socket of this.state.getWebSockets(claim.playerId)){
            const a=socket.deserializeAttachment?.() as MatchSocketAttachment|undefined;
            if(!a||a.capabilityVersion<claim.capabilityVersion)try{socket.close(SESSION_REPLACED_CLOSE_CODE,SESSION_REPLACED_REASON);}catch{}
          }
          await this.state.storage.put("snapshot",claim.state);
          await this.state.storage.setAlarm(nextMatchAlarmAt(claim.state));
          return matchRoomJson(publicControllerClaim(claim));
        }catch(error){return serverErrorResponse(error,crypto.randomUUID(),"Controller recovery failed.",{route:"/lobby-claim",method:"POST"});}
      });
    }
    if (request.method === "POST" && url.pathname === "/lobby-activate") {
      return this.withSessionMutation(async()=>{
        const code=String(url.searchParams.get("code")??"").toUpperCase();
        const binding=await managedSeriesForCode(this.env.DB,code);
        if(binding?.status!=="active")return matchRoomJson({error:"Series not active."},409);
        const row=await this.env.DB.prepare("SELECT state_json FROM matches WHERE code=?").bind(code).first<{state_json:string}>();
        if(!row)return matchRoomJson({error:"Series unavailable."},409);
        await this.publish(normalizeMatchState(JSON.parse(row.state_json) as MatchState));
        return matchRoomJson({accepted:true});
      });
    }
    if (request.method === "POST" && url.pathname === "/lobby-maintenance") {
      return this.withSessionMutation(async () => {
        const code = String(url.searchParams.get("code") ?? "").toUpperCase();
        if (!/^[A-Z2-9]{6}$/.test(code)) return matchRoomJson({ error: "Invalid series code." }, 400);
        const result = await reconcileManagedSeries(this.env.DB, code);
        if (result) await this.publish(result);
        return matchRoomJson({ accepted: true });
      });
    }
    if (request.method === "POST" && url.pathname === "/lobby-departure") {
      return this.withSessionMutation(async () => {
        const code = String(url.searchParams.get("code") ?? "").toUpperCase();
        const body = await request.json().catch(() => null) as { membershipId?: string; scope?: string } | null;
        const identities = await resolveLobbyIdentities(this.env.DB, request);
        const identity = identities.primary;
        if(body?.scope!==undefined)return matchRoomJson({error:"Lobby identity is determined by authentication."},400);
        if (!identity || typeof body?.membershipId !== "string" || !/^[A-Z2-9]{6}$/.test(code)) return matchRoomJson({ error: "Verified membership required." }, 403);
        const membership = await createLobbySessionService(this.env.DB).activeMembership(identity);
        if (membership?.id !== body.membershipId) return matchRoomJson({ error: "Membership changed." }, 409);
        const accepted = await requestManagedDeparture(this.env.DB, { code, membershipId: membership.id, reason: "left", identity });
        if (!accepted) return matchRoomJson({ error: "Departure pending or series changed." }, 409);
        const result = await reconcileManagedSeries(this.env.DB, code);
        if (result) await this.publish(result);
        return matchRoomJson({ accepted: true });
      });
    }

    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("WebSocket required", { status: 426 });
    return this.withSessionMutation(async () => {
    const code = String(url.searchParams.get("code") ?? "").toUpperCase();
    const playerId = String(url.searchParams.get("playerId") ?? "");
    const controllerId = String(url.searchParams.get("controllerId") ?? "");
    const protocols = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((value) => value.trim());
    const capability = protocols.find((value) => value.startsWith("cap."))?.slice(4) ?? "";
    if (!validMatchControllerId(controllerId)) return new Response("Forbidden", { status: 403 });
    const authenticationHeaders = new Headers(request.headers);
    authenticationHeaders.set(MATCH_CAPABILITY_HEADER, capability);
    authenticationHeaders.set(MATCH_CONTROLLER_HEADER, controllerId);
    const seat = await authenticateMatchSeat(
      this.env.DB,
      new Request(request.url, { headers: authenticationHeaders }),
      code,
      playerId,
    );
    if (!seat) return new Response("Forbidden", { status: 403 });
    const identity = (await resolveLobbyIdentities(this.env.DB, request)).primary;
    if (!identity || !await managedIdentityOwnsSeat(this.env.DB,code,playerId,identity)) {
      return new Response("Forbidden", { status: 403 });
    }

    for (const existing of this.state.getWebSockets(playerId)) {
      const attachment = existing.deserializeAttachment?.() as MatchSocketAttachment | undefined;
      if (attachment && attachment.capabilityVersion > seat.capability_version) continue;
      try { existing.close(SESSION_REPLACED_CLOSE_CODE, SESSION_REPLACED_REASON); } catch {}
    }

    const sessionProof=await lobbySocketSessionProof(request,identity);
    if(!sessionProof)return new Response("Session authentication required", {status:403});
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const connectionId=crypto.randomUUID();
    server.serializeAttachment?.({
      playerId,
      identity,
      sessionProof,
      origin:new URL(request.url).origin,
      capabilityVersion: seat.capability_version,
      controllerId,
      connectionId,
    } satisfies MatchSocketAttachment);
    this.state.acceptWebSocket(server, [playerId]);
    // Explicit capability negotiation allows new clients to use HTTP
    // immediately when they connect to an older Worker during a rollout.
    server.send(JSON.stringify({type:"capabilities",commands:true,patches:true,heartbeat:true}));
    await this.env.DB.prepare(
      "INSERT INTO match_presence (code, player_id, last_seen, connected) VALUES (?, ?, ?, 1) ON CONFLICT(code, player_id) DO UPDATE SET last_seen = excluded.last_seen, connected = 1",
    ).bind(code, playerId, Date.now()).run();
    let snapshot = await this.state.storage.get<MatchState>("snapshot");
    if (!snapshot) {
      const row = await this.env.DB.prepare("SELECT state_json FROM matches WHERE code = ?").bind(code).first<{ state_json: string }>();
      if (row?.state_json) {
        snapshot = JSON.parse(row.state_json) as MatchState;
        await this.state.storage.put("snapshot", snapshot);
      }
    }
    if (snapshot) {
      try {
        const projected=projectMatchForPlayer(snapshot,playerId);
        server.send(JSON.stringify({type:"state",state:projected}));
        this.delivered.set(connectionId,{matchId:snapshot.id,version:snapshot.version,state:projected});
      } catch (error) {
        console.error(JSON.stringify({
          event: "match_socket_initial_publish_failed",
          code,
          playerId,
          message: error instanceof Error ? error.message : String(error),
        }));
        try { server.close(1011, "Transport failure"); } catch {}
      }
      await this.state.storage.setAlarm(nextMatchAlarmAt(snapshot));
    }
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "sec-websocket-protocol": "bbp-match-v1" },
    } as ResponseInit & { webSocket: WebSocket });
    });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if(typeof message!=="string")return;
    if(message==="ping"){
      if(socket.readyState===WebSocket.OPEN)try{socket.send(JSON.stringify({type:"pong"}));}catch{}
      return;
    }
    const command = parseMatchCommandFrame(message);
    if (!command) return;
    const enqueuedAt = performance.now();
    await this.withSessionMutation(async () => {
      const queueMs = performance.now() - enqueuedAt;
      const authStartedAt = performance.now();
      const attachment = socket.deserializeAttachment?.() as MatchSocketAttachment | undefined;
      if (!attachment || socket.readyState !== WebSocket.OPEN) return;
      const stored = await this.state.storage.get<MatchState>("snapshot");
      if (!stored || !stored.players.some(player => player.id === attachment.playerId)) return;
      // A stale or rotated socket must not authorize further commands.
      const seat = attachment.identity && await loadAuthorizedMatchSocketSeat(
        this.env.DB,stored.code,attachment.playerId,attachment.identity,attachment.sessionProof,
      );
      if (!seat || seat.capability_version !== attachment.capabilityVersion || seat.controller_id !== attachment.controllerId) {
        try{socket.close(SESSION_REPLACED_CLOSE_CODE,SESSION_REPLACED_REASON);}catch{}
        return;
      }
      if(command.type==="sync"){
        const projected=projectMatchForPlayer(stored,attachment.playerId);
        socket.send(JSON.stringify({type:"state",state:projected}));
        this.delivered.set(attachment.connectionId,{matchId:stored.id,version:stored.version,state:projected});
        return;
      }
      const authMs = performance.now() - authStartedAt;
      const started = performance.now();
      const origin = attachment.origin;
      const url = new URL("/api/game",origin).toString();
      const headers = new Headers({"content-type":"application/json","origin":origin});
      markInternalMatchRequest(headers,url);
      markInternalMatchSocketSeat(headers,attachment.playerId);
      markInternalCompactMatchReceipt(headers);
      const internal = new Request(url, {method:"POST",headers,body:JSON.stringify({
        action:command.action,code:stored.code,playerId:attachment.playerId,commandId:command.requestId,
        expectedVersion:command.expectedVersion,payload:command.payload,
      })});
      const context: ExecutionContext = {waitUntil:p=>this.state.waitUntil(p),passThroughOnException:()=>undefined};
      let committed: {state:MatchState;events:readonly GameEvent[]} | undefined;
      try {
        const response = await withMatchPublication((match,events)=>{committed={state:match,events};},()=>
          runWithExecutionContext(context,()=>executeGamePost(internal)));
        const handlerMs = performance.now() - started;
        const publishStartedAt = performance.now();
        if(committed)await this.publish(committed.state,committed.events);
        else if(response.ok){
          const version=response.headers.get("x-bbp-duplicate-version");
          if(version!==null)await this.reconcileCommittedVersion(stored.code,Number(version));
        }
        const publishMs = performance.now() - publishStartedAt;
        const receiptStartedAt = performance.now();
        const result = await response.json().catch(()=>({error:"Unable to process match command."})) as Record<string,unknown>;
        // Successful publication has reached the client through state/patch.
        // Do not return an additional full snapshot in the command receipt.
        const details = response.ok ? {...result,state:undefined,statePatch:undefined} : result;
        const phases = {
          queueMs: Math.round(queueMs),
          authMs: Math.round(authMs),
          handlerMs: Math.round(handlerMs),
          publishMs: Math.round(publishMs),
          receiptMs: Math.round(performance.now() - receiptStartedAt),
        };
        const durationMs = Math.round(performance.now() - enqueuedAt);
        console.info(JSON.stringify({event:"match_realtime_latency",action:command.action,status:response.status,durationMs,...phases}));
        if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({
          type:"command.result",requestId:command.requestId,status:response.status,
          durationMs,phases,...details,
        }));
      } catch(error) {
        console.error("Match socket action failed",String(error));
        if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({
          type:"command.result",requestId:command.requestId,status:503,error:"Match action could not be completed. Retry.",
        }));
      }
    });
  }

  async webSocketClose(socket: WebSocket) {
    const closed=socket.deserializeAttachment?.() as MatchSocketAttachment|undefined;
    if(closed?.connectionId)this.delivered.delete(closed.connectionId);
    await this.withSessionMutation(async () => {
    const attachment = socket.deserializeAttachment?.() as MatchSocketAttachment | undefined;
    const snapshot = await this.state.storage.get<MatchState>("snapshot");
    if (attachment?.playerId && snapshot?.code) {
      const replacement = this.state.getWebSockets(attachment.playerId).some((candidate) => {
        if (candidate === socket) return false;
        const candidateAttachment = candidate.deserializeAttachment?.() as MatchSocketAttachment | undefined;
        return candidateAttachment?.capabilityVersion === attachment.capabilityVersion
          && candidateAttachment.controllerId === attachment.controllerId;
      });
      if (replacement) return;
      const seat = await loadMatchSeatCredential(this.env.DB, snapshot.code, attachment.playerId);
      if (!seat
        || seat.capability_version !== attachment.capabilityVersion
        || seat.controller_id !== attachment.controllerId) return;
      await this.env.DB.prepare("UPDATE match_presence SET connected = 0, last_seen = ? WHERE code = ? AND player_id = ?")
        .bind(Date.now(), snapshot.code, attachment.playerId).run();
      await this.state.storage.setAlarm(Math.min(nextMatchAlarmAt(snapshot), Date.now() + MATCH_RECONNECT_GRACE_MS));
    }
    });
  }
  async webSocketError(socket: WebSocket) { await this.webSocketClose(socket); }

  async alarm() {
    return this.withSessionMutation(async () => {
    const stored = await this.state.storage.get<MatchState>("snapshot");
    if (!stored) return;
    const now = Date.now();
    const managed = await managedSeriesForCode(this.env.DB, stored.code);
    if (!managed || managed.status === "completed") return;
    const managedResult = await reconcileManagedSeries(this.env.DB, stored.code, now);
    if (managedResult) { await this.publish(managedResult); return; }
    const row = await this.env.DB.prepare("SELECT state_json FROM matches WHERE code = ?").bind(stored.code).first<{ state_json: string }>();
    const snapshot = normalizeEngineState(normalizeMatchState(row ? JSON.parse(row.state_json) as MatchState : stored));
    await hydrateManagedPresence(this.env.DB, snapshot, now);
    if (["lobby", "result"].includes(snapshot.phase)) {
      if (!this.state.getWebSockets().length) await this.state.storage.deleteAll();
      else await this.state.storage.setAlarm(nextMatchAlarmAt(snapshot, now));
      return;
    }

    const runCommand = async (state: EngineBackedMatchState, actorId: string | "system", command: GameCommand, suffix: string) => {
      const commandId = `alarm:${state.id}:${state.version}:${suffix}`;
      const envelope: CommandEnvelope = {
        commandId,
        gameId: state.id,
        actorId,
        expectedVersion: state.version,
        issuedAt: now,
        randomSeed: alarmSeed(),
        requestHash: await sha256(`${commandId}:${JSON.stringify(command)}`),
        command,
      };
      return reduceMatch(state, envelope);
    };

    let transition = await runCommand(snapshot, "system", { type: "RESOLVE_DEADLINE" }, "deadline");
    if (!transition.changed) {
      const disconnected = managed ? snapshot.players.filter(player => !player.connected).sort((a,b) => a.lastSeen - b.lastSeen)[0] : undefined;
      const presence = managed ? (disconnected ? { player_id: disconnected.id, last_seen: disconnected.lastSeen } : null)
        : await this.env.DB.prepare(
          "SELECT player_id, last_seen FROM match_presence WHERE code = ? AND connected = 0 ORDER BY last_seen ASC LIMIT 1",
        ).bind(snapshot.code).first<{ player_id: string; last_seen: number }>();
      if (presence && now - Number(presence.last_seen) >= MATCH_RECONNECT_GRACE_MS) {
        transition = await runCommand(snapshot, presence.player_id, { type: "CONCEDE", reason: "disconnect" }, `disconnect:${presence.player_id}`);
      }
    }

    if (transition.changed && transition.receipt) {
      const saved = await persistTransition(this.env.DB, {
        code: snapshot.code,
        next: transition.state,
        previous: snapshot,
        expectedVersion: snapshot.version,
        events: transition.events,
        receipt: transition.receipt,
      });
      if (saved) {
        this.state.waitUntil(archiveCompletedMatch(this.env.DB, transition.state).catch((error) => {
          console.error(JSON.stringify({
            event: "match_replay_archive_failed",
            code: transition.state.code,
            replayId: transition.state.id,
            message: error instanceof Error ? error.message : String(error),
          }));
          return false;
        }));
        await this.publish(transition.state);
        return;
      }
      const row = await this.env.DB.prepare("SELECT state_json FROM matches WHERE code = ?")
        .bind(snapshot.code).first<{ state_json: string }>();
      if (row?.state_json) await this.publish(normalizeMatchState(JSON.parse(row.state_json) as MatchState));
      return;
    }

    await this.state.storage.setAlarm(Math.max(now + 30_000, nextMatchAlarmAt(snapshot, now)));
    });
  }
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}


function withCacheHeaders(response: Response, cacheControl: string) {
  const headers = new Headers(response.headers);
  headers.set("cache-control", cacheControl);
  headers.set("cdn-cache-control", cacheControl);
  return withSecurityHeaders(new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  }));
}

function isFingerprintedAsset(pathname: string, searchParams?: URLSearchParams) {
  return /(?:^|[._-])[a-f0-9]{8,}(?:[._-]|$)/i.test(pathname)
    || /^[a-f0-9]{8}$/i.test(searchParams?.get("v") ?? "");
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Redirect legacy browser visits without interrupting existing API or WebSocket clients.
    const incomingUrl = new URL(request.url);
    if (
      incomingUrl.hostname === "bakugan-battle-planet-online.uncover250.workers.dev"
      && (request.method === "GET" || request.method === "HEAD")
      && request.headers.get("upgrade")?.toLowerCase() !== "websocket"
      && !incomingUrl.pathname.startsWith("/api/")
      && incomingUrl.pathname !== "/api"
    ) {
      incomingUrl.protocol = "https:";
      incomingUrl.host = "battleplanet.eu";
      return Response.redirect(incomingUrl.toString(), 308);
    }

    const sanitizedHeaders = new Headers(request.headers);
    stripInternalMatchHeaders(sanitizedHeaders);
    sanitizedHeaders.delete(FORWARDED_MATCH_URL_HEADER);
    const sanitizedRequest = new Request(request, { headers: sanitizedHeaders });
    const url = new URL(sanitizedRequest.url);

    if (url.pathname === "/api/admin/music" && sanitizedRequest.method === "PUT") {
      const correlationId = sanitizedRequest.headers.get("x-correlation-id") ?? crypto.randomUUID();
      try {
        assertSameOrigin(sanitizedRequest);
        const administrator = await getSessionUserFromDatabase(sanitizedRequest, env.DB);
        if (!administrator) throw new AuthorizationError("Administrator access is required.");
        if (!administrator.roles.includes("administrator")) {
          throw new AuthorizationError("Administrator access is required.");
        }
        const uploadId = String(url.searchParams.get("upload") ?? "");
        if (!uploadId) throw new ValidationError("Music upload ID is required.");
        const contentLength = Number(sanitizedRequest.headers.get("content-length"));
        if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > MAX_MUSIC_TRACK_BYTES) {
          throw new ValidationError("Music upload size is invalid.");
        }
        if (!sanitizedRequest.body) throw new ValidationError("Music upload body is required.");
        const result = await storeMusicUploadObject(
          env.DB,
          env.MUSIC_BUCKET,
          uploadId,
          sanitizedRequest.body,
          contentLength,
          administrator.id,
        );
        return withSecurityHeaders(Response.json(
          { ...result, correlationId },
          { headers: { "cache-control": "no-store" } },
        ));
      } catch (error) {
        return withSecurityHeaders(serverErrorResponse(
          error,
          correlationId,
          "Music upload could not be stored.",
          { route: "/api/admin/music", method: "PUT", fastPath: true },
        ));
      }
    }

    if (url.pathname === "/api/game" && sanitizedRequest.method === "POST") {
      const body = await sanitizedRequest.clone().json().catch(() => null) as { action?: string; code?: string } | null;
      const code = String(body?.code ?? "").toUpperCase();
      if (body?.action !== "create" && /^[A-Z2-9]{6}$/.test(code)) {
        const headers = new Headers(sanitizedRequest.headers);
        headers.set(FORWARDED_MATCH_URL_HEADER, sanitizedRequest.url);
        return env.MATCHES.getByName(code).fetch(new Request(`https://match.internal/action?code=${code}`, {
          method: "POST",
          headers,
          body: sanitizedRequest.body,
          duplex: "half",
        } as RequestInit & { duplex: "half" }));
      }
    }

    if (url.pathname === "/api/game/socket") {
      const code = String(url.searchParams.get("code") ?? "").toUpperCase();
      if (!/^[A-Z2-9]{6}$/.test(code)) return new Response("Invalid room code", { status: 400 });
      return env.MATCHES.getByName(code).fetch(sanitizedRequest);
    }


    if (url.pathname === "/api/lobby/socket") {
      if(sanitizedRequest.headers.get("upgrade")?.toLowerCase()!=="websocket")return new Response("WebSocket required",{status:426});
      try{assertSameOrigin(sanitizedRequest);}catch{return new Response("Forbidden",{status:403});}
      const lobbyId=url.searchParams.get("lobbyId")??"",membershipId=url.searchParams.get("membershipId")??"";
      const identities=await resolveLobbyIdentities(env.DB,sanitizedRequest);
      const identity=identities.primary;
      if(!identity)return new Response("Lobby identity required",{status:401});
      const service=createLobbySessionService(env.DB);
      const member=await service.activeMembership(identity);
      if(!member||member.lobbyId!==lobbyId||member.id!==membershipId||!await service.read(identity,false))return new Response("Active lobby membership required",{status:403});
      // Restore presence before peers receive the socket's reconnect invalidation.
      if(!await service.heartbeat(identity,member.id))return new Response("Membership expired",{status:403});
      const proof=await lobbySocketSessionProof(sanitizedRequest,identity);
      if(!proof||!await lobbySocketSessionActive(env.DB,identity,proof))return new Response("Invalid lobby session",{status:403});
      const headers=new Headers({"upgrade":"websocket","sec-websocket-protocol":sanitizedRequest.headers.get("sec-websocket-protocol")??"",
        "x-bbp-lobby-identity":JSON.stringify(identity),"x-bbp-lobby-membership":member.id,
        "x-bbp-lobby-id":member.lobbyId,"x-bbp-lobby-proof":proof});
      return env.LOBBY_ROOMS.getByName(member.lobbyId).fetch(new Request("https://lobby.internal/socket",{headers}));
    }

    if (url.pathname === "/api/social/socket") {
      if (sanitizedRequest.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return new Response("WebSocket required", { status: 426 });
      }
      const user = await getSessionUserFromDatabase(sanitizedRequest, env.DB);
      if (!user) return new Response("Sign in required", { status: 401 });
      const account = await loadSocialAccount(env.DB, user.id);
      if (!account) return new Response("Account unavailable", { status: 404 });
      const shard = socialPresenceShard(user.id);
      const headers = new Headers(sanitizedRequest.headers);
      const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(account))));
      headers.set("x-bbp-social-account", encoded);
      const internalRequest = new Request(`https://social.internal/socket?userId=${encodeURIComponent(user.id)}`, {
        method: sanitizedRequest.method,
        headers,
      });
      return env.SOCIAL_PRESENCE.getByName(shard).fetch(internalRequest);
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      const optimized = await handleImageOptimization(sanitizedRequest, {
        fetchAsset: (path) => {
          const assetUrl = new URL(path, sanitizedRequest.url);
          assetUrl.pathname = canonicalAssetPath(assetUrl.pathname);
          return env.ASSETS.fetch(new Request(assetUrl));
        },
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
      return withSecurityHeaders(optimized);
    }

    if (
      sanitizedRequest.method === "GET"
      && (url.pathname.startsWith("/assets/") || url.pathname === "/favicon.svg" || url.pathname === "/sw.js")
    ) {
      const canonical = canonicalAssetPath(url.pathname);
      const assetUrl = new URL(url);
      assetUrl.pathname = canonical;
      const asset = await env.ASSETS.fetch(canonical === url.pathname ? sanitizedRequest : new Request(assetUrl, sanitizedRequest));
      if (asset.status !== 404) {
        const immutable = isFingerprintedAsset(url.pathname, url.searchParams) && url.pathname !== "/sw.js";
        const artwork = /^\/assets\/(?:cards|cores|bakucores)\//.test(url.pathname);
        return withCacheHeaders(
          asset,
          immutable
            ? "public, max-age=31536000, immutable"
            : artwork
              ? "public, max-age=604800, stale-while-revalidate=2592000"
              : url.pathname === "/sw.js"
                ? "no-cache, max-age=0, must-revalidate"
                : "public, max-age=86400, stale-while-revalidate=604800",
        );
      }
    }

    const response = await runWithExecutionContext(
      ctx,
      () => withInvitationNotificationContext(ctx,()=>handler.fetch(sanitizedRequest, env, ctx)),
    );
    const contentType = response.headers.get("content-type") ?? "";
    if (sanitizedRequest.method === "GET" && (contentType.includes("text/html") || contentType.includes("text/x-component"))) {
      return withCacheHeaders(response, "no-cache, max-age=0, must-revalidate");
    }
    return withSecurityHeaders(response);
  },
  async scheduled(controller: ScheduledController, env: Env) {
    if (controller.cron === "* * * * *") {
      await createLobbySessionService(env.DB).expire();
      for (const code of await managedSeriesMaintenanceCodes(env.DB)) {
        try {
          const response = await env.MATCHES.getByName(code).fetch(`https://match.internal/lobby-maintenance?code=${code}`, { method: "POST" });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (error) { console.error("Managed series maintenance failed", code, String(error)); }
      }
      return;
    }
    await runScheduled(controller, env);
  },
};

async function runScheduled(_controller: ScheduledController, env: Env) {
  const cutoff = Date.now();
  const preserveManaged = " AND code NOT IN (SELECT match_code FROM lobby_series_bindings WHERE status = 'active')";
  const preserveReplay = " AND code NOT IN (SELECT match_code FROM match_replays WHERE json_extract(archive_json, '$.kind') = 'pending-engine-history')";
  const preserveUnfinished = " AND code NOT IN (SELECT code FROM lobby_legacy_room_inventory WHERE status<>'completed')";
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS rum_events (id TEXT PRIMARY KEY, route TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, device TEXT NOT NULL, created_at INTEGER NOT NULL)"),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(cutoff),
    env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(cutoff - 86_400_000),
    env.DB.prepare("DELETE FROM rum_events WHERE created_at < ?").bind(cutoff - 7_776_000_000),
    env.DB.prepare("DELETE FROM match_snapshots WHERE created_at < ?" + preserveManaged + preserveUnfinished + preserveReplay).bind(cutoff - 2_592_000_000),
    env.DB.prepare("DELETE FROM match_presence WHERE code IN (SELECT code FROM matches WHERE updated_at < ?" + preserveManaged + preserveUnfinished + preserveReplay + ")").bind(cutoff - 2_592_000_000),
    env.DB.prepare("DELETE FROM matches WHERE updated_at < ?" + preserveManaged + preserveUnfinished + preserveReplay).bind(cutoff - 2_592_000_000),
    env.DB.prepare("DELETE FROM match_replays WHERE NOT EXISTS (SELECT 1 FROM match_replay_participants WHERE match_replay_participants.replay_id = match_replays.replay_id)"),
    env.DB.prepare("UPDATE lobby_invitations SET status = 'expired', responded_at = ? WHERE status = 'pending' AND expires_at <= ?").bind(cutoff, cutoff),
    env.DB.prepare("DELETE FROM lobby_invitations WHERE status <> 'pending' AND COALESCE(responded_at, expires_at) < ?").bind(cutoff - 2_592_000_000),
  ]);
}

export default worker;

