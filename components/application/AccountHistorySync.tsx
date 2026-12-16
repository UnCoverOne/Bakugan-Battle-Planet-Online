"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { matchHistoriesEqual, mergeMatchHistories } from "../../lib/match-history-sync";
import { lifetimeMatchStatsFromHistory } from "../../lib/match-statistics";
import type { LifetimeMatchStats, MatchResultRecord } from "../../lib/persistence";
import { readJsonResponse } from "../../lib/json-response";
import { useAppFields } from "./AppProvider";

type ArchiveStatus = {userId:string;state:"loading"|"ready"|"unavailable"};
const initialArchiveStatus:ArchiveStatus={userId:"",state:"loading"};
let archiveStatus=initialArchiveStatus;
const archiveListeners=new Set<()=>void>();
function publishArchiveStatus(userId:string,state:ArchiveStatus["state"]){
  if(archiveStatus.userId===userId&&archiveStatus.state===state)return;
  archiveStatus={userId,state};archiveListeners.forEach(listener=>listener());
}
function subscribeArchive(listener:()=>void){archiveListeners.add(listener);return()=>{archiveListeners.delete(listener);};}
const archiveSnapshot=()=>archiveStatus;
const archiveServerSnapshot=()=>initialArchiveStatus;
export function useMatchArchiveStatus(userId:string|undefined){
  const value=useSyncExternalStore(subscribeArchive,archiveSnapshot,archiveServerSnapshot);
  return value.userId===userId?value.state:"loading";
}

const HISTORY_REFRESH_INTERVAL_MS = 60_000;
const HISTORY_PUSH_RETRY_MS = 1_000;
const HISTORY_PUSH_RETRY_LIMIT = 6;

function recordFingerprint(record: MatchResultRecord) {
  return JSON.stringify(record);
}

function historyFingerprints(history: MatchResultRecord[]) {
  return new Map(history.map((record) => [record.id, recordFingerprint(record)]));
}

