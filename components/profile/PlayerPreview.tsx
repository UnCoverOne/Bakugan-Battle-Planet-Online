"use client";
import { useContextMenu } from "../application/useContextMenu";

import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PROFILE_TITLES } from "../../lib/profile-customization";
import {
  normalizePublicBrawlerProfile,
  type PublicBrawlerProfile,
} from "../../lib/public-profile";
import { ProfileAvatar } from "./ProfileAvatar";
import styles from "./PlayerPreview.module.css";

export type PlayerSummary = PublicBrawlerProfile;

export function PlayerPreview({
  userId,
  displayName,
  children,
  rankedStats = false,
}: {
  userId: string;
  displayName: string;
  children?: ReactNode;
  rankedStats?: boolean;
}) {
  const menu = useContextMenu();
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<PlayerSummary | null>(null);
  const [error, setError] = useState("");
  const root = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!open || summary || !userId) return;
    fetch(`/api/profile?userId=${encodeURIComponent(userId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const result = jsonObject(await response.json());
        if (!response.ok) throw new Error(jsonErrorMessage(result.error, "Profile unavailable."));
        const normalized = normalizePublicBrawlerProfile(result.profile);
        if (!normalized) throw new Error("Profile data is invalid.");
        setSummary(normalized);
      })
      .catch((cause) =>
        setError(cause instanceof Error ? cause.message : "Profile unavailable."),
      );
  }, [open, summary, userId]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    addEventListener("pointerdown", close);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); root.current?.querySelector("button")?.focus(); } };
    addEventListener("keydown", escape);
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", escape); };
  }, [open]);
  if (!userId) return <>{children ?? displayName}</>;
  const title = summary
    ? (PROFILE_TITLES.find((item) => item.id === summary.titleId) ??
      PROFILE_TITLES[0])
    : PROFILE_TITLES[0];
  return (
    <span className={styles.root} ref={root}>
      <button
        className={styles.trigger}
        type="button"
        {...menu.bind(displayName,[{label:"View profile",run:()=>location.assign("/brawlers/"+encodeURIComponent(userId))},{label:"Copy player name",run:()=>{void navigator.clipboard.writeText(displayName).catch(()=>{});}}])}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {children ?? displayName}
      </button>
      {menu.popup}
      {open ? (
        <span
          className={styles.popover}
          role="dialog"
          aria-label={`${displayName} profile preview`}
        >
          {summary ? (
            <>
              <span className={styles.identity}>
                <ProfileAvatar
                  profile={{ name: summary.displayName, avatar: summary.avatar }}
                  className={styles.avatar}
                />
                <span>
                  <strong>{summary.displayName}</strong>
                  <small>
                    {summary.faction} · {title.label}
                  </small>
                </span>
              </span>
              <span className={styles.rank}>
                <strong>{summary.ranked?.rank ?? "Unranked"}</strong>
                <b>{summary.ranked ? `${summary.ranked.bp} BP` : "No Ranked record"}</b>
              </span>
              {rankedStats && summary.ranked ? <span className={styles.stats}>
                <span><b>{summary.ranked.wins}</b> Ranked wins</span>
                <span><b>{summary.ranked.losses}</b> Ranked losses</span>
                <span><b>{summary.ranked.winRate}%</b> win rate</span>
              </span> : <span className={styles.stats}>
                <span>
                  <b>{summary.stats.gamesWon}</b> wins
                </span>
                <span>
                  <b>{summary.stats.gamesPlayed}</b> games
                </span>
                <span>
                  <b>{summary.stats.winRate}%</b> win rate
                </span>
              </span>}
              <Link href={`/brawlers/${encodeURIComponent(summary.userId)}`}>
                VIEW PROFILE
              </Link>
            </>
          ) : (
            <span className={styles.loading}>{error || "Loading Brawler…"}</span>
          )}
        </span>
      ) : null}
    </span>
  );
}
