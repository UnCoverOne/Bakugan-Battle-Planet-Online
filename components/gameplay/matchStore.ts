"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { MatchState } from "../../lib/game";
import type {PublicGameEvent} from "../../lib/engine/projection";
import { isCompletedSeriesResult } from "../../lib/match-result-navigation";
import { MATCH_SESSION_REPLACED_EVENT } from "../../lib/match-state-events";
import { applyCompactMatchPatch, type MatchCommandFrame, type CompactMatchPatchOperation } from "../../lib/match-realtime-protocol";
import { confirmsAcknowledgedState, confirmsCommandPublication } from "../../lib/match-command-confirmation";
import {observeRollWitnesses,type RollWitness} from "../../lib/rollIdentity";

// Hydration depends on the rules catalogue. Only an accepted lobby claim
// can create a session, so load it at that boundary, before any publication.
type Normalizer = typeof import("../../lib/engine/match-snapshot").normalizeMatchState;
let normalizeSnapshot: Normalizer | undefined;

export async function prepareMatchStore() {
  normalizeSnapshot ??= (await import("../../lib/engine/match-snapshot")).normalizeMatchState;
}

function normalizeMatchState(input:MatchState) {
  if(!normalizeSnapshot) throw Error("Session has not been prepared.");
  return normalizeSnapshot(input);
}


export const MATCH_KEY = "bbp-active-match-v1";
export const PREVIOUS_MATCH_KEY = "bbp-previous-match-v2";
export const ROUTE_KEY = "bbp-route-v1";
export const SETTINGS_KEY = "bbp-settings";
export const ONLINE_KEY = "bbp-active-match-online-v1";
export const PLAYER_KEY = "bbp-player-id";
export const CAPABILITY_KEY = "bbp-match-capability-v2";
export const CONTROLLER_KEY = "bbp-match-controller-v1";

export type MatchClientSettings = Record<string, unknown> & {
  automaticDraw?: boolean;
  automaticPass?: boolean;
  gameSoundsEnabled?: boolean;
  gameSoundVolume?: number;
  uiSoundsEnabled?: boolean;
  uiSoundVolume?: number;
  musicEnabled?: boolean;
  musicVolume?: number;
  masterVolume?: number;
  logDetail?: string;
  cardScale?: number;
  textScale?: number;
  reducedMotion?: boolean;
  highContrast?: boolean;
};

export type MatchStoreSnapshot = {
  route: string;
  online: boolean;
  playerId?: string;
  capability?: string;
  controllerId?: string;
  settings: MatchClientSettings;
  match: MatchState | null;
};

export type MatchStoreBootstrap = Partial<Omit<MatchStoreSnapshot, "match">> & {
  match?: MatchState | null;
};

const EMPTY: MatchStoreSnapshot = {
  route: "entry",
  online: false,
  settings: {},
  match: null,
};

function parse<T>(value: string | null, fallback: T): T {
  if (value == null) return fallback;
  try { return JSON.parse(value) as T; }
  catch { return fallback; }
}

function readStorage(storage: Storage, key: string) {
  try { return storage.getItem(key); }
  catch { return null; }
}

