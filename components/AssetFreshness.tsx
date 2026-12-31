"use client";

import { useEffect } from "react";
import { COMPATIBILITY_ID } from "../lib/build";
import { hasClientCompatibilityMismatch } from "../lib/client-status";

export const VERSION_MISMATCH_EVENT = "bbp-version-mismatch";
const VERSION_CHECK_COOLDOWN_MS = 60_000;
const SHELL_CACHE_PREFIX = "bbp-shell-";

async function clearOldApplicationCaches() {
  if (!("caches" in window)) return;
  await caches.delete(`${SHELL_CACHE_PREFIX}${COMPATIBILITY_ID}`);
}

/**
 * Own the single service-worker registration and compare the loaded client
 * against the server's authoritative compatibility identity. Service-worker lifecycle
 * events only trigger a recheck; they are not themselves proof of an update.
 */
export function AssetFreshness() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;

    let active = true;
    let checking = false;
    let lastCheckedAt = 0;
    const announcedCompatibilityIds = new Set<string>();

    const checkForNewBuild = async (force = false) => {
      const now = Date.now();
      if (
        !active ||
        checking ||
        (!force && now - lastCheckedAt < VERSION_CHECK_COOLDOWN_MS)
      )
        return;

      checking = true;
      lastCheckedAt = now;
      try {
        const response = await fetch(
          `/api/version?client=${encodeURIComponent(COMPATIBILITY_ID)}`,
          { cache: "no-store" },
        );
        if (!response.ok) return;
        const result = (await response.json()) as { buildId?: unknown; compatibilityId?: unknown };
        const serverBuildId =
          typeof result.buildId === "string" ? result.buildId : "";
        if (!active || !hasClientCompatibilityMismatch(COMPATIBILITY_ID, result)) return;
        const serverCompatibilityId = typeof result.compatibilityId === "string" && result.compatibilityId
          ? result.compatibilityId : serverBuildId;

        const mismatchKey = `bbp-version-mismatch:${COMPATIBILITY_ID}:${serverCompatibilityId}`;
        let wasShown = announcedCompatibilityIds.has(serverCompatibilityId);
        try {
          wasShown ||= sessionStorage.getItem(mismatchKey) === "shown";
        } catch {
          // In-memory deduplication still prevents repeated alerts when session
          // storage is unavailable or blocked by browser privacy settings.
        }
        if (wasShown || !active) return;

        // Invalidate only incompatible shell caches, not the shared artwork cache.
        // Cache cleanup is best effort; failing it must not suppress the prompt.
        try { await clearOldApplicationCaches(); } catch { /* browser storage blocked */ }
        if (!active) return;

        announcedCompatibilityIds.add(serverCompatibilityId);
        try {
          sessionStorage.setItem(mismatchKey, "shown");
        } catch {
          // Version detection remains functional without session storage.
        }
        window.dispatchEvent(
          new CustomEvent(VERSION_MISMATCH_EVENT, {
            detail: { clientCompatibilityId: COMPATIBILITY_ID, serverCompatibilityId, serverBuildId },
          }),
        );
      } catch {
        // Being offline must not turn a best-effort freshness check into an
        // application error. The next online/focus event will retry it.
      } finally {
        checking = false;
      }
    };

    const onFocus = () => void checkForNewBuild(false);
    const onOnline = () => void checkForNewBuild(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkForNewBuild(false);
    };
    const onControllerChange = () => void checkForNewBuild(true);

    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    void checkForNewBuild(true);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        onControllerChange,
      );
      void navigator.serviceWorker
        .register(`/sw.js?compatibility=${encodeURIComponent(COMPATIBILITY_ID)}`, {
          scope: "/",
          updateViaCache: "none",
        })
        .then((registration) => registration.update())
        .catch(() => {
          // Offline support is progressive enhancement; version comparison
          // remains available even when service workers are disabled.
        });
    }

    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          onControllerChange,
        );
      }
    };
  }, []);

  return null;
}