export function AccountHistorySync() {
  const { authUser, accountDataReady, history, setHistory, setLifetimeStats, invalidateAccountSession } = useAppFields(["authUser", "accountDataReady", "history", "setHistory", "setLifetimeStats", "invalidateAccountSession"]);
  const accountId=authUser?.id;
  const historyRef = useRef<MatchResultRecord[]>(history);
  const observedHistory = useRef<Map<string, string> | null>(null);
  const pendingHistory = useRef<Map<string, MatchResultRecord>>(new Map());
  const rejectedHistory = useRef<Map<string, string>>(new Map());
  const pushAttempts = useRef<Map<string, number>>(new Map());
  const pushTimer = useRef<number | null>(null);
  const pushing = useRef(false);
  const requestSequence = useRef(0);
  const historyPending=useRef<{userId:string;requestId:number}|null>(null);
  const activeUserId = useRef("");
  const resetVersion = useRef(0);
  const historyRevision = useRef<number|null>(null);
  const acknowledgedHistory = useRef<MatchResultRecord[]>([]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  const refreshHistory = useCallback(async () => {
    if (!accountId || !accountDataReady) return false;
    const userId = accountId;
    if (!navigator.onLine) {publishArchiveStatus(userId,"unavailable");return false;}
    if(historyPending.current?.userId===userId&&historyPending.current.requestId===requestSequence.current)return false;
    const requestId = ++requestSequence.current;
    historyPending.current={userId,requestId};
    try {
      const response = await fetch("/api/user-data/history"+(historyRevision.current===null?"":"?since="+historyRevision.current), {
        cache: "no-store",
        headers:{"x-account-id":userId},
        credentials: "same-origin",
        signal: AbortSignal.timeout(12_000),
      });
      const result = await readJsonResponse(
        response,
        "Match history returned an invalid response.",
      );
      if(response.status===409&&result.identityChanged&&activeUserId.current===userId&&requestId===requestSequence.current){invalidateAccountSession();return false;}
      if (!response.ok || !Array.isArray(result.history)) {
        if(requestId===requestSequence.current&&activeUserId.current===userId)publishArchiveStatus(userId,"unavailable");
        return false;
      }
      if (
        requestId !== requestSequence.current
        || activeUserId.current !== userId
      ) {
        return false;
      }

      if(result.incremental && result.revision===historyRevision.current && result.resetVersion===resetVersion.current
        && pendingHistory.current.size===0 && matchHistoriesEqual(historyRef.current,acknowledgedHistory.current)) {
        publishArchiveStatus(userId,"ready");return true;
      }
      const remoteVersion = Number(result.resetVersion ?? 0);
      if (resetVersion.current !== remoteVersion) {
        // An administrator reset invalidates pending history written under
        // the previous account generation.
        resetVersion.current = remoteVersion;
        pendingHistory.current.clear();
        rejectedHistory.current.clear();
        pushAttempts.current.clear();
      }
      const removed=new Set(Array.isArray(result.removed)?result.removed:[]);
      const updates=result.history as MatchResultRecord[];
      const base=result.incremental?acknowledgedHistory.current.filter(record=>!removed.has(record.id)):[];
      const remoteHistory=mergeMatchHistories(updates,base,base.length+updates.length);
      acknowledgedHistory.current=remoteHistory;
      historyRevision.current=typeof result.revision==="number"?result.revision:null;

      // The dedicated history endpoint is the source of truth for a signed-in
      // account. Only records explicitly observed as new while this account is
      // active may be overlaid while their direct POST is still pending. Never
      // infer pending work from historyRef here: during an account switch the
      // provider can briefly still contain the previous account's in-memory
      // snapshot, which must never be copied into the newly authenticated user.
      const pending = [...pendingHistory.current.values()];
      const merged = mergeMatchHistories(
        pending,
        remoteHistory,
        remoteHistory.length + pending.length,
      );
      observedHistory.current = historyFingerprints(merged);
      if (!matchHistoriesEqual(historyRef.current, merged)) {
        historyRef.current = merged;
        setHistory(merged);
      }
      const repairedStats = lifetimeMatchStatsFromHistory(merged);
      setLifetimeStats((current: LifetimeMatchStats) => (
        JSON.stringify(current) === JSON.stringify(repairedStats)
          ? current
          : repairedStats
      ));
      publishArchiveStatus(userId,"ready");
      return true;
    } catch {
      if(requestId===requestSequence.current&&activeUserId.current===userId)publishArchiveStatus(userId,"unavailable");
      // The account sync surface already owns user-facing connectivity state.
      // Keep the last in-memory archive until the server can be reached again.
      return false;
    } finally { if(historyPending.current?.requestId===requestId)historyPending.current=null; }
  }, [accountDataReady, accountId, setHistory, setLifetimeStats,invalidateAccountSession]);

  const pushPendingHistory = useCallback(async () => {
    if (
      !accountId
      || !accountDataReady
      || !navigator.onLine
      || pushing.current
      || pendingHistory.current.size === 0
    ) {
      return;
    }
    const userId = accountId;
    pushing.current = true;
    try {
      for (const [id, record] of [...pendingHistory.current.entries()]) {
        if (activeUserId.current !== userId) return;
        const response = await fetch("/api/user-data/history", {
          method: "POST",
          headers: { "content-type": "application/json","x-account-id":userId },
          credentials: "same-origin",
          body: JSON.stringify({ record, resetVersion: resetVersion.current }),
          signal: AbortSignal.timeout(12_000),
        });
        const result = await readJsonResponse(
          response,
          "Match record save returned an invalid response.",
        );
        if(activeUserId.current!==userId)return;
        if(response.status===409&&result.identityChanged){invalidateAccountSession();return;}
        if (!response.ok) {
          if (response.status === 409 && result.resetMismatch) {
            resetVersion.current = Number(result.resetVersion ?? 0);
            pendingHistory.current.clear();
            rejectedHistory.current.clear();
            pushAttempts.current.clear();
            void refreshHistory();
            return;
          }
          const permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
          if (permanent) {
            const fingerprint = recordFingerprint(record);
            if (recordFingerprint(pendingHistory.current.get(id) ?? record) === fingerprint) {
              pendingHistory.current.delete(id);
              rejectedHistory.current.set(id, fingerprint);
            }
            pushAttempts.current.delete(id);
            console.warn("Match history record was rejected and will not be retried.", {
              id,
              code: result.code,
              error: result.error,
            });
            continue;
          }
          const attempts = (pushAttempts.current.get(id) ?? 0) + 1;
          pushAttempts.current.set(id, attempts);
          if (attempts < HISTORY_PUSH_RETRY_LIMIT && navigator.onLine) {
            if (pushTimer.current !== null) window.clearTimeout(pushTimer.current);
            pushTimer.current = window.setTimeout(() => {
              pushTimer.current = null;
              void pushPendingHistory();
            }, HISTORY_PUSH_RETRY_MS * 2 ** Math.min(5, attempts - 1));
          }
          return;
        }
        if (activeUserId.current !== userId) return;
        const currentPending = pendingHistory.current.get(id);
        if (
          currentPending
          && recordFingerprint(currentPending) === recordFingerprint(record)
        ) {
          pendingHistory.current.delete(id);
        }
        pushAttempts.current.delete(id);
        rejectedHistory.current.delete(id);
      }
    } catch {
      const firstPendingId = pendingHistory.current.keys().next().value as string | undefined;
      const attempts = firstPendingId
        ? (pushAttempts.current.get(firstPendingId) ?? 0) + 1
        : HISTORY_PUSH_RETRY_LIMIT;
      if (firstPendingId) pushAttempts.current.set(firstPendingId, attempts);
      if (pendingHistory.current.size > 0 && attempts < HISTORY_PUSH_RETRY_LIMIT && navigator.onLine) {
        if (pushTimer.current !== null) window.clearTimeout(pushTimer.current);
        pushTimer.current = window.setTimeout(() => {
          pushTimer.current = null;
          void pushPendingHistory();
        }, HISTORY_PUSH_RETRY_MS * 2 ** Math.min(5, attempts - 1));
      }
      return;
    } finally {
      pushing.current = false;
    }

    if (activeUserId.current === userId && pendingHistory.current.size > 0 && pushTimer.current === null) {
      void pushPendingHistory();
    }
  }, [accountDataReady, accountId, refreshHistory,invalidateAccountSession]);

  useEffect(() => {
    if (!accountId || !accountDataReady) {
      activeUserId.current = "";
      publishArchiveStatus("","loading");
      resetVersion.current = 0;
      observedHistory.current = null;
      pendingHistory.current.clear();
      rejectedHistory.current.clear();
      pushAttempts.current.clear();
      requestSequence.current += 1;
      if (pushTimer.current !== null) {
        window.clearTimeout(pushTimer.current);
        pushTimer.current = null;
      }
      return;
    }

    if (activeUserId.current !== accountId) {
      activeUserId.current = accountId;
      historyRevision.current=null;acknowledgedHistory.current=[];
      publishArchiveStatus(accountId,"loading");
      resetVersion.current = 0;
      observedHistory.current = historyFingerprints(historyRef.current);
      pendingHistory.current.clear();
      rejectedHistory.current.clear();
      pushAttempts.current.clear();
      requestSequence.current += 1;
    }

    void refreshHistory().then(() => {
      if (pendingHistory.current.size > 0) void pushPendingHistory();
    });
  }, [accountDataReady, accountId, pushPendingHistory, refreshHistory]);

  useEffect(() => {
    if (!accountId || !accountDataReady) return;
    const previous = observedHistory.current;
    const next = historyFingerprints(history);
    observedHistory.current = next;
    if (!previous) return;

    const archiveWasTruncated = [...previous.keys()].some(
      (id) => !next.has(id) && !pendingHistory.current.has(id),
    );
    let changed = false;
    for (const record of history) {
      const fingerprint = recordFingerprint(record);
      if (previous.get(record.id) === fingerprint) continue;
      if (rejectedHistory.current.get(record.id) === fingerprint) continue;
      rejectedHistory.current.delete(record.id);
      pendingHistory.current.set(record.id, record);
      changed = true;
    }
    if (!changed) {
      // Generic account recovery responses intentionally contain only a small
      // recent-history window. If one temporarily replaces the runtime archive,
      // immediately restore the complete archive from the history endpoint.
      if (archiveWasTruncated && navigator.onLine) void refreshHistory();
      return;
    }

    if (pushTimer.current !== null) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => {
      pushTimer.current = null;
      void pushPendingHistory();
    }, 0);
  }, [accountDataReady, accountId, history, pushPendingHistory, refreshHistory]);

  useEffect(() => {
    if (!accountId || !accountDataReady) return;
    let lastRefreshAt = 0;
    const refreshWhenUsable = () => {
      if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastRefreshAt >= HISTORY_REFRESH_INTERVAL_MS) {
        lastRefreshAt = Date.now();
        void refreshHistory().then(() => {
          if (pendingHistory.current.size > 0) void pushPendingHistory();
        });
      }
    };
    const interval = window.setInterval(
      refreshWhenUsable,
      HISTORY_REFRESH_INTERVAL_MS,
    );
    addEventListener("focus", refreshWhenUsable);
    const offline=()=>publishArchiveStatus(accountId,"unavailable");
    addEventListener("online", refreshWhenUsable);
    addEventListener("offline",offline);
    document.addEventListener("visibilitychange", refreshWhenUsable);
    return () => {
      requestSequence.current += 1;
      window.clearInterval(interval);
      removeEventListener("focus", refreshWhenUsable);
      removeEventListener("online", refreshWhenUsable);
      removeEventListener("offline",offline);
      document.removeEventListener("visibilitychange", refreshWhenUsable);
    };
  }, [accountDataReady, accountId, pushPendingHistory, refreshHistory]);

  useEffect(() => () => {
    if (pushTimer.current !== null) window.clearTimeout(pushTimer.current);
  }, []);

  return null;
}