function writeStorage(storage: Storage, key: string, value: unknown) {
  try {
    if (value == null || value === "") storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function gameplayRouteForPathname(pathname: string) {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/play/match" || normalized.startsWith("/play/match/")) return "match";
  if (normalized === "/play/lobby" || normalized.startsWith("/play/lobby/")) return "lobby";
  if (normalized === "/play/result" || normalized.startsWith("/play/result/")) return "result";
  if (normalized === "/play" || normalized.startsWith("/play/")) return "play";
  return null;
}

function readPersistedMatchStore(): MatchStoreSnapshot {
  if (typeof window === "undefined") return EMPTY;
  const routeFromLocation = gameplayRouteForPathname(window.location.pathname);
  const settings = parse<MatchClientSettings>(readStorage(localStorage, SETTINGS_KEY), {});
  // Managed series are recovered from the server, not from shared browser storage.
  return {
    route: routeFromLocation ?? parse(readStorage(localStorage, ROUTE_KEY), "entry"),
    online: false,
    settings,
    match: null,
  };
}

let snapshot = EMPTY;
let initialized = false;
let preferencesPrimed = false;
const listeners = new Set<() => void>();

function snapshotsMatch(left: MatchStoreSnapshot, right: MatchStoreSnapshot) {
  return left.route === right.route
    && left.online === right.online
    && left.playerId === right.playerId
    && left.capability === right.capability
    && left.controllerId === right.controllerId
    && left.match?.id === right.match?.id
    && left.match?.version === right.match?.version
    && JSON.stringify(left.settings) === JSON.stringify(right.settings);
}

function notify() {
  for (const listener of listeners) listener();
}

function refresh() {
  if (typeof window === "undefined") return;
  const persisted = readPersistedMatchStore();
  const next={...snapshot,route:persisted.route,settings:preferencesPrimed?snapshot.settings:persisted.settings};
  if(snapshotsMatch(snapshot,next))return;
  snapshot=next;notify();
}

function initialize() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  snapshot = readPersistedMatchStore();
  window.addEventListener("storage", event=>{if(event.key===SETTINGS_KEY)refresh();});
}

function subscribe(listener: () => void) {
  initialize();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  initialize();
  return snapshot;
}

export function readMatchStore(): MatchStoreSnapshot {
  return getSnapshot();
}

function shallowSelectorEqual(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const leftPrototype = Object.getPrototypeOf(left);
  const rightPrototype = Object.getPrototypeOf(right);
  const supported = leftPrototype === Object.prototype || leftPrototype === Array.prototype;
  if (!supported || leftPrototype !== rightPrototype) return false;
  const leftKeys = Object.keys(left as object);
  const rightKeys = Object.keys(right as object);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key) => Object.is(
      (left as Record<string, unknown>)[key],
      (right as Record<string, unknown>)[key],
    ));
}

export function useMatchSelector<T>(
  selector: (state: MatchStoreSnapshot) => T,
  equality: (left: T, right: T) => boolean = shallowSelectorEqual,
) {
  const selectorRef = useRef(selector);
  const equalityRef = useRef(equality);
  const selectedRef = useRef<{ ready: boolean; value: T }>({ ready: false, value: undefined as T });
  selectorRef.current = selector;
  equalityRef.current = equality;

  const selectedSnapshot = useCallback(() => {
    const next = selectorRef.current(getSnapshot());
    const previous = selectedRef.current;
    if (previous.ready && equalityRef.current(previous.value, next)) return previous.value;
    selectedRef.current = { ready: true, value: next };
    return next;
  }, []);
  const serverSnapshot = useCallback(() => selectorRef.current(EMPTY), []);
  return useSyncExternalStore(subscribe, selectedSnapshot, serverSnapshot);
}

export function primeMatchStore(next: MatchStoreBootstrap) {
  if (typeof window === "undefined") return EMPTY;
  initialize();

  let primedMatch = snapshot.match;
  let acceptedMatch = false;
  if (next.match !== undefined) {
    const candidate = next.match ? normalizeMatchState(next.match) : null;
    acceptedMatch = candidate == null
      || snapshot.match == null
      || snapshot.match.id !== candidate.id
      || candidate.version >= snapshot.match.version;
    if (acceptedMatch) primedMatch = candidate;
  }

  if (next.settings !== undefined) preferencesPrimed = true;
  const primed: MatchStoreSnapshot = {
    route: next.route ?? gameplayRouteForPathname(window.location.pathname) ?? snapshot.route,
    online: next.online ?? snapshot.online,
    playerId: next.playerId ?? snapshot.playerId,
    capability: next.capability ?? snapshot.capability,
    controllerId: next.controllerId ?? snapshot.controllerId,
    settings: next.settings ?? snapshot.settings,
    match: primedMatch,
  };

  if (next.route !== undefined) writeStorage(localStorage, ROUTE_KEY, primed.route);
  if (acceptedMatch && (primedMatch?.id!==snapshot.match?.id || primed.playerId!==snapshot.playerId || primed.controllerId!==snapshot.controllerId)) { previousMatch=null; presentationPublication=null; clearRollPublications(); runtimeGeneration++; stopTransport(); }

  if (!snapshotsMatch(snapshot, primed)) {
    snapshot = primed;
    notify();
  }
  return snapshot;
}

