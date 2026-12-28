"use client";
import {useConfirmation} from "../application/ConfirmationProvider";
import { RANKED_DEFAULT_DECK_SIZE } from "../../lib/ranked";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { legalDeckFormats, validateDeck, type DeckRecord } from "../../lib/data";
import { rememberAccountIntent } from "../../lib/account-intent";
import { DECK_LIMIT, uniqueDeckName } from "../../lib/deck-transfer";
import { invalidateResponse } from "../../lib/response-cache";
import { useAppFields } from "../application/AppProvider";
import styles from "./DeckRoutes.module.css";
import { MotionValue } from "../design-system/MotionValue";
import { clone, useCompetitiveRules, useOnlineStatus, DeckState } from "./DeckRouteShared";
import { usePublicDeckCatalogue } from "./PublicDeckCatalogue";
import { DeckDetailPresentation, MissingDeck } from "./DeckDetailPresentation";

export function PublicDeckDetailScreen({ id }: { id: string }) {
  const router = useRouter();
  const confirmAction=useConfirmation();
  const online = useOnlineStatus();
  const competitive = useCompetitiveRules();
  const { decks, setDecks, notify, authUser, promptAccount, catalogueRevision } = useAppFields(["decks", "setDecks", "notify", "authUser", "promptAccount", "catalogueRevision"]);
  void catalogueRevision;
  const [favoritePending, setFavoritePending] = useState(false);
  const catalogue = usePublicDeckCatalogue(online, authUser?.id);
  if (catalogue.status === "loading") {
    return <div className={styles.route}><DeckState tone="loading" role="status" title="Loading public deck" copy="Retrieving the current public catalogue…" /></div>;
  }
  if (catalogue.status === "error" || catalogue.status === "offline") {
    return <div className={styles.route}><DeckState tone="error" role="alert" title="Public deck unavailable" copy={catalogue.error ?? "Reconnect and try again."} /></div>;
  }
  const deck = catalogue.decks.find((item) => item.id === id);
  if (!deck) return <MissingDeck id={id} publicDeck />;
  const favorite = catalogue.favorites[deck.id] ?? { favoriteCount: 0, viewerHasFavorited: false };
  const toggleFavorite = async () => {
    if (catalogue.status !== "online") return notify("Community Favorites are available while online.");
    if (!authUser) {
      rememberAccountIntent("favorite-deck", { deckId: deck.id, returnTo: window.location.pathname });
      promptAccount("favorite-deck");
      return;
    }
    if (favoritePending) return;
    const nextFavorited = !favorite.viewerHasFavorited;
    const optimistic = {
      favoriteCount: Math.max(0, favorite.favoriteCount + (nextFavorited ? 1 : -1)),
      viewerHasFavorited: nextFavorited,
    };
    catalogue.updateFavorite(deck.id, optimistic);
    setFavoritePending(true);
    try {
      const response = await fetch("/api/public-decks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: nextFavorited ? "favorite" : "unfavorite", deckId: deck.id }),
      });
      const result = await response.json() as {error?:string;favorite?:{favoriteCount:number;viewerHasFavorited:boolean}};
      if (!response.ok || !result.favorite) throw new Error(result.error ?? "Favorite could not be changed.");
      invalidateResponse("public-decks:");
      catalogue.updateFavorite(deck.id, {
        favoriteCount: Number(result.favorite.favoriteCount) || 0,
        viewerHasFavorited: Boolean(result.favorite.viewerHasFavorited),
      });
    } catch (error) {
      catalogue.updateFavorite(deck.id, favorite);
      notify(error instanceof Error ? error.message : "Favorite could not be changed.");
    } finally {
      setFavoritePending(false);
    }
  };
  const copy = () => {
    if (decks.length >= DECK_LIMIT) return notify(`Deck limit reached (${DECK_LIMIT}).`);
    const rulesReady = !competitive.loading && !competitive.error;
    const formats = legalDeckFormats(deck, rulesReady ? competitive.restrictions : [], rulesReady ? competitive.deckSize : RANKED_DEFAULT_DECK_SIZE, competitive.copyLimit)
      .filter(format => rulesReady || format !== "competitive");
    if (!formats.length) {
      const report = validateDeck(deck, rulesReady ? competitive.restrictions : [], rulesReady ? competitive.deckSize : RANKED_DEFAULT_DECK_SIZE, competitive.copyLimit);
      return notify("This public deck cannot be copied: " + (report.issues[0]?.message ?? "No confirmed legal formats."));
    }
    const next = {
      ...clone(deck),
      id: globalThis.crypto.randomUUID(),
      name: uniqueDeckName(deck.name, decks),
      visibility: "Private" as const,
      creator: undefined,
      publishedAt: undefined,
      sourceDeckId: deck.id,
      sourceCreator: deck.creator ?? "Community Brawler",
      sourceCreatorUserId: (deck as DeckRecord & { creatorUserId?: string }).creatorUserId,
      updatedAt: new Date().toISOString(),
      revision: 1,
    };
    setDecks((items: DeckRecord[]) => [next, ...items]);
    notify(`${next.name} copied to My Decks.`);
    router.push(`/decks/${encodeURIComponent(next.id)}`);
  };
  const editAsAdministrator = () => {
    router.push(`/builder/${encodeURIComponent(`admin-public:${deck.id}`)}?returnTo=${encodeURIComponent(`/decks/public/${deck.id}`)}`);
  };
  const deleteAsAdministrator = async () => {
    if(!await confirmAction({title:"Remove public deck",objectName:deck.name,consequence:"Remove this publication from Public Decks? The owner retains their private deck and copies are unaffected.",confirmLabel:"Remove"}))return;
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "public-delete", id: deck.id }),
      });
      const result = await response.json() as {error?:string;favorite?:{favoriteCount:number;viewerHasFavorited:boolean}};
      if (!response.ok) throw new Error(result.error ?? "Public deck could not be deleted.");
      invalidateResponse("public-decks:");
      notify(`${deck.name} removed from Public Decks.`);
      router.push("/decks/public");
      router.refresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Public deck could not be deleted.");
    }
  };
  return <DeckDetailPresentation
    deck={deck}
    publicView
    notify={notify}
    primaryAction={<button type="button" className="bb-button bb-button--primary" onClick={copy}>Copy to My Decks</button>}
    secondaryAction={catalogue.status === "online" ? <button type="button" className="bb-button"
      aria-pressed={favorite.viewerHasFavorited} disabled={favoritePending} onClick={() => void toggleFavorite()}>
      <MotionValue value={favorite.viewerHasFavorited}>{favorite.viewerHasFavorited ? "★ Favorited" : "☆ Favorite"}</MotionValue>
      {" · "}<MotionValue value={favorite.favoriteCount} />
    </button> : undefined}
    menuActions={catalogue.status === "online" && authUser?.roles?.includes("administrator") ? <>
      <button data-bb-control="button" type="button" onClick={editAsAdministrator}>Edit as Administrator</button>
      <button data-bb-control="button" type="button" data-danger="true" onClick={() => void deleteAsAdministrator()}>Remove Public Listing</button>
    </> : undefined}
  />;
}
