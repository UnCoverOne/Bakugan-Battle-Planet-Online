"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { type CardChoices, type MatchState } from "../../lib/game";
import { recordTrainingAiTrace, trainingAiTraceForExport } from "../../lib/training-ai-trace";
import { accountIsAdministrator } from "../../lib/admin-ai-visibility";
import { dispatchLocalGameAction, dispatchLocalGameCommand } from "../../lib/engine/local-command-dispatcher";
import type {PublicGameEvent} from "../../lib/engine/projection";
import type { ApiAction } from "../../lib/engine/commands";
import type { GameCommand } from "../../lib/engine/types";
import type {
  OpponentAiWorkerError,
  OpponentAiWorkerErrorContext,
  OpponentAiWorkerResponse,
} from "../../lib/opponentAiWorkerProtocol";
import { createOpponentAiWorkerAsync } from "../../lib/opponentAiWorkerTransport";
import type { OpponentAiPlannerMetrics } from "../../lib/opponentAiDecisionCache";
import {
  opponentAiCanAct,
  recoverOpponentAiCommand,
  withOpponentAiRecoveryDiagnostic,
} from "../../lib/opponentAiCanAct";
import { canUndoLatest } from "../../lib/undo";
import { loadLocalReplayHistory } from "../../lib/replay-local-store";
import { flushLocalReplayJournalAndWait } from "../../lib/replay-journal";
import {
  manualTieBreakState,
  shouldStartManualTieBreak,
} from "../../lib/manualTieBreak";
import {
  drawStepIsPending,
  playerHasDrawnTurnCard,
  type TurnStartMatchState,
} from "../../lib/turnStart";
import { useAppFields } from "../application/AppProvider";
import { BakuCoreLayer } from "./BakuCoreLayer";
import { useBakuCorePresentation } from "./BakuCorePresentation";
import { CardHandLayer } from "./CardHandLayer";
import {CardDragInteractionLayer} from "./CardDragInteractionLayer";
import {handDropActions,handDragIdentityIsCurrent,sameHandDropAction,type HandDragIdentity,type HandDropAction} from "./cardDragState";
import {useBoardChoiceHud} from "./boardChoiceHud";
import {DecisionSessionLayer} from "./DecisionSessionLayer";
import {DeckInspectionLayer} from "./DeckInspectionLayer";
import {reconcileHandSelection} from "./choiceSelectionContinuity";
import { CardPreviewLayer } from "./CardPreviewLayer";
import { CoinFlipLayer } from "./CoinFlipLayer";
import {useCorePlacement} from "./useCorePlacement";
import {placementMode} from "./corePlacementState";
import {useDamagePresentation} from "./DamageIndicator";
import {damageView} from "./damagePresentationState";
import { EnergyAffordabilityLayer } from "./EnergyAffordabilityLayer";
import { GameMenuHud } from "./GameMenuHud";
import { MatchCommunicationLayer } from "./MatchCommunicationLayer";
import hudLayout from "./PersistentGameplayHud.module.css";
import { GameScreen } from "./GameScreen";
import { MatchHudLayer } from "./MatchHudLayer";
import { writeCoordinatedMatch,useMatchEndWindow } from "./MatchStateCoordinator";
import { matchCommandHeaders, readMatchStore, matchRuntimeGeneration, useMatchSelector } from "./matchStore";
import { SelectionInteractionLayer } from "./SelectionInteractionLayer";
import { TieBreakLayer } from "./TieBreakLayer";
import {tieBreakCanFlip,tieBreakCompletion,tieBreakInterrupted} from "./tieBreakPresentationState";
import { TurnProgressTracker } from "./TurnProgressTracker";
import {
  cardPlayDispatchAction,
  handDiscardRequirement,
  shouldAutomaticallyPass,
  type HandActionMode,
} from "./matchHudState";

const OPPONENT_AI_DECISION_TIMEOUT_MS = 8_000;
const OPPONENT_AI_WORKER_READY_TIMEOUT_MS = 2_500;
export const AUTOMATIC_PASS_DELAY_MS = 1_500;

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

type StoredGameScreenState = {
  route: string;
  automaticDraw: boolean;
  automaticPass: boolean;
  match: MatchState | null;
  online: boolean;
  playerId?: string;
};

type OpponentAiDecisionResult = {
  command: GameCommand | null;
  requestId: number;
  elapsedMs: number;
  transport: "worker" | "main-thread";
  plannerMetrics?: OpponentAiPlannerMetrics;
};

type OpponentAiDecisionFailure = Error & {
  kind?: "worker-preflight" | "worker-error" | "worker-timeout";
  requestId?: number;
  elapsedMs?: number;
  workerError?: OpponentAiWorkerError;
};

function opponentAiDecisionError(
  kind: NonNullable<OpponentAiDecisionFailure["kind"]>,
  message: string,
  requestId: number,
  startedAt: number,
  workerError?: OpponentAiWorkerError,
): OpponentAiDecisionFailure {
  const cause = new Error(message) as OpponentAiDecisionFailure;
  cause.kind = kind;
  cause.requestId = requestId;
  cause.elapsedMs = Date.now() - startedAt;
  cause.workerError = workerError;
  return cause;
}

function opponentAiFailureContext(context: OpponentAiWorkerErrorContext | undefined) {
  if (!context) return undefined;
  return [
    `stage=${context.stage}`,
    context.matchId ? `match=${context.matchId}` : "",
    context.matchVersion == null ? "" : `version=${context.matchVersion}`,
    context.phase ? `phase=${context.phase}` : "",
    context.playerId ? `player=${context.playerId}` : "",
  ].filter(Boolean).join(",");
}