let previousMatch:MatchState|null=null;
const NO_PRESENTATION_EVENTS:readonly PublicGameEvent[]=[];
let presentationPublication:{matchId:string;version:number;playerId?:string;events:readonly PublicGameEvent[];observedAt:number;rollWitnesses:readonly RollWitness[]}|null=null;
// Record only transitions observed by this client; server snapshots used to
// bootstrap/reconnect must never generate synthetic celebrations.
const rollPublications:RollWitness[]=[];
function clearRollPublications(){rollPublications.length=0;}
/** Consume roll evidence after React has committed the observation, not during
 * render. Retain a short history so batched WebSocket/command publications do
 * not lose the roll that occurred in an intermediate version. */
export function acknowledgeRollPublications(matchId:string,gameNumber:number,throughVersion:number){
  for(let i=rollPublications.length-1;i>=0;i--){const roll=rollPublications[i];if(roll.matchId===matchId&&roll.gameNumber===gameNumber&&roll.version<=throughVersion)rollPublications.splice(i,1);}
}

/** Only events paired with the currently published, already projected state. */
export function readPresentationPublication(match:MatchState|null,playerId?:string){
  return match&&presentationPublication?.matchId===match.id&&presentationPublication.version===match.version&&presentationPublication.playerId===playerId?presentationPublication:null;
}
let runtimeGeneration=0;
export function matchRuntimeGeneration(){return runtimeGeneration;}
/** Invalidate all in-flight gameplay work and discard sensitive runtime state synchronously. */
export function resetMatchRuntime(){
  runtimeGeneration++;stopTransport();previousMatch=null;presentationPublication=null;clearRollPublications();
  snapshot={...snapshot,online:false,playerId:undefined,capability:undefined,controllerId:undefined,match:null};
  if(typeof window!=="undefined"){
    for(const key of [MATCH_KEY,PREVIOUS_MATCH_KEY,ONLINE_KEY,PLAYER_KEY,CAPABILITY_KEY,CONTROLLER_KEY]){
      try{localStorage.removeItem(key);sessionStorage.removeItem(key);}catch{}
    }
  }
  notify();
}
/** Mark the result route; durable terminal summaries are written by the lobby service. */
export function finalizeCompletedMatchExit() {
  initialize();
  if (!isCompletedSeriesResult(snapshot.match)) return false;
  writeStorage(localStorage, ROUTE_KEY, "result");
  snapshot = { ...snapshot, route: "result" };
  notify();
  return true;
}

export function publishMatch(next: MatchState, rememberPrevious = true, events:readonly PublicGameEvent[]=NO_PRESENTATION_EVENTS) {
  initialize();
  const current = snapshot.match;
  if (!current || current.id !== next.id || next.version <= current.version) return false;
  const normalized = normalizeMatchState(next);
  const witnessed=observeRollWitnesses(current,normalized,rollPublications,events);
  rollPublications.splice(0,rollPublications.length,...witnessed);
  presentationPublication={matchId:normalized.id,version:normalized.version,playerId:snapshot.playerId,events:Array.isArray(events)?events:NO_PRESENTATION_EVENTS,observedAt:Date.now(),rollWitnesses:[...rollPublications]};
  snapshot = { ...snapshot, match: normalized };
  notify();
  if(rememberPrevious)previousMatch=current;
  return true;
}

export function publishRoute(route: string) {
  localStorage.setItem(ROUTE_KEY, JSON.stringify(route));
  refresh();
}

export function localUndoSnapshot() {
  return previousMatch;
}

type SocketListeners = {
  open: EventListener;
  message: EventListener;
  close: EventListener;
  error: EventListener;
};

let transport: WebSocket | null = null;
let transportListeners: SocketListeners | null = null;
let transportIdentity = "";
let transportSupportsCommands = false;
let transportSupportsHeartbeat = false;
let heartbeatTimer = 0;
let heartbeatAwaitingSince = 0;
let transportGeneration = 0;
let intentionalClose = false;
let reconnectTimer = 0;
let pollTimer = 0;
let pollController: AbortController | null = null;
let reconnectAttempt = 0;
let pollFailureCount = 0;
let lastPollFailureLogAt = 0;
type CommandPhases = {queueMs:number;authMs:number;handlerMs:number;publishMs:number;receiptMs:number};
type CommandResult = { status:number; requestId?:string; state?:MatchState; events?:PublicGameEvent[]; error?:string; durationMs?:number; phases?:CommandPhases; newVersion?:number; confirmedByState?:boolean };
type PendingCommand = {resolve:(value:CommandResult)=>void;reject:(error:Error)=>void;timer:number;commandId:string;matchId:string;expectedVersion:number;acknowledgedVersion?:number};
const pendingCommands = new Map<string,PendingCommand>();

