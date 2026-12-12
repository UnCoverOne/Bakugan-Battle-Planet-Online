"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";

import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  normalizePublicBrawlerProfile,
  type PublicBrawlerProfile,
} from "../../lib/public-profile";
import { useAppFields } from "../application/AppProvider";
import { BrawlerProfileView } from "../profile/BrawlerProfileView";

export function PublicProfileScreen({ userId }: { userId: string }) {
  const router = useRouter();
  const { authUser } = useAppFields(["authUser"]);
  const [profile, setProfile] = useState<PublicBrawlerProfile | null>(null);
  const [error, setError] = useState("");
  const ownProfile = Boolean(authUser?.id && authUser.id === userId);

  useEffect(() => {
    if (!ownProfile) return;
    router.replace("/profile");
  }, [ownProfile, router]);

  useEffect(() => {
    if (ownProfile) return;
    const controller = new AbortController();
    setError("");
    setProfile(null);
    fetch(`/api/profile?userId=${encodeURIComponent(userId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = jsonObject(await response.json());
        if (!response.ok) throw new Error(jsonErrorMessage(result.error, "Profile unavailable."));
        const normalized = normalizePublicBrawlerProfile(result.profile);
        if (!normalized) throw new Error("Profile data is invalid.");
        setProfile(normalized);
      })
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Profile unavailable.");
      });
    return () => controller.abort();
  }, [ownProfile, userId]);

  if (ownProfile) {
    return <LoadingScreen label="Opening profile…"/>;
  }
  if (!profile) {
    return error?<SystemState tone="error" title="Profile unavailable" description={error} actions={<button className="bb-button bb-button--primary" onClick={()=>window.location.reload()}>Retry</button>}/>:<LoadingScreen label="Loading profile…"/>;
  }

  return (
    <BrawlerProfileView profile={profile} />
  );
}
