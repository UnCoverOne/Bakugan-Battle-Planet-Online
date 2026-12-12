"use client";

import { useEffect, useState } from "react";
import { useAppFields } from "../application/AppProvider";
import { useLobbySession } from "../application/LobbySessionProvider";

type HudProfile = { playerId: string; avatar: string; rank: string | null };
type HudProfiles = Record<string, HudProfile>;
const EMPTY: HudProfiles = {};

export function useHudProfiles(matchId?: string): HudProfiles {
  const { authUser, authChecking } = useAppFields(["authUser", "authChecking"]);
  const lobby = useLobbySession();
  const seriesId = lobby?.recovery?.lobby?.currentSeriesId;
  const identity = authUser?.id ? "account:" + authUser.id : "guest";
  const key = !authChecking && matchId && matchId === seriesId ? identity + ":" + matchId : "";
  const [snapshot, setSnapshot] = useState<{ key: string; profiles: HudProfiles } | null>(null);
  useEffect(() => {
    if (!key || !matchId) return;
    const controller = new AbortController();
    fetch("/api/lobby/hud-profiles?seriesId=" + encodeURIComponent(matchId), {
      cache: "no-store", headers: { "x-lobby-identity": identity }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const data = await response.json() as { seriesId?: string; profiles?: HudProfile[] };
      if (controller.signal.aborted || data.seriesId !== matchId || !Array.isArray(data.profiles)) return;
      setSnapshot({ key, profiles: Object.fromEntries(data.profiles.filter(item => item && typeof item.playerId === "string" && typeof item.avatar === "string").map(item => [item.playerId, item])) });
    }).catch(() => { /* Keep local avatar/initials if public metadata is unavailable. */ });
    return () => controller.abort();
  }, [key, matchId, identity]);
  return snapshot?.key === key ? snapshot.profiles : EMPTY;
}