function completePendingCommand(pending:PendingCommand,result:CommandResult) {
  pendingCommands.delete(pending.commandId);
  window.clearTimeout(pending.timer);
  pending.resolve(result);
}
function confirmPublishedCommand(commandId:string|undefined,match:MatchState|null) {
  if(!commandId || !match)return;
  const pending=pendingCommands.get(commandId);
  if(!pending || !confirmsCommandPublication(pending,{commandId,matchId:match.id,version:match.version}))return;
  completePendingCommand(pending,{status:200,requestId:commandId,newVersion:match.version,confirmedByState:true});
}
function confirmAcknowledgedCommands(match:MatchState|null) {
  for(const pending of pendingCommands.values()) {
    if(!confirmsAcknowledgedState(pending,pending.acknowledgedVersion,match))continue;
    completePendingCommand(pending,{status:200,requestId:pending.commandId,newVersion:pending.acknowledgedVersion,confirmedByState:true});
  }
}
function acknowledgePendingCommand(result:CommandResult) {
  const pending=result.requestId && pendingCommands.get(result.requestId);
  if(!pending)return;
  if(result.status>=400) {
    completePendingCommand(pending,result);
    return;
  }
  // An acknowledgement is not proof that this client's view has caught up.
  // Wait for the committed state, using a full sync only if a frame was lost.
  pending.acknowledgedVersion=result.newVersion ?? pending.expectedVersion+1;
  if(confirmsAcknowledgedState(pending,pending.acknowledgedVersion,readMatchStore().match)) {
    completePendingCommand(pending,result);
  } else if(transport?.readyState===WebSocket.OPEN) {
    try{transport.send("sync");}catch{/* The same command ID will be retried over HTTP. */}
  }
}
function rejectPendingCommands(reason:string){
  for(const [id,pending] of pendingCommands){
    pendingCommands.delete(id);
    window.clearTimeout(pending.timer);
    pending.reject(new Error(reason));
  }
}


function clearHeartbeat() {
  if(heartbeatTimer)window.clearInterval(heartbeatTimer);
  heartbeatTimer=0;
  heartbeatAwaitingSince=0;
  transportSupportsHeartbeat=false;
}

function clearReconnectTimer() {
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  reconnectTimer = 0;
}

function clearPollTimer() {
  if (pollTimer) window.clearTimeout(pollTimer);
  pollTimer = 0;
}

function abortPoll() {
  pollController?.abort();
  pollController = null;
}

function detachSocketListeners(socket: WebSocket) {
  if (!transportListeners) return;
  socket.removeEventListener("open", transportListeners.open);
  socket.removeEventListener("message", transportListeners.message);
  socket.removeEventListener("close", transportListeners.close);
  socket.removeEventListener("error", transportListeners.error);
  transportListeners = null;
}

function closeSocketIntentionally() {
  clearHeartbeat();
  const socket = transport;
  transport = null;
  transportSupportsCommands = false;
  if (!socket) return;
  intentionalClose = true;
  detachSocketListeners(socket);
  try { socket.close(1000, "Transport replaced"); } catch {}
  intentionalClose = false;
}

function stopTransport() {
  transportGeneration += 1;
  clearReconnectTimer();
  clearPollTimer();
  abortPoll();
  rejectPendingCommands("Match connection changed.");
  closeSocketIntentionally();
  transportIdentity = "";
  transportSupportsCommands = false;
  reconnectAttempt = 0;
  pollFailureCount = 0;
}

function markSessionReplaced(reason = "Session replaced") {
  stopTransport();
  resetMatchRuntime();
  window.dispatchEvent(new CustomEvent(MATCH_SESSION_REPLACED_EVENT, {
    detail: { code: 4001, reason },
  }));
}

