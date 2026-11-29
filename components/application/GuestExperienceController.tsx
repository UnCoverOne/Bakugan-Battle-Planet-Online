"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { DeckRecord } from "../../lib/data";
import {
  clearAccountIntent,
  readAccountIntent,
  rememberAccountIntent,
} from "../../lib/account-intent";
import { useAppFields } from "./AppProvider";
import { RecoveryCodeDialog } from "./RecoveryCodeDialog";
import { readPendingRecoveryCode, clearPendingRecoveryCode } from "../../lib/pending-recovery-code";

export const GUEST_BRAWLER_NAME = "Guest Brawler";

export function GuestExperienceController() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    ready,
    authChecking,
    authUser,
    accountDataReady,
    profile,
    setProfile,
    decks,
    setDecks,
    promptAccount,
    notify,
  } = useAppFields(["ready", "authChecking", "authUser", "accountDataReady", "profile", "setProfile", "decks", "setDecks", "promptAccount", "notify"]);
  const publicStateBootstrapped = useRef(false);
  const [recovery, setRecovery] = useState<{ userId: string; code: string } | null>(null);

  useEffect(() => {
    document.documentElement.dataset.accountScope = authUser ? "account" : "guest";
    return () => {
      delete document.documentElement.dataset.accountScope;
    };
  }, [authUser]);

  useEffect(() => {
    if (!ready || authChecking || authUser) return;
    if (profile.name === GUEST_BRAWLER_NAME && !profile.signedIn) return;
    setProfile({ ...profile, name: GUEST_BRAWLER_NAME, signedIn: false });
  }, [authChecking, authUser, profile, ready, setProfile]);

  useEffect(() => {
    if (!ready || authChecking || authUser || !pathname.startsWith("/profile")) return;
    const reason = pathname.includes("achievements") ? "achievements" : "profile";
    rememberAccountIntent(reason, { returnTo: pathname + window.location.search });
    router.replace(`/account?feature=${reason}`);
  }, [authChecking, authUser, pathname, ready, router]);

  useEffect(() => {
    if (!ready || authChecking || authUser) return;
    const publicDecks = decks.filter((deck: DeckRecord) => deck.visibility === "Public");

    if (!publicStateBootstrapped.current) {
      publicStateBootstrapped.current = true;
      if (!publicDecks.length) return;
      setDecks((items: DeckRecord[]) => items.map((deck) =>
        deck.visibility === "Public"
          ? {
              ...deck,
              visibility: "Private" as const,
              creator: undefined,
              publishedAt: undefined,
            }
          : deck,
      ));
      notify("Guest decks are device-only. Previously Public decks were returned to Private visibility.");
      return;
    }

    if (!publicDecks.length) return;
    const target = [...publicDecks].sort(
      (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
    )[0];
    rememberAccountIntent("publish-deck", {
      deckId: target.id,
      returnTo: pathname,
    });
    setDecks((items: DeckRecord[]) => items.map((deck) =>
      deck.id === target.id
        ? {
            ...deck,
            visibility: "Private" as const,
            creator: undefined,
            publishedAt: undefined,
          }
        : deck,
    ));
    promptAccount("publish-deck");
    window.setTimeout(() => {
      notify("Deck saved privately on this device. Create an account to publish it.");
    }, 0);
  }, [authChecking, authUser, decks, notify, pathname, promptAccount, ready, setDecks]);

  useEffect(() => {
    const code = authUser ? readPendingRecoveryCode(authUser.id) : "";
    setRecovery(authUser && code ? { userId: authUser.id, code } : null);
  }, [authUser]);

  useEffect(() => {
    if (!authUser || !accountDataReady) return;
    const intent = readAccountIntent();
    if (!intent) return;
    if (intent.reason === "favorite-deck" && intent.deckId) {
      let active = true;
      void fetch("/api/public-decks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "favorite", deckId: intent.deckId }),
      }).then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Public deck could not be favorited.");
        if (active) {
          notify("Public deck added to My Favorites.");
          window.dispatchEvent(new Event("bbp-public-deck-favorites-updated"));
        }
      }).catch((error) => {
        if (active) notify(error instanceof Error ? error.message : "Public deck could not be favorited.");
      }).finally(() => clearAccountIntent());
      return () => { active = false; };
    }
    if (intent.reason !== "publish-deck" || !intent.deckId) {
      clearAccountIntent();
      return;
    }
    const deck = decks.find((item: DeckRecord) => item.id === intent.deckId);
    if (!deck) {
      clearAccountIntent();
      return;
    }
    if (deck.visibility !== "Public") {
      const publishedAt = new Date().toISOString();
      setDecks((items: DeckRecord[]) => items.map((item) =>
        item.id === intent.deckId
          ? {
              ...item,
              visibility: "Public" as const,
              creator: authUser.displayName,
              publishedAt,
              updatedAt: publishedAt,
              revision: (item.revision ?? 0) + 1,
            }
          : item,
      ));
      notify(`${deck.name} published under ${authUser.displayName}.`);
    }
    clearAccountIntent();
  }, [accountDataReady, authUser, decks, notify, setDecks]);

  if (!recovery || recovery.userId !== authUser?.id) return null;
  return <RecoveryCodeDialog code={recovery.code} onAcknowledge={() => {
    clearPendingRecoveryCode(recovery.userId);
    setRecovery(null);
  }}/>;
}
