"use client";

import { cachedResponse, invalidateResponse } from "../../lib/response-cache";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  createEmptyAccountSnapshot,
  createRegistrationSnapshot,
  DEFAULT_APP_SETTINGS,
  DEFAULT_BRAWLER_PROFILE,
  EMPTY_LIFETIME_MATCH_STATS,
  MAX_MATCH_RECORDS,
  mergeSnapshots,
  normalizeLifetimeMatchStats,
  normalizeSnapshot,
  recoverableTrainingMatch,
  selectSnapshot,
  toCloudSnapshot,
} from "../../lib/persistence";
import { createAppStateStore, selectAppFields } from "../../lib/app-state-store";
import { normalizeCollection } from "../../lib/collection";
import {
  buildChangedAccountSyncRequests,
  changedAccountEntityKeys,
  clearAccountResetReload,
  isAccountCacheDirty,
  isAccountCacheStaleAfterReset,
  readAccountCache,
  readAccountResetReloadScope,
  reconcileRemoteAccountState,
  recoverCachedCollectionWithoutServerEntity,
  removeAccountCache,
  resolveEntityConflicts,
  retryDelayMs,
  writeAccountCache,
} from "../../lib/account-sync";
import { summarizeGuestData } from "../../lib/guest-data";
import { accountMatchSessionHref } from "../../lib/account-match-session";
import { selectJoinSeatPlayerId } from "../../lib/room-join-session";
import { readJsonResponse } from "../../lib/json-response";
import { completedMatchKey, hasRecordableMatchDetails, isCompletedSeriesResult, isFreshCompletedMatchResult } from "../../lib/match-result-navigation";
import { MATCH_SESSION_REPLACED_EVENT, MATCH_UPDATE_EVENT } from "../../lib/match-state-events";
import {
  identityStoredValue,
  normalizeStoredBoolean,
  normalizeStoredBuilderDeck,
  normalizeStoredCompendiumTab,
  normalizeStoredDecks,
  normalizeStoredDeletedDecks,
  normalizeStoredFormat,
  normalizeStoredHistory,
  normalizeStoredJoinCode,
  normalizeStoredMatch,
  normalizeStoredMatchMode,
  normalizeStoredNumber,
  normalizeStoredPlayerId,
  normalizeStoredProfile,
  normalizeStoredReplay,
  normalizeStoredSettings,
  normalizeStoredText,
} from "../../lib/local-storage-normalization";

const STORAGE_EVENT = "bbp-storage-status";
const AUTO_SYNC_DELAY_MS = 500;
const DURABLE_DIRTY_DELAY_MS = 100;
const TRAINING_CHECKPOINT_INTERVAL_MS = 15_000;
const ACCOUNT_MATCH_REFRESH_INTERVAL_MS = 15_000;
const MATCH_CAPABILITY_STORAGE_KEY = "bbp-match-capability-v2";
const MATCH_CONTROLLER_STORAGE_KEY = "bbp-match-controller-v1";
const defaults = {
  profile: DEFAULT_BRAWLER_PROFILE,
  settings: DEFAULT_APP_SETTINGS,
};
const paths = { entry: "/", dashboard: "/", decks: "/decks", "deck-detail": "/decks", builder: "/builder/new", compendium: "/compendium", collection: "/collection", play: "/play", lobby: "/play/lobby", placement: "/play/match", match: "/play/match", result: "/play/result", history: "/profile/records", profile: "/profile", settings: "/settings", admin: "/admin" };

let storageReportTimer = null;
let pendingStorageDetail = null;

function clearBrowserMatchCredentials() {
  try {
    sessionStorage.removeItem(MATCH_CAPABILITY_STORAGE_KEY);
    sessionStorage.removeItem(MATCH_CONTROLLER_STORAGE_KEY);
  } catch {}
}

export function routeForPath(pathname) {
  const [first, second] = pathname.split("/").filter(Boolean);
  if (!first) return "dashboard";
  if (first === "decks") return second ? "deck-detail" : "decks";
  if (first === "builder") return "builder";
  if (first === "compendium") return "compendium";
  if (first === "collection") return "collection";
  if (first === "admin") return "admin";
  if (first === "history") return "history";
  if (["dashboard", "profile", "settings"].includes(first)) return first;
  if (first === "play") return second === "lobby" ? "lobby" : second === "match" ? "match" : second === "result" ? "result" : "play";
  return "dashboard";
}

function dispatchStorage(detail) {
  window.dispatchEvent(new CustomEvent(STORAGE_EVENT, { detail }));
}

function reportStorage(detail) {
  if (detail.status === "error") {
    if (storageReportTimer) clearTimeout(storageReportTimer);
    pendingStorageDetail = null;
    dispatchStorage(detail);
    return;
  }
  pendingStorageDetail = detail;
  if (storageReportTimer) clearTimeout(storageReportTimer);
  storageReportTimer = setTimeout(() => {
    if (pendingStorageDetail) dispatchStorage(pendingStorageDetail);
    pendingStorageDetail = null;
    storageReportTimer = null;
  }, 250);
}

const LOCAL_SNAPSHOT_KEYS = {
  profile: "bbp-profile",
  decks: "bbp-decks-complete-set-v4",
  deletedDecks: "bbp-deleted-decks-v1",
  history: "bbp-history",
  lifetimeStats: "bbp-lifetime-match-stats-v1",
  settings: "bbp-settings",
  selectedDeckId: "bbp-selected-deck-v1",
  builderDeck: "bbp-builder-draft-v1",
  format: "bbp-match-format-v1",
  matchMode: "bbp-match-mode-v1",
  match: "bbp-active-match-v1",
  online: "bbp-active-match-online-v1",
  playerId: "bbp-player-id",
  updatedAt: "bbp-local-modified-at-v1",
};

function readGuestSnapshot(fallback) {
  try {
    const stored = {};
    for (const [field, key] of Object.entries(LOCAL_SNAPSHOT_KEYS)) {
      const value = localStorage.getItem(key);
      if (value !== null) stored[field] = JSON.parse(value);
    }
    return normalizeSnapshot({
      ...fallback,
      ...stored,
      profile: { ...normalizeStoredProfile(stored.profile ?? fallback.profile), signedIn: false },
      decks: normalizeStoredDecks(stored.decks ?? fallback.decks),
      deletedDecks: normalizeStoredDeletedDecks(stored.deletedDecks ?? fallback.deletedDecks),
      history: normalizeStoredHistory(stored.history ?? fallback.history),
      settings: normalizeStoredSettings(stored.settings ?? fallback.settings),
      selectedDeckId: normalizeStoredText(stored.selectedDeckId ?? fallback.selectedDeckId),
      builderDeck: normalizeStoredBuilderDeck(stored.builderDeck ?? fallback.builderDeck),
      format: normalizeStoredFormat(stored.format ?? fallback.format),
      matchMode: normalizeStoredMatchMode(stored.matchMode ?? fallback.matchMode),
      match: normalizeStoredMatch(stored.match ?? fallback.match),
      online: normalizeStoredBoolean(stored.online ?? fallback.online),
      playerId: normalizeStoredPlayerId(stored.playerId ?? fallback.playerId),
      updatedAt: normalizeStoredNumber(stored.updatedAt ?? fallback.updatedAt),
    }, fallback);
  } catch {
    return fallback;
  }
}