function transportEligible(state: MatchStoreSnapshot) {
  return Boolean(
    state.online
    && state.match
    && state.playerId
    && state.capability
    && state.controllerId
    && ["lobby", "match"].includes(state.route),
  );
}

export function matchCommandHeaders(state: MatchStoreSnapshot = readMatchStore()) {
  return {
    "content-type": "application/json",
    ...(state.capability ? { "x-match-capability": state.capability } : {}),
    ...(state.controllerId ? { "x-match-controller": state.controllerId } : {}),
  };
}

function pollDelay() {
  const base = document.hidden ? 12_000 : 2_500;
  return Math.min(30_000, base * Math.max(1, 2 ** Math.min(pollFailureCount, 3)));
}

function reportPollFailure(error: unknown) {
  const now = Date.now();
  if (now - lastPollFailureLogAt < 30_000) return;
  lastPollFailureLogAt = now;
  console.warn("Match polling failed; retrying with backoff.", error instanceof Error ? error.message : String(error));
}

async function pollOnce(state: MatchStoreSnapshot, generation: number) {
  if (generation !== transportGeneration || !transportEligible(state) || !state.match || !state.playerId) return;
  abortPoll();
  const controller = new AbortController();
  pollController = controller;
  let timedOut=false;
  const timeout=window.setTimeout(()=>{timedOut=true;controller.abort("Match polling timed out.");},12_000);
  try {
    const response = await fetch("/api/game", {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: matchCommandHeaders(state),
      body: JSON.stringify({ action: "get", code: state.match.code, playerId: state.playerId }),
    });
    const data = await response.json().catch(() => ({})) as { state?: MatchState; error?: string; events?:PublicGameEvent[] };
    if (generation !== transportGeneration || controller.signal.aborted) return;
    if (response.status === 401 || response.status === 403) {
      markSessionReplaced(data.error || "This match controller is no longer active.");
      return;
    }
    if (!response.ok) throw new Error(data.error || `Match polling returned HTTP ${response.status}.`);
    if (generation !== transportGeneration) return;
    if (data.state) publishMatch(data.state, false,data.events);
    pollFailureCount = 0;
  } catch (error) {
    if(generation!==transportGeneration || (controller.signal.aborted&&!timedOut))return;
    pollFailureCount += 1;
    reportPollFailure(error);
  } finally {
    window.clearTimeout(timeout);
    if (pollController === controller) pollController = null;
  }
}

function schedulePoll(generation: number, immediate = false) {
  if (generation !== transportGeneration || pollTimer) return;
  pollTimer = window.setTimeout(async () => {
    pollTimer = 0;
    await pollOnce(readMatchStore(), generation);
    if (generation === transportGeneration && !transport && transportEligible(readMatchStore())) {
      schedulePoll(generation);
    }
  }, immediate ? 0 : pollDelay());
}

function scheduleReconnect(generation: number) {
  if (generation !== transportGeneration || reconnectTimer || !transportEligible(readMatchStore())) return;
  const exponential = Math.min(30_000, 1_000 * (2 ** Math.min(reconnectAttempt, 5)));
  const jitter = Math.floor(Math.random() * Math.max(250, exponential * 0.3));
  reconnectAttempt += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = 0;
    connectTransport(readMatchStore(), generation);
  }, exponential + jitter);
}

