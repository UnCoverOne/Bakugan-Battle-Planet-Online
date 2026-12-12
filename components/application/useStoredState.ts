"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {identityStoredValue} from "../../lib/local-storage-normalization";
export type StorageDetail = {status:string;message:string;savedAt:number|null};
export const STORAGE_EVENT = "bbp-storage-status";
let storageReportTimer: ReturnType<typeof setTimeout>|null = null;
let pendingStorageDetail: StorageDetail|null = null;

function dispatchStorage(detail:StorageDetail) {
  window.dispatchEvent(new CustomEvent(STORAGE_EVENT, { detail }));
}

export function reportStorage(detail:StorageDetail) {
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

type StoredOptions<T> = {restoreEnabled?:boolean;storage?:"session"|"local";debounceMs?:number;report?:boolean;migrateFromLocal?:boolean;writeEnabled?:boolean;normalize?:(raw:unknown)=>T};
export function useStoredState<T>(key:string, initial:T, options:StoredOptions<T> = {}) {
  const { restoreEnabled = true, storage = "local", debounceMs = 500, report = true, migrateFromLocal = false, writeEnabled = true, normalize = identityStoredValue } = options;
  const initialRef = useRef(initial);
  const [value, setValue] = useState(initial);
  const [ready, setReady] = useState(false);
  const lastSerialized = useRef<(string)|null>(null);
  const blocked = useRef(false);
  const restored = useRef(false);
  const pendingWrite = useRef<(()=>void)|null>(null);
  const updateValue = useCallback((update:React.SetStateAction<T>) => {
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

  return [value, updateValue, ready] as const;
}
