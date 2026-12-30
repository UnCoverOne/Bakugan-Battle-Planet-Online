"use client";
import {OriginalImage} from "../media/OriginalImage";

import { LucideIcon } from "../design-system/LucideIcon";
import Link from "next/link";
import { useState } from "react";
import { achievementsForProfile, ACHIEVEMENT_CATEGORY_DETAILS } from "../../lib/achievements";
import { AchievementCategoryIcon } from "./AchievementCategoryIcon";
import { BattleActivityPanel } from "./BattleActivityPanel";
import { WebsiteUpdatesStrip } from "./WebsiteUpdatesStrip";
import { legalDeckFormats } from "../../lib/data";
import { rememberAccountIntent } from "../../lib/account-intent";
import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import { invalidateResponse } from "../../lib/response-cache";
import { usePublicDeckCatalogue } from "./PublicDeckCatalogue";
import { useCompetitiveRules, useOnlineStatus } from "./DeckRouteShared";
import { DeckGalleryBody } from "./DeckGalleryCard";
import { useLobbySession } from "../application/LobbySessionProvider";
import { useAppFields } from "../application/AppProvider";
import styles from "./HomeScreen.module.css";

export function HomeScreen() {
  const lobbySession=useLobbySession();
  const activeLobby=lobbySession.recovery.status==="member"?lobbySession.recovery.lobby:null;
  const {
    authUser, decks, profile, history, lifetimeStats, promptAccount, notify,
  } = useAppFields([

    "authUser", "decks", "profile", "history", "lifetimeStats", "promptAccount", "notify",
  ]);

  const connectionOnline = useOnlineStatus();
  const catalogue = usePublicDeckCatalogue(connectionOnline, authUser?.id);
  const rules = useCompetitiveRules();
  const [likePending, setLikePending] = useState(false);
  const achievements = achievementsForProfile(decks, history, lifetimeStats, profile);
  const recentCompleted = achievements.filter(item => item.status === "completed")
    .sort((a, b) => (Date.parse(b.completedAt ?? "") || 0) - (Date.parse(a.completedAt ?? "") || 0));
  const nearComplete = achievements.filter(item => item.status === "in-progress")
    .sort((a, b) => b.current / b.target - a.current / a.target);
  const displayAchievements = [...recentCompleted.slice(0, 1), ...nearComplete].slice(0, 3);
  const featuredDeck = catalogue.decks.find(deck => Boolean(deck.description?.trim())) ?? catalogue.decks[0];
  const favorite = featuredDeck ? catalogue.favorites[featuredDeck.id] ?? { favoriteCount: 0, viewerHasFavorited: false } : null;

  async function toggleFeaturedLike() {
    if (!featuredDeck || likePending) return;
    if (!authUser) {
      rememberAccountIntent("favorite-deck", { deckId: featuredDeck.id, returnTo: window.location.pathname });
      promptAccount("favorite-deck");
      return;
    }
    if (!favorite || catalogue.status !== "online") return;
    const nextFavorited = !favorite.viewerHasFavorited;
    catalogue.updateFavorite(featuredDeck.id, {
      favoriteCount: Math.max(0, favorite.favoriteCount + (nextFavorited ? 1 : -1)),
      viewerHasFavorited: nextFavorited,
    });
    setLikePending(true);
    try {
      const response = await fetch("/api/public-decks", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: nextFavorited ? "favorite" : "unfavorite", deckId: featuredDeck.id }),
      });
      const result = jsonObject(await response.json());
      const metadata = jsonObject(result.favorite);
      if (!response.ok || typeof metadata.favoriteCount !== "number" || !Number.isFinite(metadata.favoriteCount) || typeof metadata.viewerHasFavorited !== "boolean") throw new Error(jsonErrorMessage(result.error, "Unable to update likes."));
      catalogue.updateFavorite(featuredDeck.id, { favoriteCount: metadata.favoriteCount, viewerHasFavorited: metadata.viewerHasFavorited });
      invalidateResponse("public-decks:");
    } catch (error) {
      catalogue.updateFavorite(featuredDeck.id, favorite);
      notify(error instanceof Error ? error.message : "Unable to update likes.");
    } finally {
      setLikePending(false);
    }
  }

  return (
    <div data-site-motion="home" className={styles.home}>
      <section className={styles.hero} aria-labelledby="battle-planet-title">
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.heroInner}>
          <div data-site-motion="art" className={styles.artwork} aria-hidden="true">
            <OriginalImage
              src="/assets/backgrounds/home/dragonoid-hero-art.webp"
              alt=""
              width={960}
              height={920}
            />
          </div>
          <div className={styles.content}>
            <div data-site-motion="surface" className={styles.heroControls}>
              <h1 id="battle-planet-title" className={styles.title}>
                <span>BATTLE</span><span>PLANET</span>
              </h1>
              <div className={styles.actions}>
                <Link href={activeLobby ? "/play/lobby" : "/play"} data-site-motion="action" className={`${styles.action} ${styles.primary}`}>
                  <span className={styles.actionCopy}>
                    <span className={styles.actionTitle}>{activeLobby?"RETURN TO LOBBY":"PLAY"}</span>
                    <span className={styles.actionSubtitle}>{activeLobby?(activeLobby.currentSeriesId?"Series in progress":"Lobby open"):(lobbySession.unavailable||lobbySession.recovery.status==="checking")?"Check lobby status":"Start a New Game"}</span>
                  </span>
                  <LucideIcon name="play"/>
                </Link>
                <Link href="/decks" data-site-motion="action" className={`${styles.action} ${styles.secondary}`}>
                  <span className={styles.actionCopy}>
                    <span className={styles.actionTitle}>DECKS</span>
                    <span className={styles.actionSubtitle}>Build and Manage Decks</span>
                  </span>
                  <LucideIcon name="file-text"/>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
      <div data-site-motion="fade" className={styles.dashboard}>
        <section className={styles.achievementPanel} aria-labelledby="home-achievements-title">
          <header className={styles.panelHeader}>
            <h2 id="home-achievements-title">Achievements</h2>
            <Link href="/profile/achievements">View All</Link>
          </header>
          <div className={styles.achievementList}>
            {displayAchievements.length ? displayAchievements.map(item => (
              <div className={styles.achievementRow} key={item.id}>
                <span className={styles.achievementGlyph} style={{ color: ACHIEVEMENT_CATEGORY_DETAILS[item.category].color }} aria-hidden="true">
                  <AchievementCategoryIcon category={item.category} />
                </span>
                <div className={styles.achievementText}>
                  <strong>{item.name}</strong>
                  <small>{item.description}</small>
                  <div className={`${styles.progressTrack} ${item.status === "completed" ? styles.progressCompleted : ""}`} role="progressbar" aria-label={item.name} aria-valuemin={0} aria-valuemax={item.target} aria-valuenow={item.current}>
                    <span style={{ width: `${Math.min(100, 100 * item.current / item.target)}%` }} />
                  </div>
                </div>
                <span className={styles.progressValue}>{item.current}/{item.target}</span>
              </div>
            )) : <p className={styles.emptyPanel}>Complete matches and build decks to earn achievements.</p>}
          </div>
        </section>
        <section className={styles.featuredPanel} aria-labelledby="home-featured-title">
          <header className={styles.panelHeader}>
            <h2 id="home-featured-title">Featured Deck</h2>
            <Link href="/decks/public">Browse Decks</Link>
          </header>
          {featuredDeck ? <DeckGalleryBody
            deck={featuredDeck}
            href={`/decks/public/${encodeURIComponent(featuredDeck.id)}`}
            legalFormats={legalDeckFormats(featuredDeck, [], rules.deckSize, rules.copyLimit)}
            creatorName={featuredDeck.creator ?? "Community Brawler"}
            creatorUserId={(featuredDeck as typeof featuredDeck & { creatorUserId?: string }).creatorUserId}
            featured
            likes={favorite?.favoriteCount}
            liked={favorite?.viewerHasFavorited}
            onLike={catalogue.status === "online" ? () => void toggleFeaturedLike() : undefined}
            likeDisabled={likePending}
          /> : <p className={styles.emptyPanel}>No public decks to feature yet. Explore the deck library to get started.</p>}
        </section>
      </div>
      <BattleActivityPanel />
      <WebsiteUpdatesStrip />
    </div>
  );
}