function connectTransport(state: MatchStoreSnapshot, generation: number) {
  if (generation !== transportGeneration || !transportEligible(state) || !state.match || !state.playerId) return;
  closeSocketIntentionally();
  const url = new URL("/api/game/socket", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("code", state.match.code);
  url.searchParams.set("playerId", state.playerId);
  url.searchParams.set("controllerId", state.controllerId ?? "");

  try {
    const socket = new WebSocket(url, state.capability ? ["bbp-match-v1", `cap.${state.capability}`] : ["bbp-match-v1"]);
    transport = socket;
    let disconnected = false;
    const handleDisconnect = (event?: Event) => {
      if (disconnected || generation !== transportGeneration || intentionalClose) return;
      disconnected = true;
      clearHeartbeat();
      if (transport === socket) transport = null;
      transportSupportsCommands = false;
      rejectPendingCommands("Match connection interrupted.");
      detachSocketListeners(socket);
      try { socket.close(); } catch {}
      if (event instanceof CloseEvent && event.code === 4001) {
        markSessionReplaced(event.reason || "Session replaced");
        return;
      }
      schedulePoll(generation, true);
      scheduleReconnect(generation);
    };
    const listenersForSocket: SocketListeners = {
      open: (() => {
        if (generation !== transportGeneration) return handleDisconnect();
        reconnectAttempt = 0;
        pollFailureCount = 0;
        clearReconnectTimer();
        clearPollTimer();
        abortPoll();
        // Browser WebSockets do not expose protocol ping frames. Negotiate
        // an application heartbeat only when the server supports it, so mixed
        // deployments remain compatible with older Workers.
        clearHeartbeat();
        heartbeatTimer=window.setInterval(()=>{
          if(generation!==transportGeneration||socket.readyState!==WebSocket.OPEN)return;
          if(!transportSupportsHeartbeat||document.hidden){heartbeatAwaitingSince=0;return;}
          if(heartbeatAwaitingSince){
            if(performance.now()-heartbeatAwaitingSince>12_000)handleDisconnect();
            return;
          }
          heartbeatAwaitingSince=performance.now();
          try{socket.send("ping");}catch{handleDisconnect();}
        },15_000);
      }) as EventListener,
      message: ((event: MessageEvent) => {
        if (generation !== transportGeneration) return;
        try {
          const receivedAt=performance.now();
          const message = JSON.parse(String(event.data)) as { type?: string; commandId?:string; state?: MatchState; events?:PublicGameEvent[]; requestId?:string; status?:number; commands?:boolean; error?:string; durationMs?:number; baseVersion?:number; version?:number; patch?:CompactMatchPatchOperation[] };
          let stateApplied=false;
          if(message.type==="capabilities"){
            transportSupportsCommands=message.commands===true;
            transportSupportsHeartbeat=(message as {heartbeat?:boolean}).heartbeat===true;
          }
          if(message.type==="pong")heartbeatAwaitingSince=0;
          if(message.type==="command.result"&&message.requestId)acknowledgePendingCommand(message as CommandResult);
          if(message.type==="patch"&&message.patch&&typeof message.baseVersion==="number"&&typeof message.version==="number"){
            const current=readMatchStore().match;
            const next=current&&applyCompactMatchPatch(current,message.baseVersion,message.version,message.patch);
            if(next)stateApplied=publishMatch(next,false,message.events);
            else if(socket.readyState===WebSocket.OPEN)socket.send("sync");
          }
          if (message.state) stateApplied=publishMatch(message.state, false,message.events)||stateApplied;
          if(stateApplied){
            const applied=readMatchStore().match;
            confirmPublishedCommand(message.commandId,applied);
            confirmAcknowledgedCommands(applied);
            // Correlate both seats without recording private card or account data.
            const version=message.version??message.state?.version;
            const observation={
              commandId:message.commandId??null,
              version,
              frameType:message.type==="patch"?"patch":"snapshot",
              receivedAt,appliedAt:performance.now(),frameChars:String(event.data).length,
            };
            window.dispatchEvent(new CustomEvent("bbp-match-state-applied",{detail:observation}));
            // Two animation frames after store publication approximate visible
            // presentation; this is a paint proxy, not a browser paint timestamp.
            if(!document.hidden && typeof version==="number"){
              window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
                if(generation!==transportGeneration||readMatchStore().match?.version!==version)return;
                window.dispatchEvent(new CustomEvent("bbp-match-frame-ready",{detail:{
                  ...observation,frameReadyAt:performance.now(),
                }}));
              }));
            }
          }
        } catch { /* Ignore malformed transport frames. */ }
      }) as EventListener,
      close: handleDisconnect as EventListener,
      error: handleDisconnect as EventListener,
    };
    transportListeners = listenersForSocket;
    socket.addEventListener("open", listenersForSocket.open);
    socket.addEventListener("message", listenersForSocket.message);
    socket.addEventListener("close", listenersForSocket.close);
    socket.addEventListener("error", listenersForSocket.error);
  } catch (error) {
    reportPollFailure(error);
    schedulePoll(generation, true);
    scheduleReconnect(generation);
  }
}