function opponentAiFailureMetadata(cause: unknown) {
  const error = cause instanceof Error ? cause as OpponentAiDecisionFailure : undefined;
  const workerError = error?.workerError;
  return {
    reason: error?.kind ?? "worker-error",
    requestId: error?.requestId,
    elapsedMs: error?.elapsedMs,
    detail: workerError
      ? `${workerError.name}: ${workerError.message}`
      : error?.message ?? "The opponent AI worker failed.",
    stack: workerError?.stack,
    context: opponentAiFailureContext(workerError?.context),
  };
}

export function GameplayClient() {
  const router = useRouter();
  const { authUser } = useAppFields(["authUser"]);
  const matchEnd=useMatchEndWindow();
  const administrator = accountIsAdministrator(authUser);
  const storedState = useMatchSelector((state): StoredGameScreenState => {
    return {
      route: state.route,
      automaticDraw: Boolean(state.settings.automaticDraw),
      automaticPass: Boolean(state.settings.automaticPass),
      match: state.match,
      online: state.online,
      playerId: state.playerId,
    };
  });
  const [handActionMode, setHandActionMode] = useState<HandActionMode>(null);
  const [selectedHandCardId, setSelectedHandCardId] = useState("");
  const [selectedDiscardCardIds, setSelectedDiscardCardIds] = useState<string[]>([]);
  const [selectedCharacterId, setSelectedCharacterId] = useState("");
  const [resumeEpoch, setResumeEpoch] = useState(0);
  const [commandPending,setCommandPending]=useState(false);
  const [damageFailure,setDamageFailure]=useState<{id:string;version:number;message:string}|null>(null);
  const commandInFlight=useRef(false);
  const [dragActive,setDragActive]=useState(false);
  const dragActiveRef=useRef(false);
  const [dragError,setDragError]=useState("");
  const boardChoice=useBoardChoiceHud();
  const onDragActiveChange=useCallback((active:boolean)=>{dragActiveRef.current=active;setDragActive(active);},[]);
  const automaticActionKey = useRef("");
  const automaticPassSchedule = useRef<{ key: string; dueAt: number } | null>(null);
  const botActionKey = useRef("");
  const botWorkerRef = useRef<Worker | null>(null);
  const botWorkerRequestId = useRef(0);
  const botWorkerPending = useRef(new Map<number, {
    resolve: (decision: OpponentAiDecisionResult) => void;
    reject: (cause: Error) => void;
    timeoutId: number;
    startedAt: number;
    context: OpponentAiWorkerErrorContext;
  }>());
  const { rollPresentationPending } = useBakuCorePresentation();
  const setup=storedState.match?.phase==="startingPlayer";
  const corePlacementMode=placementMode(storedState.match);
  const choiceBlocked=Boolean(storedState.match?.pendingChoice||storedState.match?.triggerOrders.some(r=>!r.orderedIds));
  const dragEnabled=storedState.route==="match"&&!setup&&!corePlacementMode&&!rollPresentationPending&&!commandPending&&!boardChoice&&storedState.match?.phase!=="result";
  useEffect(()=>{setDragError("");},[storedState.match?.id,storedState.match?.version]);

  const botWorkerReadyPromise = useRef<Promise<Worker> | null>(null);
  const botWorkerReadyPending = useRef<{
    worker: Worker;
    resolve: (worker: Worker) => void;
    reject: (cause: Error) => void;
    timeoutId: number;
    startedAt: number;
  } | null>(null);

  const terminateOpponentAiWorker = useCallback(() => {
    botWorkerRef.current?.terminate();
    botWorkerRef.current = null;
    botWorkerReadyPromise.current = null;
  }, []);

  const ensureOpponentAiWorker = useCallback(async (forceFresh = false) => {
    if (typeof Worker === "undefined") {
      throw new Error("Web Workers are unavailable.");
    }

    if (forceFresh) {
      const cause = new Error("Replacing the opponent AI Worker for a fresh retry.");
      const ready = botWorkerReadyPending.current;
      if (ready) {
        window.clearTimeout(ready.timeoutId);
        botWorkerReadyPending.current = null;
        ready.reject(cause);
      }
      for (const pending of botWorkerPending.current.values()) {
        window.clearTimeout(pending.timeoutId);
        pending.reject(cause);
      }
      botWorkerPending.current.clear();
      terminateOpponentAiWorker();
    }

    if (botWorkerRef.current && botWorkerReadyPromise.current) {
      return botWorkerReadyPromise.current;
    }

    const readyStartedAt = Date.now();
    let worker: Worker;
    try {
      worker = await createOpponentAiWorkerAsync(() => (
        new Worker(new URL("./opponentAi.worker.ts", import.meta.url), { type: "module" })
      ));
    } catch (cause) {
      const workerError: OpponentAiWorkerError = {
        name: cause instanceof Error ? cause.name : "WorkerConstructionError",
        message: cause instanceof Error
          ? cause.message
          : "The opponent AI Worker could not be created.",
        stack: cause instanceof Error ? cause.stack : undefined,
        context: { stage: "preflight" },
      };
      throw opponentAiDecisionError(
        "worker-preflight",
        workerError.message,
        0,
        readyStartedAt,
        workerError,
      );
    }
    botWorkerRef.current = worker;

    const readyPromise = new Promise<Worker>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        const pending = botWorkerReadyPending.current;
        if (!pending || pending.worker !== worker) return;
        botWorkerReadyPending.current = null;
        const workerError: OpponentAiWorkerError = {
          name: "WorkerReadyTimeout",
          message: "The opponent AI Worker did not complete its READY handshake.",
          context: { stage: "preflight" },
        };
        reject(opponentAiDecisionError(
          "worker-preflight",
          workerError.message,
          0,
          pending.startedAt,
          workerError,
        ));
        if (botWorkerRef.current === worker) terminateOpponentAiWorker();
      }, OPPONENT_AI_WORKER_READY_TIMEOUT_MS);
      botWorkerReadyPending.current = {
        worker,
        resolve,
        reject,
        timeoutId,
        startedAt: readyStartedAt,
      };
    });
    botWorkerReadyPromise.current = readyPromise;

    worker.addEventListener("message", (event: MessageEvent<OpponentAiWorkerResponse>) => {
      if (event.data.ready) {
        const ready = botWorkerReadyPending.current;
        if (!ready || ready.worker !== worker) return;
        window.clearTimeout(ready.timeoutId);
        botWorkerReadyPending.current = null;
        ready.resolve(worker);
        return;
      }

      const pending = botWorkerPending.current.get(event.data.requestId);
      if (!pending) return;
      botWorkerPending.current.delete(event.data.requestId);
      window.clearTimeout(pending.timeoutId);
      if (event.data.error) {
        pending.reject(opponentAiDecisionError(
          "worker-error",
          event.data.error.message,
          event.data.requestId,
          pending.startedAt,
          event.data.error,
        ));
      } else {
        pending.resolve({
          command: event.data.command ?? null,
          requestId: event.data.requestId,
          elapsedMs: Date.now() - pending.startedAt,
          transport: "worker",
          plannerMetrics: event.data.plannerMetrics,
        });
      }
    });

    worker.addEventListener("error", (event) => {
      const errorName = event.error instanceof Error && event.error.name
        ? event.error.name
        : "WorkerError";
      const errorMessage = event.message || (
        event.error instanceof Error ? event.error.message : "The opponent AI Worker stopped unexpectedly."
      );
      const errorStack = event.error instanceof Error ? event.error.stack : undefined;

      const ready = botWorkerReadyPending.current;
      if (ready?.worker === worker) {
        window.clearTimeout(ready.timeoutId);
        botWorkerReadyPending.current = null;
        const workerError: OpponentAiWorkerError = {
          name: errorName,
          message: errorMessage,
          stack: errorStack,
          context: { stage: "preflight" },
        };
        ready.reject(opponentAiDecisionError(
          "worker-preflight",
          errorMessage,
          0,
          ready.startedAt,
          workerError,
        ));
      }

      for (const [requestId, pending] of botWorkerPending.current.entries()) {
        window.clearTimeout(pending.timeoutId);
        const workerError: OpponentAiWorkerError = {
          name: errorName,
          message: errorMessage,
          stack: errorStack,
          context: pending.context,
        };
        pending.reject(opponentAiDecisionError(
          "worker-error",
          errorMessage,
          requestId,
          pending.startedAt,
          workerError,
        ));
      }
      botWorkerPending.current.clear();
      if (botWorkerRef.current === worker) terminateOpponentAiWorker();
    });

    try {
      worker.postMessage({ type: "ping", requestId: 0 });
    } catch (cause) {
      const ready = botWorkerReadyPending.current;
      if (ready?.worker === worker) {
        window.clearTimeout(ready.timeoutId);
        botWorkerReadyPending.current = null;
        const workerError: OpponentAiWorkerError = {
          name: cause instanceof Error ? cause.name : "WorkerPostMessageError",
          message: cause instanceof Error
            ? cause.message
            : "The opponent AI Worker READY request could not be sent.",
          stack: cause instanceof Error ? cause.stack : undefined,
          context: { stage: "preflight" },
        };
        ready.reject(opponentAiDecisionError(
          "worker-preflight",
          workerError.message,
          0,
          ready.startedAt,
          workerError,
        ));
      }
      if (botWorkerRef.current === worker) terminateOpponentAiWorker();
    }

    return readyPromise;
  }, [terminateOpponentAiWorker]);

  const requestOpponentAiDecision = useCallback(async (
    match: MatchState,
    playerId: string,
    forceFreshWorker = false,
  ) => {
    const startedAt = Date.now();
    if (typeof Worker === "undefined") {
      const { chooseOpponentAiCommandWithMetrics } = await import("../../lib/opponentAi");
      const decision = chooseOpponentAiCommandWithMetrics(match, playerId);
      return {
        command: decision.command,
        requestId: 0,
        elapsedMs: Date.now() - startedAt,
        transport: "main-thread" as const,
        plannerMetrics: decision.metrics,
      };
    }

    const worker = await ensureOpponentAiWorker(forceFreshWorker);
    const requestId = ++botWorkerRequestId.current;
    return new Promise<OpponentAiDecisionResult>((resolve, reject) => {
      const requestStartedAt = Date.now();
      const context: OpponentAiWorkerErrorContext = {
        stage: "decision",
        matchId: match.id,
        matchVersion: match.version,
        phase: match.phase,
        playerId,
      };
      const timeoutId = window.setTimeout(() => {
        const pending = botWorkerPending.current.get(requestId);
        if (!pending) return;
        botWorkerPending.current.delete(requestId);
        const workerError: OpponentAiWorkerError = {
          name: "WorkerDecisionTimeout",
          message: "The opponent AI decision timed out.",
          context: pending.context,
        };
        pending.reject(opponentAiDecisionError(
          "worker-timeout",
          workerError.message,
          requestId,
          pending.startedAt,
          workerError,
        ));
        if (botWorkerRef.current === worker) terminateOpponentAiWorker();
      }, OPPONENT_AI_DECISION_TIMEOUT_MS);
      botWorkerPending.current.set(requestId, {
        resolve,
        reject,
        timeoutId,
        startedAt: requestStartedAt,
        context,
      });
      try {
        worker.postMessage({ type: "decide", requestId, match, playerId });
      } catch (cause) {
        window.clearTimeout(timeoutId);
        botWorkerPending.current.delete(requestId);
        const workerError: OpponentAiWorkerError = {
          name: cause instanceof Error ? cause.name : "WorkerPostMessageError",
          message: cause instanceof Error
            ? cause.message
            : "The opponent AI request could not be sent.",
          stack: cause instanceof Error ? cause.stack : undefined,
          context,
        };
        reject(opponentAiDecisionError(
          "worker-error",
          workerError.message,
          requestId,
          requestStartedAt,
          workerError,
        ));
        if (botWorkerRef.current === worker) terminateOpponentAiWorker();
      }
    });
  }, [ensureOpponentAiWorker, terminateOpponentAiWorker]);

  const trainingWorkerPlacementId = storedState.route === "match"
    && !storedState.online
    && storedState.match?.phase === "placement"
    && storedState.match.players.some((player) => player.id === "training-bot")
    ? storedState.match.id
    : "";

  useEffect(() => {
    if (!trainingWorkerPlacementId || typeof Worker === "undefined") return;
    void ensureOpponentAiWorker().catch(() => {
      // Core-placement startup is independent of Worker preflight. The first
      // tactical AI request will retry with a fresh Worker and then main thread.
    });
  }, [ensureOpponentAiWorker, trainingWorkerPlacementId]);

  useEffect(() => () => {
    const cause = new Error("The gameplay screen closed before the opponent AI finished.");
    const ready = botWorkerReadyPending.current;
    if (ready) {
      window.clearTimeout(ready.timeoutId);
      botWorkerReadyPending.current = null;
      ready.reject(cause);
    }
    for (const pending of botWorkerPending.current.values()) {
      window.clearTimeout(pending.timeoutId);
      pending.reject(cause);
    }
    botWorkerPending.current.clear();
    terminateOpponentAiWorker();
  }, [terminateOpponentAiWorker]);

  useEffect(() => {
    const resume = () => {
      automaticActionKey.current = "";
      setResumeEpoch(Date.now());
    };
    const resumeVisibleTab = () => {
      if (document.visibilityState === "visible") resume();
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resumeVisibleTab);
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resumeVisibleTab);
    };
  }, []);

  const publishMatch = useCallback((next: MatchState,events?:readonly PublicGameEvent[]) => {
    return writeCoordinatedMatch(next,events);
  }, []);

  const submitMatchAction = useCallback(async (
    action: ApiAction,
    payload: Record<string, unknown>,
  ) => {
    const current = readMatchStore();
    const match = current.match;
    const actorId = current.playerId ?? match?.players[0]?.id;
    if (current.route!=="match"||!match || !actorId) throw new Error("No active match is available.");
    const generation=matchRuntimeGeneration();
    if(commandInFlight.current)throw new Error("Another gameplay action is already being submitted.");
    commandInFlight.current=true;setCommandPending(true);
    try {
    if (!current.online) {
      let events:readonly PublicGameEvent[]=[];
      const next = dispatchLocalGameAction(match, actorId, action, payload, projected=>{events=projected;});
      // Publish each draw as its own adjacent match version. The Training AI
      // already has a dedicated action loop for its Draw Step, and collapsing
      // both draws into one publication skips the deck-to-hand animation.
      if(generation!==matchRuntimeGeneration()||!publishMatch(next,events))throw new Error("The match changed before the decision was applied.");
      return;
    }

    const response = await fetch("/api/game", {
      method: "POST",
      cache: "no-store",
      headers: matchCommandHeaders(current),
      body: JSON.stringify({
        action,
        code: match.code,
        playerId: actorId,
        expectedVersion: match.version,
        payload,
      }),
    });
    const data = await response.json() as { state?: MatchState; error?: string; events?:PublicGameEvent[] };
    if(generation!==matchRuntimeGeneration()||readMatchStore().match?.id!==match.id)throw new Error("Game session changed.");
    if (data.state) publishMatch(data.state,data.events);
    if (!response.ok) throw new Error(data.error ?? "The match action could not be completed.");
    } finally {commandInFlight.current=false;setCommandPending(false);}
  }, [publishMatch]);

  const corePlacement=useCorePlacement(storedState.match,storedState.playerId,{
    enabled:storedState.route==="match"&&!rollPresentationPending&&!commandPending,
    submit:(coreId,cell)=>submitMatchAction("place",{coreId,cell}),
  });
  const placementActive=Boolean(corePlacementMode&&!rollPresentationPending);
  const placementLocked=Boolean(setup||corePlacementMode);

  const tapEnergy = (cardId: string) => submitMatchAction(
    "tap-energy",
    { cardId },
  );

  const beginPlacement = useCallback(async (openingId: string) => {
    const current = readMatchStore().match;
    if (current?.phase !== "startingPlayer" || (current.startingPlayerCoinFlip?.id ?? current.id) !== openingId) return;
    await submitMatchAction("begin-placement", {});
  }, [submitMatchAction]);

  const undo = () => submitMatchAction(
    "undo",
    {},
  );

  const drawCard = useCallback(() => submitMatchAction(
    "draw",
    {},
  ), [submitMatchAction]);

  const playHandCard = (cardId: string, choices: CardChoices) => {
    const current = readMatchStore();
    const actorId = current.playerId ?? current.match?.players[0]?.id;
    const action = cardPlayDispatchAction(current.match, actorId, cardId);
    return submitMatchAction(action, { cardId, choices });
  };

  const energizeHandCard = (cardId: string) => submitMatchAction(
    "energize",
    { cardId },
  );

  const discardSelectedCards = (cardIds: string[]) => {
    const current = readMatchStore();
    const actorId = current.playerId ?? current.match?.players[0]?.id;
    const requirement = handDiscardRequirement(current.match, actorId);
    if(!requirement||new Set(cardIds).size!==cardIds.length||cardIds.length<requirement.minimum||cardIds.length>requirement.maximum||cardIds.some(id=>!requirement.optionIds.includes(id)))return Promise.reject(new Error("Select the required legal cards."));
    if (requirement.source === "energize-choice") {
      return submitMatchAction("choice", { choices: { handCardIds: cardIds } });
    }
    const pendingDiscard = requirement.source==="choice";
    return submitMatchAction(
      pendingDiscard ? "choice" : "hand-limit",
      pendingDiscard ? { choices: { discardCardIds: cardIds } } : { cardIds },
    );
  };

  const skipEnergizing = () => submitMatchAction(
    "energize",
    {},
  );

  const activateReroll = () => submitMatchAction(
    "reroll",
    {},
  );

  const activateFusion = (bakuganId: string, requirementId: string) => submitMatchAction(
    "fuse",
    { bakuganId, requirement: requirementId },
  );

  const passTurn = useCallback(() => submitMatchAction(
    "pass",
    {},
  ), [submitMatchAction]);

  const completeCoinFlip = useCallback(async (flipId: string) => {
    const current = readMatchStore().match;
    if (current?.phase === "result" || current?.pendingCoinFlip?.id !== flipId) return;
    await submitMatchAction("complete-coin-flip", {});
  }, [submitMatchAction]);

  const advanceEndPhase = useCallback(() => submitMatchAction(
    "next-turn",
    {},
  ), [submitMatchAction]);

  const damage=useDamagePresentation(storedState.match,storedState.playerId);
  const flipDamage=async()=>{
    const current=readMatchStore(),match=current.match;
    if(current.route!=="match"||!match||commandInFlight.current||!damageView(match,current.playerId)?.canFlip)return;
    const generation=matchRuntimeGeneration();
    setDamageFailure(null);
    try{await submitMatchAction("flip-damage",{});}
    catch(cause){
      const latest=readMatchStore().match;
      if(generation===matchRuntimeGeneration()&&latest?.id===match.id)setDamageFailure({id:latest.id,version:latest.version,message:cause instanceof Error?cause.message:"The damage card could not be flipped."});
    }
  };

  const flipTieBreak=async()=>{
    const current=readMatchStore(),match=current.match;
    if(current.route!=="match"||!match||commandInFlight.current||dragActiveRef.current||boardChoice||rollPresentationPending||placementLocked||!tieBreakCanFlip(match,current.playerId))return;
    const generation=matchRuntimeGeneration();
    setDamageFailure(null);
    try{await submitMatchAction("flip-damage",{});}
    catch(cause){
      const latest=readMatchStore().match;
      if(generation===matchRuntimeGeneration()&&latest?.id===match.id)setDamageFailure({id:latest.id,version:latest.version,message:cause instanceof Error?cause.message:"The Tie Break card could not be flipped."});
    }
  };

  // Rules liveness is independent of animation completion, and never runs
  // in replay. Retry a failed acknowledgement without resurrecting its UI.
  const completion=tieBreakCompletion(storedState.match,storedState.playerId);
  const completionKey=completion?.key,completionDeadline=completion?.deadline;
  useEffect(()=>{
    if(storedState.route!=="match"||!completionKey||completionDeadline===undefined)return;
    const generation=matchRuntimeGeneration();
    let disposed=false,timer:number;
    const attempt=async()=>{
      const current=readMatchStore(),match=current.match;
      if(disposed||generation!==matchRuntimeGeneration()||current.route!=="match"||!match||tieBreakCompletion(match,current.playerId)?.key!==completionKey)return;
      if(commandInFlight.current||tieBreakInterrupted(match)){timer=window.setTimeout(()=>void attempt(),900);return;}
      try{await submitMatchAction("flip-damage",{});if(!disposed&&generation===matchRuntimeGeneration())setDamageFailure(null);}
      catch(cause){
        if(disposed||generation!==matchRuntimeGeneration())return;
        const latest=readMatchStore();
        if(latest.match&&tieBreakCompletion(latest.match,latest.playerId)?.key===completionKey){
          setDamageFailure({id:latest.match.id,version:latest.match.version,message:cause instanceof Error?cause.message:"The Brawl could not continue."});
          timer=window.setTimeout(()=>void attempt(),900);
        }
      }
    };
    timer=window.setTimeout(()=>void attempt(),Math.max(0,completionDeadline-Date.now()));
    return()=>{disposed=true;window.clearTimeout(timer);};
  },[storedState.route,completionKey,completionDeadline,submitMatchAction]);

  const playFlip = (cardId: string, choices: CardChoices) => submitMatchAction(
    "damage",
    { cardId, choices },
  );

  const skipFlip = () => submitMatchAction(
    "damage",
    {},
  );

  const selectCharacter = (bakuganId: string) => submitMatchAction(
    "select",
    { bakuganId },
  );

  const concede = async () => {
    await submitMatchAction(
      "concede",
      {},
    );
  };



  const downloadMatchEngineHistory = useCallback(async () => {
    if (!administrator) throw new Error("Administrator access is required.");
    const current = readMatchStore();
    const match = current.match;
    if (!match) throw new Error("No active match is available.");
    const exportedAt = Date.now();
    let history: unknown;

    if (current.online) {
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
      const journal = await loadLocalReplayHistory(match.id);
      history = {
        format: "bakugan-engine-history",
        schemaVersion: 1,
        source: "local",
        exportedAt,
        exportedByAdministratorId: authUser?.id,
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
  }, [administrator, authUser?.id]);

  useEffect(() => {
    const match = storedState.match;
    const actorId = storedState.playerId ?? match?.players[0]?.id;
    const triggerOrderPending = match?.triggerOrders.some((request) => !request.orderedIds);
    const resetResolutionPending = Boolean(match?.pendingChoice||triggerOrderPending||match?.phase==="reset"&&match.batch.length);
    if (
      storedState.route !== "match"
      || !match
      || !actorId
      || commandPending
      || !["charge", "reset"].includes(match.phase)
      || resetResolutionPending
      || (storedState.online && actorId !== match.startingPlayer)
    ) return;

    const key = `end-phase:${match.id}:${match.version}:${match.phase}`;
    const delay = Math.max(0, match.deadline - Date.now());
    const timeout = window.setTimeout(() => {
      if (automaticActionKey.current === key) return;
      automaticActionKey.current = key;
      void advanceEndPhase().catch(() => {
        if (automaticActionKey.current === key) automaticActionKey.current = "";
      });
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [
    storedState.route,
    storedState.online,
    storedState.match?.id,
    storedState.match?.phase,
    storedState.match?.version,
    storedState.match?.deadline,
    commandPending,
    storedState.match?.batch.length,
    storedState.match?.pendingChoice?.id,
    storedState.match?.triggerOrders.length,
    storedState.playerId,
    storedState.match,
    advanceEndPhase,
    resumeEpoch,
  ]);

  useEffect(() => {
    const match = storedState.match;
    if (
      storedState.route !== "match"
      || storedState.online
      || !match
      || match.phase === "startingPlayer"
      || rollPresentationPending
    ) return;

    const waitingForDrawWindow = match.phase === "draw"
      && (match.drawRemainingByPlayer?.["training-bot"] ?? 0) > 0;
    const waitingForTieBreak = tieBreakCanFlip(match, "training-bot");
    const startingTieBreak = shouldStartManualTieBreak(match, "training-bot");
    if (
      !waitingForDrawWindow
      && !waitingForTieBreak
      && !startingTieBreak
      && !opponentAiCanAct(match, "training-bot")
    ) return;

    const key = `${match.id}:${match.version}:${match.phase}:${match.pendingChoice?.id ?? ""}:${match.pendingCoinFlip?.id ?? ""}`;
    if (botActionKey.current === key) return;
    botActionKey.current = key;
    const generation=matchRuntimeGeneration();
    recordTrainingAiTrace(match, "scheduled");
    const drawDelay = waitingForDrawWindow
      ? Math.max(0, (match.drawReadyAt ?? 0) - Date.now())
      : 0;
    const coinFlipDelay = match.pendingCoinFlip?.controllerId === "training-bot"
      ? Math.max(0, match.pendingCoinFlip.resolveAt - Date.now())
      : 0;
    let requestStarted = false;
    const timeout = window.setTimeout(() => {
      requestStarted = true;
      void (async () => {
        try {
          const latest = readMatchStore().match;
          if (generation!==matchRuntimeGeneration() || !latest || latest.id !== match.id || latest.version !== match.version) return;
          recordTrainingAiTrace(latest, "request");
          let decision: GameCommand | null = null;
          let diagnostic: {
            reason: string;
            requestId?: number;
            elapsedMs?: number;
            detail?: string;
            stack?: string;
            context?: string;
          } | null = null;

          if (tieBreakCanFlip(latest, "training-bot")) {
            decision = { type: "REVEAL_DAMAGE_FLIP" };
          } else if (shouldStartManualTieBreak(latest, "training-bot")) {
            decision = { type: "PASS_PRIORITY" };
          } else {
            try {
              const primary = await requestOpponentAiDecision(latest, "training-bot");
              decision = primary.command;
              recordTrainingAiTrace(latest, "worker-response", { command: decision?.type, transport: primary.transport, elapsedMs: primary.elapsedMs });
              if (!decision) {
                diagnostic = {
                  reason: `${primary.transport}-null`,
                  requestId: primary.requestId || undefined,
                  elapsedMs: primary.elapsedMs,
                  detail: "The tactical planner returned no command while Training could act.",
                };
              }
            } catch (cause) {
              diagnostic = opponentAiFailureMetadata(cause);
              recordTrainingAiTrace(latest, "worker-error", { detail: `${diagnostic.reason}: ${diagnostic.detail ?? ""}`.slice(0, 300), elapsedMs: diagnostic.elapsedMs });
            }

            // A timed-out, failed, or empty tactical decision must never be
            // retried synchronously on the gameplay thread. The deterministic
            // recovery command below can safely pass optional priority or take
            // the simplest legal action so a Training match cannot be stranded.
          }

          const current = readMatchStore().match;
          if (generation!==matchRuntimeGeneration() || current?.id !== latest.id || current.version !== latest.version) {
            recordTrainingAiTrace(latest, "stale-response");
            return;
          }
          const command = decision ?? recoverOpponentAiCommand(latest, "training-bot");
          recordTrainingAiTrace(latest, "decision", { command: command?.type, detail: decision ? "planner" : "recovery" });
          if (command) {
            const decisionState = diagnostic
              ? withOpponentAiRecoveryDiagnostic(latest, {
                ...diagnostic,
                fallback: decision ? `strategic:${command.type}` : `primitive:${command.type}`,
              })
              : latest;
            try {
              const next = dispatchLocalGameCommand(
                decisionState,
                "training-bot",
                command,
                storedState.playerId ?? latest.players[0]?.id,
              );
              recordTrainingAiTrace(latest, "dispatch-success", { command: command.type, nextVersion: next.version });
              publishMatch(next);
            } catch (cause) {
              const detail = cause instanceof Error ? cause.message : String(cause);
              recordTrainingAiTrace(latest, "dispatch-error", {
                command: command.type,
                detail: detail.slice(0, 300),
              });
              // A rejected planner command leaves the match version unchanged.
              // Fall back to a deterministic legal action so the same invalid
              // decision cannot strand the Batch or escape as an unhandled rejection.
              try {
                const recoveryMatch = readMatchStore().match;
                if (generation!==matchRuntimeGeneration() || recoveryMatch?.id !== latest.id || recoveryMatch.version !== latest.version) return;
                const fallback = recoverOpponentAiCommand(recoveryMatch, "training-bot");
                if (!fallback || JSON.stringify(fallback) === JSON.stringify(command)) return;
                const recovered = dispatchLocalGameCommand(
                  withOpponentAiRecoveryDiagnostic(recoveryMatch, {
                    reason: "rejected-planner-command",
                    detail: `${command.type}: ${detail}`,
                    fallback: `primitive:${fallback.type}`,
                  }),
                  "training-bot",
                  fallback,
                  storedState.playerId ?? recoveryMatch.players[0]?.id,
                );
                recordTrainingAiTrace(recoveryMatch, "dispatch-success", {
                  command: fallback.type,
                  nextVersion: recovered.version,
                  detail: "recovery after rejected planner command",
                });
                publishMatch(recovered);
              } catch (recoveryCause) {
                recordTrainingAiTrace(latest, "dispatch-error", {
                  detail: `Recovery failed: ${recoveryCause instanceof Error ? recoveryCause.message : String(recoveryCause)}`.slice(0, 300),
                });
              }
            }
          }
        } finally {
          if (botActionKey.current === key) botActionKey.current = "";
        }
      })();
    }, Math.max(520, drawDelay, coinFlipDelay));
    return () => {
      window.clearTimeout(timeout);
      if (!requestStarted && botActionKey.current === key) {
        botActionKey.current = "";
      }
    };
  }, [
    storedState.route,
    storedState.online,
    storedState.match?.id,
    storedState.match?.phase,
    storedState.match?.priority,
    storedState.match?.version,
    storedState.match?.pendingChoice?.id,
    storedState.match?.pendingCoinFlip?.id,
    storedState.match?.pendingCoinFlip?.resolveAt,
    rollPresentationPending,
    publishMatch,
    requestOpponentAiDecision,
    storedState.playerId,
    storedState.match,
  ]);

  const localPlayer = storedState.match?.players.find((player) => (
    player.id === (storedState.playerId ?? storedState.match?.players[0]?.id)
  ));

  const localPlayerEnergizedThisTurn = localPlayer?.energizedThisTurn;
  useEffect(()=>{const requirement=handDiscardRequirement(storedState.match,storedState.playerId);setSelectedDiscardCardIds(old=>reconcileHandSelection(old,requirement));},[storedState.match,storedState.playerId]);
  useEffect(() => {
    const energizing = storedState.match?.phase === "energize"
      && localPlayerEnergizedThisTurn === false;
    setHandActionMode(energizing ? "energize" : null);
    setSelectedHandCardId("");
    setSelectedDiscardCardIds([]);
    setSelectedCharacterId("");
  }, [storedState.match?.id,storedState.match?.gameNumber,storedState.playerId,storedState.match?.phase, storedState.match?.pendingChoice?.id, localPlayerEnergizedThisTurn]);

  useEffect(() => {
    const match = storedState.match as TurnStartMatchState | null;
    const actorId = storedState.playerId ?? match?.players[0]?.id;
    if (
      !storedState.automaticDraw
      || commandPending
      || !match
      || !actorId
      || !drawStepIsPending(match)
      || playerHasDrawnTurnCard(match, actorId)
    ) return;

    const delay = Math.max(0, (match.drawReadyAt ?? Date.now()) - Date.now());
    const key = `draw:${match.version}:${actorId}`;
    const timeout = window.setTimeout(() => {
      if (automaticActionKey.current === key) return;
      automaticActionKey.current = key;
      void drawCard().catch(() => {
        if (automaticActionKey.current === key) automaticActionKey.current = "";
      });
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [
    storedState.automaticDraw,
    commandPending,
    storedState.match?.phase,
    storedState.match?.version,
    storedState.playerId,
    storedState.match,
    drawCard,
    resumeEpoch,
  ]);

  useEffect(() => {
    const match = storedState.match;
    const actorId = storedState.playerId ?? match?.players[0]?.id;
    const eligible = (
      storedState.automaticPass
      && !dragActive && !commandPending
      && Boolean(match)
      && Boolean(actorId)
      && !handActionMode
      && !selectedHandCardId
      && !selectedCharacterId
      && shouldAutomaticallyPass(match, actorId)
    );
    if (!eligible || !match || !actorId) {
      automaticPassSchedule.current = null;
      return;
    }

    const key = `pass:${match.version}:${actorId}`;
    if (automaticPassSchedule.current?.key !== key) {
      automaticPassSchedule.current = { key, dueAt: Date.now() + AUTOMATIC_PASS_DELAY_MS };
    }
    const delay = Math.max(0, automaticPassSchedule.current.dueAt - Date.now());
    const timeout = window.setTimeout(() => {
      if (dragActiveRef.current||commandInFlight.current||automaticActionKey.current === key) return;
      automaticActionKey.current = key;
      void passTurn().catch(() => {
        if (automaticActionKey.current === key) automaticActionKey.current = "";
      });
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [
    storedState.automaticPass,
    dragActive,commandPending,
    storedState.match?.phase,
    storedState.match?.priority,
    storedState.match?.version,
    storedState.playerId,
    handActionMode,
    selectedHandCardId,
    selectedCharacterId,
    storedState.match,
    passTurn,
    resumeEpoch,
  ]);

  const clearSelections = useCallback(() => {
    setSelectedHandCardId("");
    setSelectedDiscardCardIds([]);
    setSelectedCharacterId("");
  }, []);

  const dropHandCard=async(identity:HandDragIdentity,action:HandDropAction,generation:number)=>{
    const current=readMatchStore();
    if(current.route!=="match"||generation!==matchRuntimeGeneration()||rollPresentationPending||boardChoice||commandInFlight.current||
      !handDragIdentityIsCurrent(identity,current.match,current.playerId)||
      !handDropActions(current.match,current.playerId,identity.cardId).some(candidate=>sameHandDropAction(candidate,action))) {
      throw new Error("The card action is no longer available.");
    }
    if(action.kind==="play")await playHandCard(identity.cardId,{});
    else if(action.source==="choice")await discardSelectedCards([identity.cardId]);
    else await energizeHandCard(identity.cardId);
    if(generation===matchRuntimeGeneration()){setHandActionMode(null);clearSelections();}
  };

  const toggleHandCardSelection = useCallback((cardId: string) => {
    setSelectedHandCardId((current) => current === cardId ? "" : cardId);
    setSelectedCharacterId("");
  }, []);

  const toggleDiscardCardSelection = useCallback((cardId: string) => {
    const current = readMatchStore();
    const currentMatch = current.match;
    const actorId = current.playerId ?? currentMatch?.players[0]?.id;
    const requirement=handDiscardRequirement(currentMatch,actorId);
    if(commandInFlight.current||!requirement?.optionIds.includes(cardId))return;
    const maximum=requirement.maximum;
    setSelectedDiscardCardIds((current) => (
      current.includes(cardId)
        ? current.filter((candidate) => candidate !== cardId)
        : current.length < maximum ? [...current, cardId] : current
    ));
    setSelectedHandCardId("");
    setSelectedCharacterId("");
  }, []);

  const toggleCharacterSelection = useCallback((bakuganId: string) => {
    setSelectedCharacterId(bakuganId);
    setSelectedHandCardId("");
  }, []);

  const exit = () => router.push("/play/lobby");

  if (storedState.route === "match") {
    const completed = storedState.match?.phase === "result";
    const coinFlipLayer = (
      <CoinFlipLayer
        match={storedState.match}
        playerId={storedState.playerId}
        onCompleteCoinFlip={completeCoinFlip}
        onBeginPlacement={beginPlacement}
      />
    );

    return (
      <>
        <GameScreen
          match={storedState.match}
          playerId={storedState.playerId}
          placementMode={placementActive?corePlacementMode:undefined}
          damage={damage}
          damagePending={commandPending}
          onFlipDamage={completed||placementLocked||rollPresentationPending||commandPending||dragActive||boardChoice||choiceBlocked?undefined:()=>void flipDamage()}
          onFlipTieBreak={completed||placementLocked||rollPresentationPending||commandPending||dragActive||boardChoice||!tieBreakCanFlip(storedState.match,storedState.playerId)?undefined:()=>void flipTieBreak()}
          tieBreakPending={Boolean(manualTieBreakState(storedState.match)&&commandPending)}
          onExit={completed||placementLocked ? undefined : exit}
          onDrawCard={completed||placementLocked||rollPresentationPending||commandPending||dragActive||choiceBlocked ? undefined : drawCard}
          onTapEnergyCard={completed||placementLocked||rollPresentationPending||commandPending||dragActive||choiceBlocked ? undefined : tapEnergy}
          onPlayDiscard={completed||placementLocked||rollPresentationPending||commandPending||dragActive||choiceBlocked?undefined:async id=>{await submitMatchAction("prepare-play",{cardId:id,choices:{}});}}
        />
        <SelectionInteractionLayer
          match={storedState.match}
          playerId={storedState.playerId}
          selectedCharacterId={selectedCharacterId}
          onCharacterSelectionChange={toggleCharacterSelection}
          onClearSelections={clearSelections}
        />
        {coinFlipLayer}
        <div className={hudLayout.layout} data-persistent-gameplay-hud="true">
          <TurnProgressTracker match={storedState.match} />
          <MatchHudLayer
          match={storedState.match}
          playerId={storedState.playerId}
          handMode={handActionMode}
          selectedHandCardId={selectedHandCardId}
          selectedDiscardCardIds={selectedDiscardCardIds}
          selectedCharacterId={selectedCharacterId}
          onHandModeChange={setHandActionMode}
          onSelectedHandCardChange={setSelectedHandCardId}
          onSelectedDiscardCardsChange={setSelectedDiscardCardIds}
          onSelectedCharacterChange={setSelectedCharacterId}
          onDrawCard={drawCard}
          onFlipTieBreakCard={flipTieBreak}
          onActivateReroll={activateReroll}
          onActivateFusion={activateFusion}
          onPlayCard={playHandCard}
          onEnergizeCard={energizeHandCard}
          onDiscardCards={discardSelectedCards}
          onSkipEnergize={skipEnergizing}
          onPassTurn={passTurn}
          onFlipDamage={flipDamage}
          onPlayFlip={playFlip}
          onSkipFlip={skipFlip}
          onSelectCharacter={selectCharacter}
          onExit={matchEnd.reopen}
          resultReady={matchEnd.ready}
          interactionLocked={dragActive||commandPending||placementLocked}
           tieBreakPending={Boolean(manualTieBreakState(storedState.match)&&commandPending)}
          corePlacement={placementActive?corePlacement:null}
          setupLocked={placementLocked}
          externalActionError={damageFailure?.id===storedState.match?.id&&damageFailure?.version===storedState.match?.version?damageFailure?.message??"":dragError}
          />
        <GameMenuHud
          completed={completed}
          administrator={administrator}
          undoAvailable={!placementLocked&&!rollPresentationPending&&canUndoLatest(storedState.match, storedState.playerId ?? storedState.match?.players[0]?.id)}
          onUndo={undo}
          onConcede={concede}
          onDownloadLog={administrator ? downloadMatchEngineHistory : undefined}
        />
          <MatchCommunicationLayer />
        </div>
        <DecisionSessionLayer submit={submitMatchAction} commandPending={commandPending} interactionLocked={dragActive||placementLocked}/>
        <DeckInspectionLayer submit={submitMatchAction} commandPending={commandPending}/>
        <TieBreakLayer
          match={storedState.match}
          playerId={storedState.playerId}
        />
        <EnergyAffordabilityLayer
          match={storedState.match}
          playerId={storedState.playerId}
        />
        <BakuCoreLayer
          match={storedState.match}
          playerId={storedState.playerId}
          placement={corePlacement}
        />
        {!setup&&!placementActive&&<CardHandLayer
          match={storedState.match}
          playerId={storedState.playerId}
          actionMode={handActionMode}
          dragEnabled={dragEnabled}
          interactionLocked={commandPending||rollPresentationPending||placementLocked}
          selectedCardId={selectedHandCardId}
          selectedDiscardCardIds={selectedDiscardCardIds}
          onCardSelect={toggleHandCardSelection}
          onDiscardCardSelect={toggleDiscardCardSelection}
        />}
        <CardDragInteractionLayer match={storedState.match} playerId={storedState.playerId} enabled={dragEnabled}
          onActiveChange={onDragActiveChange} onError={setDragError} onDrop={dropHandCard}/>
        <CardPreviewLayer match={storedState.match} playerId={storedState.playerId} />
      </>
    );
  }
  return null;
}