function useStoredState(key, initial, options = {}) {
  const { restoreEnabled = true, storage = "local", debounceMs = 500, report = true, migrateFromLocal = false, writeEnabled = true, normalize = identityStoredValue } = options;
  const initialRef = useRef(initial);
  const [value, setValue] = useState(initial);
  const [ready, setReady] = useState(false);
  const lastSerialized = useRef(null);
  const blocked = useRef(false);
  const restored = useRef(false);
  const pendingWrite = useRef(null);
  const updateValue = useCallback((update) => {
    restored.current = true;
    setReady(true);
    setValue(update);
  }, []);

  useEffect(() => {
    if (!restoreEnabled || restored.current) return;
    const id = setTimeout(() => {
      if (restored.current) return;
      restored.current = true;
      try {
        const store = storage === "session" ? sessionStorage : localStorage;
        let saved = store.getItem(key);
        if (saved === null && storage === "session" && migrateFromLocal) {
          saved = localStorage.getItem(key);
          if (saved !== null) {
            store.setItem(key, saved);
            localStorage.removeItem(key);
          }
        }
        if (saved !== null) {
          const normalized = normalize(JSON.parse(saved));
          lastSerialized.current = JSON.stringify(normalized);
          setValue(normalized);
        } else {
          lastSerialized.current = JSON.stringify(initialRef.current);
        }
      } catch (error) {
        blocked.current = true;
        reportStorage({ status: "error", message: error instanceof SyntaxError ? "Saved browser data is corrupted. It has not been overwritten." : "Browser storage is unavailable. Changes may be lost when this tab closes.", savedAt: null });
      }
      setReady(true);
    }, 0);
    return () => clearTimeout(id);
  }, [key, migrateFromLocal, normalize, restoreEnabled, storage]);

  useEffect(() => {
    pendingWrite.current = null;
    if (!ready || blocked.current || !writeEnabled) return;
    const write = () => {
      try {
        // Serialize only the latest settled value, including an immediate lifecycle flush.
        const serialized = JSON.stringify(value);
        if (serialized === lastSerialized.current) return;
        const store = storage === "session" ? sessionStorage : localStorage;
        store.setItem(key, serialized);
        lastSerialized.current = serialized;
        if (report) reportStorage({ status: "saved", message: "Saved on this device after changes settled.", savedAt: Date.now() });
      } catch {
        reportStorage({ status: "error", message: "The latest browser changes could not be saved.", savedAt: null });
      }
    };
    const id = setTimeout(() => { write(); pendingWrite.current = null; }, debounceMs);
    pendingWrite.current = () => { clearTimeout(id); write(); pendingWrite.current = null; };
    return () => { clearTimeout(id); };
  }, [debounceMs, key, ready, report, storage, value, writeEnabled]);
  useEffect(() => {
    const flush = () => pendingWrite.current?.();
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { flush(); removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  return [value, updateValue, ready];
}

let appliedOverrideSignature = "[]";

const Context = createContext(null);
export function useAppFields(fields) {
  const store = useContext(Context);
  if (!store) throw new Error("useAppFields must be used inside AppProvider.");
  const fieldKey = fields?.join("|") ?? "*";
  const getSelection = useMemo(() => {
    const keys = fieldKey === "*" ? null : fieldKey.split("|");
    return keys ? selectAppFields(store.getSnapshot, keys) : store.getSnapshot;
  }, [fieldKey, store]);
  return useSyncExternalStore(store.subscribe, getSelection, getSelection);
}

export function useApp() {
  return useAppFields();
}

export function AppProvider({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const route = routeForPath(pathname);
  const [authUser, setAuthUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [initialAuth, setInitialAuth] = useState(null);
  const [historyRequested, setHistoryRequested] = useState(false);
  const [persistenceScope, setPersistenceScope] = useState("checking");
  const [accountDataReady, setAccountDataReady] = useState(false);
  const writeLocal = persistenceScope === "local";
  const [profile, setProfile, profileReady] = useStoredState("bbp-profile", defaults.profile, { normalize: normalizeStoredProfile, writeEnabled: writeLocal });
  const [decks, setStoredDecks, decksReady] = useStoredState("bbp-decks-complete-set-v4", [], { debounceMs: 750, normalize: normalizeStoredDecks, writeEnabled: writeLocal });
  const [deletedDecks, setDeletedDecks, deletedDecksReady] = useStoredState("bbp-deleted-decks-v1", [], { debounceMs: 750, normalize: normalizeStoredDeletedDecks, report: false, writeEnabled: writeLocal });
  const [lifetimeStats, setLifetimeStats, lifetimeStatsReady] = useStoredState("bbp-lifetime-match-stats-v1", EMPTY_LIFETIME_MATCH_STATS, { debounceMs: 500, normalize: normalizeLifetimeMatchStats, writeEnabled: writeLocal });
  const [settings, setSettings, settingsReady] = useStoredState("bbp-settings", defaults.settings, { normalize: normalizeStoredSettings, writeEnabled: writeLocal });
  const [selectedDeckId, setSelectedDeckId, selectedDeckReady] = useStoredState("bbp-selected-deck-v1", "", { debounceMs: 300, normalize: normalizeStoredText, writeEnabled: writeLocal });
  const [builderDeck, setBuilderDeck, builderReady] = useStoredState("bbp-builder-draft-v1", null, { debounceMs: 750, normalize: normalizeStoredBuilderDeck, writeEnabled: writeLocal });
  const [deckQuery, setDeckQuery, deckQueryReady] = useStoredState("bbp-deck-query-v1", "", { storage: "session", debounceMs: 500, normalize: normalizeStoredText, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [compendiumQuery, setCompendiumQuery, compendiumQueryReady] = useStoredState("bbp-compendium-query-v1", "", { storage: "session", debounceMs: 500, normalize: normalizeStoredText, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [compendiumTab, setCompendiumTab, compendiumTabReady] = useStoredState("bbp-compendium-tab-v1", "cards", { storage: "session", debounceMs: 300, normalize: normalizeStoredCompendiumTab, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [format, setFormat, formatReady] = useStoredState("bbp-match-format-v1", "bo1", { debounceMs: 300, normalize: normalizeStoredFormat, writeEnabled: writeLocal });
  const [matchMode, setMatchMode, matchModeReady] = useStoredState("bbp-match-mode-v1", "solo", { debounceMs: 300, normalize: normalizeStoredMatchMode, writeEnabled: writeLocal });
  const [joinCode, setJoinCode, joinCodeReady] = useStoredState("bbp-join-code-v1", "", { storage: "session", debounceMs: 300, normalize: normalizeStoredJoinCode, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [match, setMatch, matchReady] = useStoredState("bbp-active-match-v1", null, { debounceMs: 300, normalize: normalizeStoredMatch, report: false, writeEnabled: writeLocal });
  const restoreHistory = historyRequested || Boolean(initialAuth?.result?.user) || Boolean(match) || ["dashboard", "history", "profile", "play", "lobby", "match", "result"].includes(route);
  const [history, setHistory, historyReady] = useStoredState("bbp-history", [], { debounceMs: 750, normalize: normalizeStoredHistory, restoreEnabled: restoreHistory, writeEnabled: writeLocal });
  const [online, setOnline, onlineReady] = useStoredState("bbp-active-match-online-v1", false, { debounceMs: 300, normalize: normalizeStoredBoolean, report: false, writeEnabled: writeLocal });
  const restoreReplay = pathname.startsWith("/history");
  const [replay, setReplay, replayReady] = useStoredState("bbp-open-replay-v1", null, { storage: "session", debounceMs: 300, normalize: normalizeStoredReplay, restoreEnabled: restoreReplay, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [replayIndex, setReplayIndex, replayIndexReady] = useStoredState("bbp-replay-index-v1", 0, { storage: "session", debounceMs: 250, normalize: normalizeStoredNumber, report: false, migrateFromLocal: true, writeEnabled: writeLocal });
  const [playerId, setPlayerId, playerReady] = useStoredState("bbp-player-id", "player", { debounceMs: 300, normalize: normalizeStoredPlayerId, report: false, writeEnabled: writeLocal });
  const [collection, setCollectionState] = useState({});
  const [completedTrainingMatchIds, setCompletedTrainingMatchIds] = useState([]);
  const setCollection = useCallback((update) => {
    setCollectionState((current) => normalizeCollection(typeof update === "function" ? update(current) : update));
  }, []);
  const [matchCapability, setMatchCapability, capabilityReady] = useStoredState(MATCH_CAPABILITY_STORAGE_KEY, "", { storage: "session", debounceMs: 100, normalize: normalizeStoredText, report: false, migrateFromLocal: true, writeEnabled: true });
  const [matchControllerId, setMatchControllerId, controllerReady] = useStoredState(MATCH_CONTROLLER_STORAGE_KEY, "", { storage: "session", debounceMs: 100, normalize: normalizeStoredText, report: false, writeEnabled: true });
  const [modifiedAt, setModifiedAt, modifiedReady] = useStoredState("bbp-local-modified-at-v1", 0, { debounceMs: 500, normalize: normalizeStoredNumber, report: false, writeEnabled: writeLocal });
  const decksRef = useRef(decks);
  useEffect(() => { decksRef.current = decks; }, [decks]);
  const setDecks = useCallback((update) => {
    const current = decksRef.current;
    const next = typeof update === "function" ? update(current) : update;
    const nextIds = new Set(next.map((deck) => deck.id));
    const removed = current.filter((deck) => !nextIds.has(deck.id));
    decksRef.current = next;
    if (removed.length || next.length) {
      const deletedAt = new Date().toISOString();
      setDeletedDecks((items) => {
        const tombstones = new Map(items.map((item) => [item.id, item]));
        for (const deck of removed) tombstones.set(deck.id, { id: deck.id, deletedAt });
        for (const deck of next) tombstones.delete(deck.id);
        return [...tombstones.values()]
          .sort((left, right) => Date.parse(right.deletedAt) - Date.parse(left.deletedAt))
          .slice(0, 200);
      });
    }
    setStoredDecks(next);
  }, [setDeletedDecks, setStoredDecks]);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [syncStatus, setSyncStatus] = useState("checking");
  const [storageHealth, setStorageHealth] = useState({ status: "checking", message: "Checking whether this browser can save data…", savedAt: null });
  const [matchError, setMatchError] = useState("");
  const [accountMatchSessions, setAccountMatchSessions] = useState([]);
  const [accountMatchSessionsLoading, setAccountMatchSessionsLoading] = useState(false);
  const [accountMatchSessionsError, setAccountMatchSessionsError] = useState("");
  const [resumingMatchCode, setResumingMatchCode] = useState("");
  const [toast, setToast] = useState("");
  const [accountPrompt, setAccountPrompt] = useState(null);
  const [accountAccessMode, setAccountAccessMode] = useState(null);
  const [catalogueRevision, setCatalogueRevision] = useState(0);
  const snapshotRef = useRef(null);
  const booted = useRef(false);
  const initialAuthRequest = useRef(null);
  const mounted = useRef(false);
  const applying = useRef(false);
  const cloudLoaded = useRef(false);
  const accountRevisions = useRef({});
  const accountResetVersion = useRef(0);
  const guestSnapshot = useRef(null);
  const syncing = useRef(false);
  const syncRequested = useRef(false);
  const syncRunner = useRef(null);
  const retryTimer = useRef(null);
  const retryAttempt = useRef(0);
  const localVersion = useRef(0);
  const acknowledgedVersion = useRef(0);
  const acknowledgedSnapshot = useRef(null);
  const pendingEntityKeys = useRef(null);
  const acknowledgedHistoryIds = useRef(null);
  const activeAccountId = useRef("");
  const accountMatchRefreshRequest = useRef(0);
  const resumingMatchRef = useRef("");
  const accountRefreshInFlight = useRef(null);
  const durableFingerprint = useRef(null);
  const trainingCheckpointFingerprint = useRef(null);
  const trainingCheckpointTimer = useRef(null);
  const promptedAccountMoments = useRef(new Set());
  const lastObservedResultMatch = useRef(null);
  const ready = [profileReady, decksReady, deletedDecksReady, (!restoreHistory || historyReady), lifetimeStatsReady, settingsReady, selectedDeckReady, builderReady, deckQueryReady, compendiumQueryReady, compendiumTabReady, formatReady, matchModeReady, joinCodeReady, matchReady, onlineReady, (!restoreReplay || replayReady), replayIndexReady, playerReady, capabilityReady, controllerReady, modifiedReady].every(Boolean);
  const selectedDeck = decks.find((deck) => deck.id === selectedDeckId) ?? decks[0];
  const notify = useCallback((message) => setToast(message), []);
  const promptAccount = useCallback((reason) => {
    if (!authUser) setAccountPrompt(reason);
  }, [authUser]);
  const dismissAccountPrompt = useCallback(() => setAccountPrompt(null), []);
  const requestAccountAccess = useCallback((mode) => {
    setHistoryRequested(true);
    setAccountPrompt(null);
    setAccountAccessMode(mode);
  }, []);
  const closeAccountAccess = useCallback(() => setAccountAccessMode(null), []);

  const refreshAccountMatchSessions = useCallback(async () => {
    if (!authUser) {
      accountMatchRefreshRequest.current += 1;
      setAccountMatchSessions([]);
      setAccountMatchSessionsError("");
      setAccountMatchSessionsLoading(false);
      return [];
    }
    const requestId = ++accountMatchRefreshRequest.current;
    setAccountMatchSessionsLoading(true);
    try {
      const presentedSeatHeaders = online && match?.code && playerId && matchCapability && matchControllerId
        ? {
            "x-match-code": match.code,
            "x-match-player": playerId,
            "x-match-capability": matchCapability,
            "x-match-controller": matchControllerId,
          }
        : undefined;
      const response = await fetch("/api/game/active", {
        cache: "no-store",
        credentials: "same-origin",
        headers: presentedSeatHeaders,
        signal: AbortSignal.timeout(12_000),
      });
      const result = await readJsonResponse(response, "Active matches returned an invalid response.");
      if (!response.ok || !Array.isArray(result.sessions)) {
        throw new Error(result.error ?? "Active matches could not be loaded.");
      }
      if (requestId === accountMatchRefreshRequest.current) {
        setAccountMatchSessions(result.sessions);
        setAccountMatchSessionsError("");
      }
      return result.sessions;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Active matches could not be loaded.";
      if (requestId === accountMatchRefreshRequest.current) setAccountMatchSessionsError(message);
      return [];
    } finally {
      if (requestId === accountMatchRefreshRequest.current) setAccountMatchSessionsLoading(false);
    }
  }, [authUser, match?.code, matchCapability, matchControllerId, online, playerId]);

  const snapshot = useMemo(() => ({ schemaVersion: 1, updatedAt: modifiedAt, profile, decks, deletedDecks, history: history.slice(0, MAX_MATCH_RECORDS), lifetimeStats, settings, route, selectedDeckId, builderDeck, deckQuery, compendiumQuery, compendiumTab, format, matchMode, joinCode, match, online, selectedCore: "", logFilter: "all", replay, replayIndex, playerId, completedTrainingMatchIds, collection }), [builderDeck, collection, completedTrainingMatchIds, compendiumQuery, compendiumTab, deckQuery, decks, deletedDecks, format, history, joinCode, lifetimeStats, match, matchMode, modifiedAt, online, playerId, profile, replay, replayIndex, route, selectedDeckId, settings]);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  const guestData = useMemo(
    () => summarizeGuestData({ profile, decks, history, settings, builderDeck, match }),
    [builderDeck, decks, history, match, profile, settings],
  );

  const activeTrainingMatch = recoverableTrainingMatch(match, online);
  const activeTrainingMatchId = activeTrainingMatch?.id ?? "";
  const activeTrainingPlayerId = activeTrainingMatch ? playerId : "";
  const durableStateFingerprint = useMemo(() => ({
    profile,
    decks,
    deletedDecks,
    settings,
    selectedDeckId,
    builderDeck,
    format,
    matchMode,
    activeTrainingMatchId,
    activeTrainingPlayerId,
    completedTrainingMatchIds,
    collection,
  }), [activeTrainingMatchId, builderDeck, collection, completedTrainingMatchIds, decks, deletedDecks, format, matchMode, activeTrainingPlayerId, profile, selectedDeckId, settings]);
  const trainingStateFingerprint = useMemo(
    () => activeTrainingMatch ? JSON.stringify({
      id: activeTrainingMatch.id,
      version: activeTrainingMatch.version,
      phase: activeTrainingMatch.phase,
      turn: activeTrainingMatch.turn,
      round: activeTrainingMatch.round,
    }) : "",
    [activeTrainingMatch],
  );

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const eligibleDeckIds = new Set(
      decks
        .filter((deck) => deck.visibility === "Public")
        .map((deck) => deck.id),
    );
    setProfile((current) => {
      const selected = Array.isArray(current.showcaseDeckIds)
        ? current.showcaseDeckIds
        : [];
      const eligible = selected.filter((id) => eligibleDeckIds.has(id)).slice(0, 3);
      if (
        selected.length === eligible.length &&
        selected.every((id, index) => id === eligible[index])
      ) {
        return current;
      }
      return { ...current, showcaseDeckIds: eligible };
    });
  }, [decks, ready, setProfile]);

  useEffect(() => {
    const listener = (event) => setStorageHealth(event.detail);
    addEventListener(STORAGE_EVENT, listener);
    return () => removeEventListener(STORAGE_EVENT, listener);
  }, []);
  useEffect(() => {
    if (ready && writeLocal && storageHealth.status === "checking") setStorageHealth({ status: "ready", message: "Local storage is ready. Changes are saved after a short pause.", savedAt: null });
  }, [ready, storageHealth.status, writeLocal]);
  useEffect(() => {
    if (ready && playerId === "player") setPlayerId(crypto.randomUUID?.() ?? `player-${Date.now().toString(36)}`);
  }, [playerId, ready, setPlayerId]);
  useEffect(() => {
    if (ready && matchCapability && !matchControllerId) setMatchControllerId(crypto.randomUUID());
  }, [matchCapability, matchControllerId, ready, setMatchControllerId]);
  useEffect(() => {
    if (!ready || !writeLocal) return;
    try {
      const serialized = JSON.stringify(route);
      if (localStorage.getItem("bbp-route-v1") !== serialized) localStorage.setItem("bbp-route-v1", serialized);
    } catch {}
  }, [ready, route, writeLocal]);
  useEffect(() => {
    if (!writeLocal) return;
    const listener = (event) => {
      if (event.storageArea !== localStorage) return;
      try {
        if (event.key === "bbp-active-match-v1") {
          const next = JSON.parse(event.newValue || "null");
          setMatch((current) => current?.id === next?.id && current?.version === next?.version ? current : next);
        }
        if (event.key === "bbp-active-match-online-v1") setOnline(JSON.parse(event.newValue || "false"));
      } catch {}
    };
    addEventListener("storage", listener);
    return () => removeEventListener("storage", listener);
  }, [setMatch, setOnline, writeLocal]);
  useEffect(() => {
    const listener = (event) => {
      const next = event.detail;
      if (!next) return;
      setMatch((current) => (
        current?.id === next.id && current?.version === next.version ? current : next
      ));
    };
    addEventListener(MATCH_UPDATE_EVENT, listener);
    return () => removeEventListener(MATCH_UPDATE_EVENT, listener);
  }, [setMatch]);
  useEffect(() => {
    if (!ready || !accountDataReady || !authUser) {
      if (!authUser) {
        accountMatchRefreshRequest.current += 1;
        setAccountMatchSessions([]);
        setAccountMatchSessionsError("");
        setAccountMatchSessionsLoading(false);
      }
      return;
    }
    let lastRefreshAt = 0;
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastRefreshAt >= ACCOUNT_MATCH_REFRESH_INTERVAL_MS) {
        lastRefreshAt = Date.now();
        void refreshAccountMatchSessions();
      }
    };
    refresh();
    const interval = window.setInterval(refresh, ACCOUNT_MATCH_REFRESH_INTERVAL_MS);
    addEventListener("focus", refresh);
    addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      removeEventListener("focus", refresh);
      removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [accountDataReady, authUser, ready, refreshAccountMatchSessions]);
  useEffect(() => {
    const listener = () => {
      clearBrowserMatchCredentials();
      setMatchCapability("");
      setMatchControllerId("");
      if (authUser) {
        setMatch(null);
        setOnline(false);
        notify("This match was resumed in another session.");
        void refreshAccountMatchSessions();
        router.push("/dashboard");
      } else {
        notify("This match is active in another browser tab.");
      }
    };
    addEventListener(MATCH_SESSION_REPLACED_EVENT, listener);
    return () => removeEventListener(MATCH_SESSION_REPLACED_EVENT, listener);
  }, [authUser, notify, refreshAccountMatchSessions, router, setMatch, setMatchCapability, setMatchControllerId, setOnline]);
  useEffect(() => {
    document.documentElement.dataset.contrast = settings.highContrast ? "high" : "normal";
    document.documentElement.dataset.motion = settings.reducedMotion ? "reduced" : "full";
    const textScale = Math.min(140, Math.max(80, Number(settings.textScale) || 100));
    const previewScale = Math.min(140, Math.max(80, Number(settings.cardScale) || 100));
    document.documentElement.style.fontSize = `${textScale}%`;
    document.documentElement.style.setProperty("--preview-scale", String(previewScale / 100));
  }, [
    settings.cardScale,
    settings.highContrast,
    settings.reducedMotion,
    settings.textScale,
  ]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (!ready || !["dashboard", "decks", "deck-detail", "builder", "compendium", "collection", "play", "lobby", "match", "result", "admin"].includes(route)) return;
    let active = true;
    const refreshCatalogue = async () => {
      try {
        const result = await cachedResponse("card-overrides", "/api/card-overrides");
        if (!active || !Array.isArray(result.overrides)) return;
        const rollingOverrides = Array.isArray(result.rollingOverrides) ? result.rollingOverrides : [];
        const signature = JSON.stringify([result.overrides, rollingOverrides]);
        if (signature === appliedOverrideSignature) return;
        const data = await import("../../lib/data");
        if (!active) return;
        data.applyCardOverrides(result.overrides);
        data.applyBakuganRollingOverrides(rollingOverrides);
        appliedOverrideSignature = signature;
        if (active) setCatalogueRevision((value) => value + 1);
      } catch {}
    };
    void refreshCatalogue();
    const listener = () => { invalidateResponse("card-overrides"); void refreshCatalogue(); };
    addEventListener("bbp-card-overrides-updated", listener);
    return () => {
      active = false;
      removeEventListener("bbp-card-overrides-updated", listener);
    };
  }, [ready, route]);

  const applySnapshot = useCallback((incoming, signedIn = false) => {
    const fallback = snapshotRef.current;
    if (!fallback) return;
    const next = normalizeSnapshot(incoming, fallback);
    snapshotRef.current = next;
    applying.current = true;
    setProfile({ ...next.profile, signedIn: signedIn || next.profile.signedIn });
    decksRef.current = next.decks;
    setStoredDecks(next.decks); setDeletedDecks(next.deletedDecks ?? []); setHistory(next.history); setLifetimeStats(normalizeLifetimeMatchStats(next.lifetimeStats)); setSettings(next.settings); setSelectedDeckId(next.selectedDeckId);
    setBuilderDeck(next.builderDeck); setDeckQuery(next.deckQuery); setCompendiumQuery(next.compendiumQuery); setCompendiumTab(next.compendiumTab);
    setFormat(next.format); setMatchMode(next.matchMode); setJoinCode(next.joinCode); setMatch(next.match); setOnline(next.online);
    if (restoreReplay || replayReady || next.replay) setReplay(next.replay);
    setReplayIndex(next.replayIndex); setPlayerId(next.playerId); setModifiedAt(next.updatedAt);
    setCompletedTrainingMatchIds(next.completedTrainingMatchIds ?? []);
    setCollection(next.collection);
    setTimeout(() => { applying.current = false; }, 120);
  }, [replayReady, restoreReplay, setBuilderDeck, setCollection, setCompendiumQuery, setCompendiumTab, setCompletedTrainingMatchIds, setDeckQuery, setDeletedDecks, setStoredDecks, setFormat, setHistory, setJoinCode, setLifetimeStats, setMatch, setMatchMode, setModifiedAt, setOnline, setPlayerId, setProfile, setReplay, setReplayIndex, setSelectedDeckId, setSettings]);

  const persistAccountRecovery = useCallback((userId, data = snapshotRef.current) => {
    if (!userId || !data) return false;
    try {
      if (readAccountResetReloadScope(localStorage, userId)) return false;
      writeAccountCache(localStorage, {
        userId,
        snapshot: toCloudSnapshot(data),
        pendingEntityKeys: changedAccountEntityKeys(
          data,
          acknowledgedSnapshot.current,
        ),
        acknowledgedHistoryIds: (acknowledgedSnapshot.current?.history ?? []).map(
          (record) => record.id,
        ),
        revisions: accountRevisions.current,
        resetVersion: accountResetVersion.current,
        version: localVersion.current,
        acknowledgedVersion: acknowledgedVersion.current,
      });
      return true;
    } catch {
      reportStorage({
        status: "error",
        message: "Account recovery data could not be saved in this browser.",
        savedAt: null,
      });
      return false;
    }
  }, []);

  const leaveAccountLocally = useCallback((message = "", retainSession = false) => {
    const userId = activeAccountId.current || authUser?.id || "";
    persistAccountRecovery(userId);
    if (retryTimer.current) clearTimeout(retryTimer.current);
    if (retainSession && userId) {
      try { localStorage.setItem("bbp-skipped-account-session-v1", userId); } catch {}
    }
    activeAccountId.current = "";
    cloudLoaded.current = false;
    setAccountDataReady(false);
    setPersistenceScope("local");
    setAuthUser(null);
    if (guestSnapshot.current) applySnapshot(guestSnapshot.current, false);
    setSyncStatus("local");
    setAuthError("");
    if (message) notify(message);
    router.push("/");
  }, [applySnapshot, authUser?.id, notify, persistAccountRecovery, router]);

  const putCloud = useCallback(async (data, baseline) => {
    let latest = { revisions: accountRevisions.current, data: null, errors: [] };
    const batches = buildChangedAccountSyncRequests(
      data,
      baseline,
      accountRevisions.current,
      750_000,
      pendingEntityKeys.current,
    );
    for (const batch of batches) {
      const response = await fetch("/api/user-data", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...batch, resetVersion: accountResetVersion.current }),
      });
      const result = await readJsonResponse(response, "Cloud save returned an invalid response.");
      if (response.status === 401) {
        const error = new Error("Your account session expired. Unsynced changes remain saved in this browser.");
        error.code = "SESSION_EXPIRED";
        throw error;
      }
      if (response.status === 409 && result.resetMismatch) {
        return { ...result, resetMismatch: true };
      }
      if (response.status === 409 && result.data) {
        return { ...result, conflict: true };
      }
      if (!response.ok) {
        const error = new Error(result.error ?? "Could not save cloud data.");
        error.retryAfter = Number(result.retryAfter) || 0;
        throw error;
      }
      latest = {
        ...result,
        errors: [...latest.errors, ...(Array.isArray(result.errors) ? result.errors : [])],
      };
      accountRevisions.current = {
        ...accountRevisions.current,
        ...(result.revisions ?? {}),
      };
    }
    return { ...latest, conflict: false };
  }, []);

  const loadCloud = useCallback(async (strategy = "cloud", user) => {
    if (!user) throw new Error("Sign in is required.");
    activeAccountId.current = user.id;
    cloudLoaded.current = false;
    setSyncStatus("loading");
    const device = snapshotRef.current;
    if (!device) throw new Error("Browser data is still loading.");
    const resetScope = readAccountResetReloadScope(localStorage, user.id);
    // Match history resets preserve unfinished sessions, but do not restore
    // a finished Training result or an old replay from device-local storage.
    const deviceForLoad = resetScope === "all"
      ? { ...device, match: null, online: false, replay: null, replayIndex: 0 }
      : resetScope === "history"
        ? { ...device, match: completedMatchKey(device.match) ? null : device.match, replay: null, replayIndex: 0 }
        : device;
    const cached = resetScope ? null : readAccountCache(localStorage, user.id, deviceForLoad);
    if (cached) {
      accountRevisions.current = cached.revisions;
      localVersion.current = cached.version;
      acknowledgedVersion.current = cached.acknowledgedVersion;
      const cachedCopy = {
        ...selectSnapshot(device, cached.snapshot, "cloud"),
        profile: { ...cached.snapshot.profile, signedIn: true },
      };
      applySnapshot(cachedCopy, true);
      cloudLoaded.current = true;
      // Cache is a preview while the server loads; editing it before the GET
      // completes allows the response to overwrite newly-entered quantities.
    }
    let result = null;
    let loadError = null;
    try {
      const response = await fetch("/api/user-data", {
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      result = await readJsonResponse(response, "Cloud data returned an invalid response.");
      if (response.status === 401) {
        const error = new Error("Your account session expired. Unsynced changes remain saved in this browser.");
        error.code = "SESSION_EXPIRED";
        throw error;
      }
      if (!response.ok) throw new Error(result.error ?? "Could not load cloud data.");
    } catch (error) {
      if (error?.code === "SESSION_EXPIRED") {
        leaveAccountLocally(error.message);
        return null;
      }
      loadError = error;
    }
    // A data reset invalidates even a dirty local account cache. Its data
    // must never be used to recreate deleted server entities.
    const validCache = result && isAccountCacheStaleAfterReset(cached, Number(result.resetVersion ?? 0))
      ? null
      : cached;
    accountResetVersion.current = Number(result?.resetVersion ?? validCache?.resetVersion ?? 0);
    const emptyAccount = createEmptyAccountSnapshot(deviceForLoad, user, result?.updatedAt || Date.now());
    const remote = result?.data ? normalizeSnapshot(result.data, emptyAccount) : null;
    const recoveredCollection = recoverCachedCollectionWithoutServerEntity(validCache, result);
    const cachedDirty = isAccountCacheDirty(validCache);
    accountRevisions.current = cachedDirty
      ? validCache?.revisions ?? {}
      : result?.revisions ?? validCache?.revisions ?? {};
    localVersion.current = validCache?.version ?? 0;
    acknowledgedVersion.current = validCache?.acknowledgedVersion ?? 0;
    const durableAccount = validCache && cachedDirty
      ? validCache.snapshot
      : remote ?? validCache?.snapshot ?? emptyAccount;
    acknowledgedSnapshot.current = remote
      ?? (!cachedDirty ? validCache?.snapshot ?? null : null);
    pendingEntityKeys.current = cachedDirty
      ? validCache?.pendingEntityKeys ?? null
      : null;
    acknowledgedHistoryIds.current = cachedDirty
      ? validCache?.acknowledgedHistoryIds ?? null
      : null;
    const restored = strategy === "merge" && remote
      ? selectSnapshot(deviceForLoad, mergeSnapshots(durableAccount, remote), "cloud")
      : selectSnapshot(deviceForLoad, durableAccount, "cloud");
    const accountCopy = {
      ...restored,
      ...(recoveredCollection ? { collection: recoveredCollection } : {}),
      profile: { ...restored.profile, signedIn: true },
    };
    if (recoveredCollection) {
      // A missing server entity is not proof that a previously saved collection
      // was cleared. Re-send the validCache value under this account's revision.
      localVersion.current = Math.max(localVersion.current, acknowledgedVersion.current) + 1;
      if (pendingEntityKeys.current) {
        pendingEntityKeys.current = [...new Set([...pendingEntityKeys.current, "collection:main"])];
      }
    }
    applySnapshot(accountCopy, true);
    if (resetScope && result) clearAccountResetReload(localStorage, user.id);
    if (!remote && !validCache) {
      localVersion.current = 1;
      acknowledgedVersion.current = 0;
    }
    cloudLoaded.current = true;
    setAccountDataReady(true);
    persistAccountRecovery(user.id, accountCopy);
    if (loadError) {
      setAuthError(loadError instanceof Error ? loadError.message : "Cloud data could not be loaded.");
      setSyncStatus(navigator.onLine ? "error" : "offline");
    } else if (localVersion.current > acknowledgedVersion.current || !remote) {
      setSyncStatus(navigator.onLine ? "saving" : "offline");
      syncRequested.current = true;
      queueMicrotask(() => { void syncRunner.current?.(); });
    } else {
      setAuthError("");
      setSyncStatus("synced");
    }
    return accountCopy;
  }, [applySnapshot, leaveAccountLocally, persistAccountRecovery]);

  const syncToCloud = useCallback(async (force = false) => {
    if (!authUser || !accountDataReady || !ready || applying.current || !cloudLoaded.current) return false;
    if (!force && retryTimer.current) return false;
    if (force && retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    if (force) syncRequested.current = true;
    if (syncing.current) {
      syncRequested.current = true;
      return false;
    }
    if (!force && localVersion.current <= acknowledgedVersion.current) return true;
    if (!navigator.onLine) {
      setSyncStatus("offline");
      return false;
    }
    syncing.current = true;
    try {
      do {
        syncRequested.current = false;
        const current = snapshotRef.current;
        if (!current) return false;
        const targetVersion = localVersion.current;
        const publicDecksChanged = changedAccountEntityKeys(current, acknowledgedSnapshot.current).some(key => key.startsWith("deck:"));
        persistAccountRecovery(authUser.id, current);
        setSyncStatus("saving");
        const saved = await putCloud(current, acknowledgedSnapshot.current);
        if (saved.resetMismatch) {
          // Do not let a stale tab's conflict-resolution logic undo the reset.
          const empty = createEmptyAccountSnapshot(current, authUser, saved.updatedAt || Date.now());
          const remote = saved.data ? normalizeSnapshot(saved.data, empty) : empty;
          const latest = {
            ...selectSnapshot(current, remote, "cloud"),
            profile: { ...remote.profile, signedIn: true },
          };
          accountResetVersion.current = Number(saved.resetVersion ?? 0);
          accountRevisions.current = saved.revisions ?? {};
          acknowledgedSnapshot.current = toCloudSnapshot(latest);
          pendingEntityKeys.current = null;
          acknowledgedHistoryIds.current = null;
          syncRequested.current = false;
          localVersion.current = targetVersion;
          acknowledgedVersion.current = targetVersion;
          applySnapshot(latest, true);
          persistAccountRecovery(authUser.id, latest);
          setAuthError("");
          setSyncStatus("synced");
          return true;
        }
        accountRevisions.current = {
          ...accountRevisions.current,
          ...(saved.revisions ?? {}),
        };
        if (saved.conflict && saved.data) {
          const remote = {
            ...normalizeSnapshot(saved.data, current),
            updatedAt: Number(saved.updatedAt) || saved.data.updatedAt || 0,
          };
          const latestLocal = snapshotRef.current ?? current;
          const localWins = [
            ...(Array.isArray(saved.conflicts) ? saved.conflicts : []),
            ...(pendingEntityKeys.current ?? []),
            ...changedAccountEntityKeys(latestLocal, current),
          ];
          const baseline = acknowledgedSnapshot.current;
          acknowledgedSnapshot.current = remote;
          pendingEntityKeys.current = null;
          acknowledgedHistoryIds.current = null;
          const reconciled = resolveEntityConflicts(
            latestLocal,
            remote,
            [...new Set(localWins)],
            baseline,
          );
          const resolved = {
            ...reconciled,
            profile: { ...reconciled.profile, signedIn: true },
          };
          applySnapshot(resolved, true);
          syncRequested.current = true;
          persistAccountRecovery(authUser.id, resolved);
          continue;
        }
        if (Array.isArray(saved.errors) && saved.errors.length) {
          throw new Error(saved.errors.map((item) => item.error).join(" "));
        }
        if (publicDecksChanged) invalidateResponse("public-decks:");
        if (saved.data) {
          const remote = {
            ...normalizeSnapshot(saved.data, current),
            updatedAt: Number(saved.updatedAt) || saved.data.updatedAt || 0,
          };
          const latestLocal = snapshotRef.current ?? current;
          const localWins = changedAccountEntityKeys(latestLocal, current);
          acknowledgedSnapshot.current = remote;
          pendingEntityKeys.current = null;
          acknowledgedHistoryIds.current = null;
          // Adopt fresh server state for every entity that was not edited while
          // this request was in flight. Otherwise an already-open stale tab can
          // later re-upload an old collection using a newly learned revision.
          const reconciled = reconcileRemoteAccountState(
            latestLocal,
            remote,
            localWins,
          );
          const resolved = {
            ...reconciled,
            profile: { ...reconciled.profile, signedIn: true },
          };
          applySnapshot(resolved, true);
          if (localWins.length || localVersion.current > targetVersion) {
            syncRequested.current = true;
          }
        } else {
          acknowledgedSnapshot.current = toCloudSnapshot(current);
        }
        acknowledgedVersion.current = Math.max(acknowledgedVersion.current, targetVersion);
        retryAttempt.current = 0;
        setAuthError("");
        persistAccountRecovery(authUser.id, snapshotRef.current ?? current);
      } while (
        syncRequested.current ||
        localVersion.current > acknowledgedVersion.current
      );
      setSyncStatus("synced");
      return true;
    } catch (error) {
      if (error?.code === "SESSION_EXPIRED") {
        leaveAccountLocally(error.message);
        return false;
      }
      const message = error instanceof Error ? error.message : "Could not save cloud data.";
      setAuthError(message);
      setSyncStatus(navigator.onLine ? "error" : "offline");
      const delay = retryDelayMs(retryAttempt.current++, Number(error?.retryAfter) || 0);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        void syncRunner.current?.();
      }, delay);
      return false;
    } finally {
      syncing.current = false;
      if (syncRequested.current && navigator.onLine && !retryTimer.current) {
        queueMicrotask(() => { void syncRunner.current?.(); });
      }
    }
  }, [accountDataReady, applySnapshot, authUser, leaveAccountLocally, persistAccountRecovery, putCloud, ready]);
  useEffect(() => {
    syncRunner.current = syncToCloud;
  }, [syncToCloud]);

  const refreshAccountState = useCallback(async () => {
    if (!authUser) return null;
    if (accountRefreshInFlight.current) return accountRefreshInFlight.current;
    const refresh = (async () => {
      if (localVersion.current > acknowledgedVersion.current) {
        await syncRunner.current?.();
      }
      return loadCloud("cloud", authUser);
    })().finally(() => {
      accountRefreshInFlight.current = null;
    });
    accountRefreshInFlight.current = refresh;
    return refresh;
  }, [authUser, loadCloud]);

  const [resumingCurrentMatch, setResumingCurrentMatch] = useState(false);
  const resumeCurrentMatch = useCallback(async () => {
    const current = snapshotRef.current;
    if (!current?.match) return { ok: false };
    const currentMatch = current.match;
    const currentTrainingMatch = recoverableTrainingMatch(currentMatch, current.online);
    setResumingCurrentMatch(true);
    try {
      if (authUser && currentTrainingMatch && navigator.onLine) {
        await refreshAccountState();
        const latest = snapshotRef.current;
        const latestTrainingMatch = latest
          ? recoverableTrainingMatch(latest.match, latest.online)
          : null;
        if (!latestTrainingMatch || latestTrainingMatch.id !== currentTrainingMatch.id) {
          notify("This Training match was completed on another device.");
          router.push("/");
          return { ok: false, completedElsewhere: true };
        }
      }
      const latestMatch = snapshotRef.current?.match ?? currentMatch;
      router.push(latestMatch.phase === "lobby" ? "/play/lobby" : "/play/match");
      return { ok: true };
    } finally {
      setResumingCurrentMatch(false);
    }
  }, [authUser, notify, refreshAccountState, router]);

  useEffect(() => {
    if (!initialAuthRequest.current) {
      initialAuthRequest.current = fetch("/api/auth", { cache: "no-store", signal: AbortSignal.timeout(12_000) })
        .then(async response => ({ response, result: await readJsonResponse(response, "Account session returned an invalid response.") }))
        .catch(error => ({ error }))
        .then(auth => { if (mounted.current) setInitialAuth(auth); return auth; });
    }
  }, []);
  useEffect(() => {
    if (!ready || !initialAuth || booted.current) return;
    booted.current = true;
    (async () => {
      try {
        const auth = initialAuth;
        if (auth.error) throw auth.error;
        const { response, result } = auth;
        if (mounted.current && response.ok && result.user) {
          let skippedSession = "";
          try { skippedSession = localStorage.getItem("bbp-skipped-account-session-v1") || ""; } catch {}
          if (skippedSession === result.user.id) {
            try {
              const logoutResponse = await fetch("/api/auth", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ action: "logout" }),
              });
              if (logoutResponse.ok) localStorage.removeItem("bbp-skipped-account-session-v1");
            } catch {}
            setProfile((current) => ({ ...current, signedIn: false }));
            setPersistenceScope("local");
            setSyncStatus("local");
            return;
          }
          guestSnapshot.current = snapshotRef.current
            ? { ...snapshotRef.current, profile: { ...snapshotRef.current.profile, signedIn: false } }
            : null;
          setPersistenceScope("cloud");
          setAuthUser(result.user);
          await loadCloud("cloud", result.user);
        } else if (mounted.current) {
          setProfile((current) => ({ ...current, signedIn: false }));
          setPersistenceScope("local");
          setSyncStatus("local");
        }
      } catch {
        if (mounted.current) {
          setProfile((current) => ({ ...current, signedIn: false }));
          setPersistenceScope("local");
          setSyncStatus("local");
        }
      }
      finally { if (mounted.current) setAuthChecking(false); }
    })();
  }, [initialAuth, loadCloud, ready, setProfile]);

  useEffect(() => {
    if (!ready) return;
    if (durableFingerprint.current === null || applying.current) {
      durableFingerprint.current = durableStateFingerprint;
      return;
    }
    if (durableFingerprint.current === durableStateFingerprint) return;
    durableFingerprint.current = durableStateFingerprint;
    const id = setTimeout(() => setModifiedAt(Date.now()), DURABLE_DIRTY_DELAY_MS);
    return () => clearTimeout(id);
  }, [durableStateFingerprint, ready, setModifiedAt]);
  useEffect(() => {
    if (!authUser || !accountDataReady || !ready || !cloudLoaded.current || applying.current) return;
    const current = snapshotRef.current;
    if (!current) return;
    const dirtySnapshot = { ...current, updatedAt: Date.now() };
    snapshotRef.current = dirtySnapshot;
    setModifiedAt(dirtySnapshot.updatedAt);
    localVersion.current += 1;
    syncRequested.current = true;
    persistAccountRecovery(authUser.id, dirtySnapshot);
    const id = setTimeout(() => { void syncToCloud(false); }, AUTO_SYNC_DELAY_MS);
    return () => clearTimeout(id);
  }, [accountDataReady, authUser, durableStateFingerprint, persistAccountRecovery, ready, setModifiedAt, syncToCloud]);

  useEffect(() => {
    if (!authUser || !accountDataReady || !ready || !cloudLoaded.current || applying.current) return;
    if (!trainingStateFingerprint) {
      trainingCheckpointFingerprint.current = null;
      if (trainingCheckpointTimer.current) {
        clearTimeout(trainingCheckpointTimer.current);
        trainingCheckpointTimer.current = null;
      }
      return;
    }
    if (trainingCheckpointFingerprint.current === null) {
      trainingCheckpointFingerprint.current = trainingStateFingerprint;
      return;
    }
    if (trainingCheckpointFingerprint.current === trainingStateFingerprint) return;
    trainingCheckpointFingerprint.current = trainingStateFingerprint;
    if (trainingCheckpointTimer.current) return;
    trainingCheckpointTimer.current = setTimeout(() => {
      trainingCheckpointTimer.current = null;
      const current = snapshotRef.current;
      if (!current || !activeAccountId.current) return;
      const dirtySnapshot = { ...current, updatedAt: Date.now() };
      snapshotRef.current = dirtySnapshot;
      setModifiedAt(dirtySnapshot.updatedAt);
      localVersion.current += 1;
      syncRequested.current = true;
      persistAccountRecovery(activeAccountId.current, dirtySnapshot);
      void syncRunner.current?.();
    }, TRAINING_CHECKPOINT_INTERVAL_MS);
  }, [accountDataReady, authUser, persistAccountRecovery, ready, setModifiedAt, trainingStateFingerprint]);

  useEffect(() => () => {
    if (trainingCheckpointTimer.current) clearTimeout(trainingCheckpointTimer.current);
  }, []);

  useEffect(() => {
    if (!authUser) return;
    const resume = () => {
      if (navigator.onLine && (document.visibilityState === "visible" || document.visibilityState === undefined)) {
        void refreshAccountState();
      }
    };
    const preserve = () => { persistAccountRecovery(authUser.id); };
    addEventListener("online", resume);
    addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    addEventListener("pagehide", preserve);
    return () => {
      removeEventListener("online", resume);
      removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      removeEventListener("pagehide", preserve);
    };
  }, [authUser, persistAccountRecovery, refreshAccountState]);

  const authenticate = useCallback(async (action, payload) => {
    setAuthBusy(true);
    setAuthError("");
    let sessionEstablished = false;
    try {
      const identity = {
        displayName: payload.displayName?.trim().replace(/\s+/g, " ") || defaults.profile.name,
        faction: payload.faction || defaults.profile.faction,
      };
      const registrationData = action === "signup" && snapshotRef.current
        ? createRegistrationSnapshot(snapshotRef.current, identity, Boolean(payload.importLocalData))
        : null;
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          ...payload,
          syncStrategy: undefined,
          importLocalData: undefined,
          ...(registrationData ? { initialData: registrationData } : {}),
        }),
      });
      const result = await readJsonResponse(response, "Account request returned an invalid response.");
      if (!response.ok || !result.user) throw new Error(result.error ?? "Account request failed.");
      sessionEstablished = true;
      guestSnapshot.current = snapshotRef.current
        ? { ...snapshotRef.current, profile: { ...snapshotRef.current.profile, signedIn: false } }
        : null;
      setPersistenceScope("cloud");
      setAuthUser(result.user);
      await loadCloud("cloud", result.user);
      const returnTo =
        typeof payload.returnTo === "string" &&
        payload.returnTo.startsWith("/") &&
        !payload.returnTo.startsWith("//")
          ? payload.returnTo
          : pathname || "/";
      setAccountPrompt(null);
      setAccountAccessMode(null);
      router.replace(returnTo);
      return { ok: true, user: result.user };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Account request failed.";
      setAuthError(message);
      setSyncStatus(sessionEstablished ? (navigator.onLine ? "error" : "offline") : "local");
      return { ok: false, error: message, sessionEstablished };
    } finally {
      setAuthBusy(false);
    }
  }, [loadCloud, pathname, router]);
  const continueAsGuest = useCallback(() => {
    setProfile((current) => ({ ...current, signedIn: false }));
    setSyncStatus("local");
    router.push("/");
  }, [router, setProfile]);
  const signOutAccount = useCallback(async ({ retainUnsynced = false } = {}) => {
    const dirty = localVersion.current > acknowledgedVersion.current;
    if (dirty && !retainUnsynced) {
      await syncToCloud(true);
      if (localVersion.current > acknowledgedVersion.current) {
        persistAccountRecovery(authUser?.id || activeAccountId.current);
        notify("Unsynced account changes are safe in this browser. Confirm recovery logout to continue.");
        return false;
      }
    }
    let serverEnded = false;
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      serverEnded = response.ok || response.status === 401;
      if (!serverEnded) throw new Error("Could not end the account session.");
    } catch (error) {
      if (!retainUnsynced) {
        notify("The server could not end the session. Confirm recovery logout to leave this device safely.");
        return false;
      }
    }
    if (serverEnded) {
      try { localStorage.removeItem("bbp-skipped-account-session-v1"); } catch {}
    }
    leaveAccountLocally(
      retainUnsynced && dirty
        ? "Logged out. Unsynced account recovery data remains on this device."
        : "",
      retainUnsynced && !serverEnded,
    );
    return true;
  }, [authUser?.id, leaveAccountLocally, notify, persistAccountRecovery, syncToCloud]);
  const saveAccountProfile = useCallback(async (updates = {}) => {
    const displayName = String(updates.displayName ?? profile.name)
      .trim()
      .replace(/\s+/g, " ");
    const faction = updates.faction ?? profile.faction;
    if (!displayName || displayName.length > 20) {
      throw new Error("Brawler Name must be between 1 and 20 characters.");
    }
    if (!authUser) {
      setProfile((current) => ({
        ...current,
        name: displayName,
        faction,
        signedIn: false,
      }));
      notify("Brawler Name updated on this device.");
      return { displayName, faction };
    }
    const response = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "update-profile",
        displayName,
        faction,
      }),
    });
    const result = await readJsonResponse(
      response,
      "Account profile returned an invalid response.",
    );
    if (!response.ok || !result.user) {
      throw new Error(result.error ?? "Could not update the Brawler Name.");
    }
    setAuthUser(result.user);
    setProfile((current) => ({
      ...current,
      name: result.user.displayName,
      faction: result.user.faction,
      signedIn: true,
    }));
    setModifiedAt(Date.now());
    notify("Brawler Name updated.");
    return result.user;
  }, [authUser, notify, profile.faction, profile.name, setModifiedAt, setProfile]);
  const changePassword = useCallback(async (currentPassword, newPassword) => { const response = await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "change-password", currentPassword, newPassword }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Could not change password."); notify("Password changed. Other sessions were signed out."); }, [notify]);
  const deleteAccount = useCallback(async (confirmation) => { const response = await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "delete-account", confirmation }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Could not delete account."); if (authUser?.id) { try { removeAccountCache(localStorage, authUser.id); } catch {} } activeAccountId.current = ""; cloudLoaded.current = false; setAccountDataReady(false); setPersistenceScope("local"); setAuthUser(null); if (guestSnapshot.current) applySnapshot(guestSnapshot.current, false); setSyncStatus("local"); router.push("/"); }, [applySnapshot, authUser?.id, router]);

  useEffect(() => {
    // A deleted archive is not proof that a restored result just finished.
    // Observe the unfinished game first; never recreate records on mount,
    // hydration, account switching, or a history-reset reload.
    if (!ready || authChecking || (authUser && !accountDataReady)) return;
    const previous = lastObservedResultMatch.current;
    lastObservedResultMatch.current = match;
    const id = completedMatchKey(match);
    if (!id || !isFreshCompletedMatchResult(previous, match) || !hasRecordableMatchDetails(match)) return;
    if (!history.some((item) => item.id === id)) {
      const opponentPlayer = match.players.find((player) => player.id !== playerId);
      const rankedPlayer = match.ranked?.players?.[playerId];
      const rankedOpponent = opponentPlayer ? match.ranked?.players?.[opponentPlayer.id] : null;
      const settlement = match.ranked?.settlement;
      const won = match.winner === playerId;
      const mode = match.ranked ? "ranked" : online ? "casual" : "training";
      const localReplayAvailable = !online;
      if (localReplayAvailable) {
        void import("../../lib/replay-journal").then(({ finalizeLocalReplayJournal }) => (
          finalizeLocalReplayJournal(match, authUser?.id ?? playerId)
        )).catch(() => {
          setHistory((items) => items.map((item) => item.id === id ? {
            ...item,
            replayStorage: "legacy",
            log: match.log,
          } : item));
        });
      }
      const record = { id, replayId: match.id, result: won ? "Victor" : "Defeat", opponent: opponentPlayer?.name ?? "Opponent", opponentUserId: rankedOpponent?.userId, score: Object.values(match.series).join("–"), reason: match.resultReason, at: new Date().toISOString(), startedAt: new Date(match.log[0]?.at ?? Date.now()).toISOString(), format: match.format, mode, rankedRulesetVersion: match.ranked?.rulesetVersion, bpBefore: settlement ? (won ? settlement.winnerBefore : settlement.loserBefore) : undefined, bpChange: settlement ? (won ? settlement.transfer : -settlement.transfer) : undefined, bpAfter: settlement ? (won ? settlement.winnerAfter : settlement.loserAfter) : undefined, accountUserId: rankedPlayer?.userId, schemaVersion: 3, replayStorage: online ? "server" : localReplayAvailable ? "local" : "legacy", replayAvailable: true, ...(!online && !localReplayAvailable ? { log: match.log } : {}) };
      setHistory((items) => [record, ...items].slice(0, MAX_MATCH_RECORDS));
      if (!authUser) {
        setLifetimeStats((current) => ({
          ...current,
          matchesPlayed: current.matchesPlayed + 1,
          wins: current.wins + (won ? 1 : 0),
          losses: current.losses + (won ? 0 : 1),
          trainingMatches: current.trainingMatches + (mode === "training" ? 1 : 0),
          casualMatches: current.casualMatches + (mode === "casual" ? 1 : 0),
          rankedMatches: current.rankedMatches + (mode === "ranked" ? 1 : 0),
        }));
      }
      setReplay(record); setReplayIndex(Math.max(0, (record.log?.length ?? 1) - 1));
    }
    const promptKey = `match:${match.id}:${match.gameNumber}`;
    if (!authUser && !promptedAccountMoments.current.has(promptKey)) {
      promptedAccountMoments.current.add(promptKey);
      setAccountPrompt("match-complete");
    }
  }, [accountDataReady, authChecking, authUser, history, match, online, playerId, ready, setHistory, setLifetimeStats, setReplay, setReplayIndex]);

  const api = useCallback(async (action, payload, code, selection, rankedDecks, requestOptions = {}) => {
    setMatchError("");
    // A new room join is not a command against the last room stored in this
    // browser. Let the target server choose its current version.
    const freshSeatAction = action === "join" || action === "create";
    const seatPlayerId = freshSeatAction ? selection?.playerId ?? playerId : playerId;
    const sameSeatReconnect = action === "join" && seatPlayerId === playerId
      && String(code ?? "").toUpperCase() === String(match?.code ?? "").toUpperCase();
    // Credentials from an unrelated match must not accompany a new join.
    const includeSeatCredentials = !freshSeatAction || sameSeatReconnect;
    const response = await fetch("/api/game", { method: "POST", headers: { "content-type": "application/json", ...(includeSeatCredentials && matchCapability ? { "x-match-capability": matchCapability } : {}), ...(includeSeatCredentials && matchControllerId ? { "x-match-controller": matchControllerId } : {}) }, body: JSON.stringify({ action, code: action === "create" ? undefined : code ?? match?.code, playerId: seatPlayerId, expectedVersion: freshSeatAction ? undefined : match?.version, format: requestOptions.format ?? format, selection, rankedDecks, payload }) });
    const result = await response.json();
    if (response.status === 403 && /match seat capability/i.test(result.error ?? "")) {
      window.dispatchEvent(new CustomEvent(MATCH_SESSION_REPLACED_EVENT, { detail: { reason: result.error } }));
    }
    if (!response.ok) { if (result.state && action !== "join") setMatch(result.state); throw new Error(result.error ?? "Match request failed."); }
    if (result.capability) setMatchCapability(result.capability);
    if (result.controllerId) setMatchControllerId(result.controllerId);
    // Publish the correct seat identity alongside its freshly issued capability
    // before rendering the joined room or starting its transport.
    if (action === "join" && result.capability && seatPlayerId !== playerId) setPlayerId(seatPlayerId);
    if (result.state) setMatch(result.state);
    return result.state;
  }, [format, match, matchCapability, matchControllerId, playerId, setMatch, setMatchCapability, setMatchControllerId, setPlayerId]);
  const selection = useCallback((deck, rulesFormat = "standard", seatPlayerId = playerId) => ({ playerId: seatPlayerId, name: profile.name, cosmetics: { avatar: profile.avatar }, deck: { id: deck.id, name: deck.name, bakuganIds: [...deck.bakuganIds], coreIds: [...deck.coreIds], cardIds: [...deck.cardIds], format: rulesFormat, factions: [...(deck.factions ?? [])], leadCardId: deck.leadCardId } }), [playerId, profile.avatar, profile.name]);
  const loadTrainingConfiguration = useCallback(async () => {
    const [data, { resolveTrainingConfiguration }] = await Promise.all([
      import("../../lib/data"), import("../../lib/training-configuration"),
    ]);
    const configuration = await resolveTrainingConfiguration({
      applyCatalogue: ({ overrides, rollingOverrides }) => {
        const signature = JSON.stringify([overrides, rollingOverrides]);
        data.applyCardOverrides(overrides);
        data.applyBakuganRollingOverrides(rollingOverrides);
        if (signature !== appliedOverrideSignature) {
          appliedOverrideSignature = signature;
          setCatalogueRevision((value) => value + 1);
        }
      },
    });
    invalidateResponse("card-overrides");
    if (configuration.source !== "live") notify("Cloud services unavailable. Training is using locally available game data.");
    return configuration;
  }, [notify]);
  const startSolo = useCallback(async () => {
    setMatchError("");
    try {
      const [data, engine, replayJournal, localDispatcher] = await Promise.all([
        import("../../lib/data"), import("../../lib/engine"), import("../../lib/replay-journal"), import("../../lib/engine/local-command-dispatcher"),
      ]);
      const aiSelection = await loadTrainingConfiguration();
      const { selectTrainingPlayerDeck } = await import("../../lib/training-lobby");
      const launchDeck = selectTrainingPlayerDeck(selectedDeck, decks, aiSelection.deck);
      if (!data.deckIsLegalForFormat(launchDeck, "standard")) throw new Error("Select a legal deck first.");
      const code = crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
      const issuedAt = Date.now();
      const players = [data.makePlayer(playerId, profile.name, { ...launchDeck, format: "standard" }), data.makePlayer("training-bot", "Mira Nova • Training AI", aiSelection.deck)];
      let state = engine.initializeMatch(code, format, players, { commandId: `training-create-${crypto.randomUUID()}`, actorId: playerId, issuedAt, randomSeed: crypto.randomUUID(), requestHash: `training-create:${code}` }).state;
      state = structuredClone(state);
      state.trainingAiDeck = { resourceId: aiSelection.resourceId, configurationRevision: aiSelection.configurationRevision };
      replayJournal.initializeLocalReplayJournal(state, authUser?.id ?? playerId);
      for (const actorId of [playerId, "training-bot"]) {
        state = localDispatcher.dispatchLocalGameCommand(state, actorId, { type: "SET_READY" }, authUser?.id ?? playerId);
      }
      setOnline(false);
      setMatch(state);
      router.push("/play/match");
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Training match could not be started.";
      setMatchError(message);
      return { ok: false, error: message };
    }
  }, [authUser?.id, decks, format, loadTrainingConfiguration, playerId, profile.name, router, selectedDeck, setMatch, setOnline]);
  const createOnline = useCallback(async (options = {}) => { const activeDeck = options.decks?.[0] ?? selectedDeck; if (!activeDeck) { router.push("/decks"); return { ok: false, error: "Select a deck before creating a room." }; } try { clearBrowserMatchCredentials(); setMatchCapability(""); setMatchControllerId(""); const rankedSelections = options.mode === "ranked" ? options.decks.map((deck) => selection(deck, "competitive")) : undefined; const state = await api("create", options.mode === "ranked" ? { lobbyMode: "ranked" } : undefined, undefined, selection(activeDeck), rankedSelections); setOnline(true); setMatch(state); router.push("/play/lobby"); return { ok: true }; } catch (error) { const message = error instanceof Error ? error.message : "The private room could not be created."; setMatchError(message); return { ok: false, error: message }; } }, [api, router, selectedDeck, selection, setMatch, setMatchCapability, setMatchControllerId, setOnline]);
  const joinOnline = useCallback(async (options = {}) => {
    const activeDeck = options.decks?.[0] ?? selectedDeck;
    if (!activeDeck) {
      router.push("/decks");
      return { ok: false, error: "Select a deck before joining a room." };
    }
    const roomCode = String(options.code ?? joinCode).toUpperCase();
    const seatPlayerId = selectJoinSeatPlayerId({
      roomCode,
      currentMatchCode: match?.code,
      currentMatchPlayerIds: match?.players?.map((entry) => entry.id),
      playerId,
      matchCapability,
      matchControllerId,
    });
    try {
      const deckFormat = options.mode === "ranked" ? "competitive" : "standard";
      const rankedSelections = options.mode === "ranked"
        ? options.decks.map((deck) => selection(deck, "competitive", seatPlayerId))
        : undefined;
      const state = await api("join", undefined, roomCode, selection(activeDeck, deckFormat, seatPlayerId), rankedSelections, { format: options.format ?? format });
      setOnline(true);
      setMatch(state);
      router.push("/play/lobby");
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The private room could not be joined.";
      setMatchError(message);
      return { ok: false, error: message };
    }
  }, [api, format, joinCode, match, matchCapability, matchControllerId, playerId, router, selectedDeck, selection, setMatch, setOnline]);
  const readyMatch = useCallback(async () => { if (!match) return; try { if (online) await api("ready"); else { const { dispatchLocalGameCommand } = await import("../../lib/engine/local-command-dispatcher"); setMatch(dispatchLocalGameCommand(match, playerId, { type: "SET_READY" }, authUser?.id ?? playerId)); } } catch (error) { setMatchError(error.message); } }, [api, authUser?.id, match, online, playerId, setMatch]);
  const nextSeriesGame = useCallback(async () => {
    if (!match) return;
    try {
      let state;
      if (online) {
        state = await api("ack-game-result");
      } else {
        const [{ dispatchLocalGameCommand }, { trainingBotLobbyCommands }] = await Promise.all([
          import("../../lib/engine/local-command-dispatcher"),
          import("../../lib/training-lobby"),
        ]);
        state = dispatchLocalGameCommand(match, playerId, { type: "ACK_GAME_RESULT" }, authUser?.id ?? playerId);
        if (state.phase === "lobby") {
          for (const command of trainingBotLobbyCommands(state)) {
            state = dispatchLocalGameCommand(state, "training-bot", command, authUser?.id ?? playerId);
          }
        }
        setMatch(state);
      }
      // The first player to acknowledge remains on the result screen; the
      // second acknowledgement moves both players to the new lobby.
      if (state?.phase === "lobby") router.push("/play/lobby");
    } catch (error) {
      setMatchError(error instanceof Error ? error.message : "Could not return to the series lobby.");
    }
  }, [api, authUser?.id, match, online, playerId, router, setMatch]);
  const leaveMatch = useCallback(() => { clearBrowserMatchCredentials(); setMatch(null); setOnline(false); setMatchCapability(""); setMatchControllerId(""); router.push("/dashboard"); }, [router, setMatch, setMatchCapability, setMatchControllerId, setOnline]);
  const resumeAccountMatch = useCallback(async (session) => {
    if (!authUser || !session?.code || resumingMatchRef.current) return { ok: false };
    resumingMatchRef.current = session.code;
    setMatchError("");
    setResumingMatchCode(session.code);
    try {
      const claim = async (takeover) => {
        const response = await fetch("/api/game/resume", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            code: session.code,
            expectedCapabilityVersion: session.capabilityVersion,
            takeover,
          }),
        });
        const result = await readJsonResponse(response, "Match recovery returned an invalid response.");
        return { response, result };
      };

      let attempt = await claim(false);
      if (attempt.response.status === 409 && attempt.result.code === "SESSION_ACTIVE") {
        const confirmed = window.confirm(
          "This match is active in another browser or device. Resume it here and disconnect the other session?",
        );
        if (!confirmed) return { ok: false, cancelled: true };
        attempt = await claim(true);
      }
      if (!attempt.response.ok) {
        if (attempt.response.status === 409) void refreshAccountMatchSessions();
        throw new Error(attempt.result.error ?? "The match could not be resumed.");
      }

      const { state, capability, controllerId, playerId } = attempt.result;
      if (!state || typeof capability !== "string" || typeof controllerId !== "string" || typeof playerId !== "string") {
        throw new Error("Match recovery returned incomplete controller credentials.");
      }
      const route = state.phase === "lobby" ? "lobby" : state.phase === "result" ? (isCompletedSeriesResult(state) ? "result" : "match") : "match";
      const href = accountMatchSessionHref({ ...session, phase: route === "result" ? "intermission" : route });
      setPlayerId(playerId);
      setMatchCapability(capability);
      setMatchControllerId(controllerId);
      setMatch(state);
      setOnline(true);
      const { primeMatchStore } = await import("../game-screen-v2/matchStore");
      primeMatchStore({ route, online: true, playerId, capability, controllerId, settings, match: state });
      accountMatchRefreshRequest.current += 1;
      setAccountMatchSessionsLoading(false);
      setAccountMatchSessions((sessions) => sessions.filter((candidate) => candidate.code !== session.code));
      router.push(href);
      notify(route === "lobby" ? "Lobby resumed on this device." : "Match resumed on this device.");
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The match could not be resumed.";
      setMatchError(message);
      notify(message);
      return { ok: false, error: message };
    } finally {
      if (resumingMatchRef.current === session.code) resumingMatchRef.current = "";
      setResumingMatchCode("");
    }
  }, [authUser, notify, refreshAccountMatchSessions, router, setMatch, setMatchCapability, setMatchControllerId, setOnline, setPlayerId, settings]);
  const syncNow = useCallback(() => syncToCloud(true), [syncToCloud]);
  const retryCloudLoad = useCallback(async () => {
    if (!authUser) return false;
    setAuthError("");
    try {
      await loadCloud("cloud", authUser);
      return true;
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Could not load cloud data.");
      setSyncStatus(navigator.onLine ? "error" : "offline");
      return false;
    }
  }, [authUser, loadCloud]);

  const value = useMemo(() => ({ ready, route, profile, setProfile, decks, setDecks, history, setHistory, lifetimeStats, setLifetimeStats, settings, setSettings, collection, setCollection, selectedDeckId, setSelectedDeckId, selectedDeck, builderDeck, setBuilderDeck, deckQuery, setDeckQuery, compendiumQuery, setCompendiumQuery, compendiumTab, setCompendiumTab, format, setFormat, matchMode, setMatchMode, joinCode, setJoinCode, match, setMatch, online, setOnline, replay, setReplay, replayIndex, setReplayIndex, playerId, matchCapability, matchControllerId, matchError, toast, notify, authUser, authChecking, accountDataReady, authBusy, authError, syncStatus, storageHealth, guestData, accountPrompt, promptAccount, dismissAccountPrompt, accountAccessMode, requestAccountAccess, closeAccountAccess, authenticate, continueAsGuest, signOutAccount, saveAccountProfile, changePassword, deleteAccount, syncNow, retryCloudLoad, accountMatchSessions, accountMatchSessionsLoading, accountMatchSessionsError, refreshAccountMatchSessions, resumeAccountMatch, resumingMatchCode, resumeCurrentMatch, resumingCurrentMatch, loadTrainingConfiguration, startSolo, createOnline, joinOnline, readyMatch, nextSeriesGame, leaveMatch, catalogueRevision }), [accountAccessMode, accountDataReady, accountMatchSessions, accountMatchSessionsError, accountMatchSessionsLoading, accountPrompt, authBusy, authChecking, authError, authUser, authenticate, builderDeck, catalogueRevision, changePassword, collection, compendiumQuery, closeAccountAccess, compendiumTab, continueAsGuest, createOnline, dismissAccountPrompt, deckQuery, decks, deleteAccount, format, history, joinCode, guestData, joinOnline, leaveMatch, lifetimeStats, loadTrainingConfiguration, match, matchControllerId, matchError, matchMode, nextSeriesGame, notify, online, promptAccount, playerId, matchCapability, refreshAccountMatchSessions, requestAccountAccess, profile, ready, readyMatch, replay, replayIndex, resumeAccountMatch, resumeCurrentMatch, resumingCurrentMatch, resumingMatchCode, retryCloudLoad, route, saveAccountProfile, selectedDeck, selectedDeckId, setBuilderDeck, setCollection, setCompendiumQuery, setCompendiumTab, setDeckQuery, setDecks, setFormat, setHistory, setJoinCode, setMatch, setMatchMode, setOnline, setProfile, setReplay, setReplayIndex, setSelectedDeckId, setSettings, settings, signOutAccount, startSolo, storageHealth, syncNow, syncStatus, toast]);
  const [store] = useState(() => createAppStateStore(value));
  useLayoutEffect(() => { store.publish(value); }, [store, value]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