function startTransport(state: MatchStoreSnapshot) {
  if (!transportEligible(state) || !state.match || !state.playerId) return stopTransport();
  const identity = `${state.match.code}:${state.playerId}:${state.capability ?? ""}:${state.controllerId ?? ""}`;
  if (transportIdentity === identity && (transport || reconnectTimer || pollTimer)) return;
  stopTransport();
  transportIdentity = identity;
  const generation = transportGeneration;
  connectTransport(state, generation);
}

export function useMatchTransport(enabled = true) {
  const identity = useMatchSelector((state) => `${state.online}:${state.route}:${state.match?.code ?? ""}:${state.playerId ?? ""}:${state.capability ?? ""}:${state.controllerId ?? ""}`);
  useEffect(() => {
    if (!enabled) return;
    startTransport(readMatchStore());
    return () => stopTransport();
  }, [identity, enabled]);
}

/**
 * Send a game command on the existing authenticated match socket. If delivery
 * or acknowledgement is interrupted, retry the same command ID over HTTP:
 * persistent receipts guarantee that an already committed action is not run twice.
 */
export async function sendMatchCommand(action: string, payload: Record<string,unknown>, state: MatchStoreSnapshot, expectedVersion: number) {
  const match=state.match;
  const playerId=state.playerId;
  if(!match||!playerId)throw new Error("No active game controller.");
  const commandId="cmd-"+crypto.randomUUID();
  const body={action,code:match.code,playerId,expectedVersion,payload,commandId};
  const started=performance.now();
  const identity=`${match.code}:${playerId}:${state.capability??""}:${state.controllerId??""}`;
  const frame=JSON.stringify({type:"command",requestId:commandId,action,expectedVersion,payload} satisfies MatchCommandFrame);
  const controllerIsCurrent=()=>{
    const current=readMatchStore();
    return current.match?.id===match.id && current.playerId===playerId && current.controllerId===state.controllerId && current.capability===state.capability;
  };
  // Oversized commands are sent directly through HTTP rather than waiting
  // for a socket frame that the bounded server protocol correctly rejects.
  if(frame.length<=16_384&&transportSupportsCommands&&transport?.readyState===WebSocket.OPEN&&transportIdentity===identity){
    const socket=transport;
    try{
      const data=await new Promise<CommandResult>((resolve,reject)=>{
        const timer=window.setTimeout(()=>{
          pendingCommands.delete(commandId);
          reject(new Error("Match acknowledgement timed out."));
        },8_000);
        pendingCommands.set(commandId,{resolve,reject,timer,commandId,matchId:match.id,expectedVersion});
        try{socket.send(frame);}
        catch(error){pendingCommands.delete(commandId);window.clearTimeout(timer);reject(error instanceof Error?error:new Error("Socket unavailable."));}
      });
      if(!controllerIsCurrent())throw Object.assign(new Error("Match session changed."),{serverRejected:true});
      if(data.state)publishMatch(data.state,true,data.events);
      if(data.status>=400){
        const error=new Error(data.error??"Match command rejected.");
        // A 5xx acknowledgement can follow a persisted command whose socket
        // delivery failed. Reconcile over HTTP using the SAME command ID.
        if(data.status<500)throw Object.assign(error,{serverRejected:true});
        throw error;
      }
      if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("bbp-match-latency",{detail:{transport:"websocket",commandId,elapsedMs:performance.now()-started,serverMs:data.durationMs,serverPhases:data.phases,confirmation:data.confirmedByState?"authoritative-state":"receipt"}}));
      return data;
    }catch(error){
      if((error as {serverRejected?:boolean}).serverRejected)throw error;
      // The command might have reached D1. Retrying the identical request ID
      // is safe even if only its acknowledgement was lost.
    }
  }
  const response=await fetch("/api/game",{
    method:"POST",cache:"no-store",headers:matchCommandHeaders(state),body:JSON.stringify(body),
    signal:AbortSignal.timeout(15_000),
  });
  const data=await response.json().catch(()=>({error:"Match command returned an invalid response."})) as {state?:MatchState;events?:PublicGameEvent[];error?:string};
  if(!controllerIsCurrent())throw new Error("Match session changed.");
  if(data.state)publishMatch(data.state,true,data.events);
  if(!response.ok)throw new Error(data.error??"Match action could not be completed.");
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("bbp-match-latency",{detail:{transport:"http",commandId,elapsedMs:performance.now()-started}}));
  return data;
}
