"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import type { GameCard, MatchState } from "../../lib/game";
import {
  boundedHandFanGeometry,
  portraitHandCardWidth,
  portraitHandEdgeGap,
  handCardLayout,
  handViewportEdgeOffset,
  opponentHandCardCount,
  opponentHandCardIsRevealed,
  opponentHandCards,
  playerHandCards,
  type HandFanGeometry,
} from "./cardHandState";
import {
  handCardIsActionable,
  resolvedHandActionMode,
  type HandActionMode,
} from "./matchHudState";
import styles from "./CardHandLayer.module.css";
import {handDropActions} from "./cardDragState";
import { LikelyCardImagePreloader, ResponsiveCardImage } from "./ResponsiveCardImage";
import { useAdministratorAiVisibility } from "../application/useAdministratorAiVisibility";

const CARD_BACK_ART = "/assets/cards/card-back.png";
const MIN_ZONE_GAP = 16;
const MAX_ZONE_GAP = 24;

type HandOwner = "player" | "opponent";

type HandViewportBounds = {
  centerX: number;
  safeWidth: number;
  edgeOffset: number;
  minimumCardInset: number;
  geometry: HandFanGeometry;
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function approximatelyEqual(left: number, right: number) {
  return Math.abs(left - right) < 0.25;
}

function sameBounds(
  previous: HandViewportBounds | null,
  next: HandViewportBounds,
) {
  if (!previous) return false;
  return approximatelyEqual(previous.centerX, next.centerX)
    && approximatelyEqual(previous.safeWidth, next.safeWidth)
    && approximatelyEqual(previous.edgeOffset, next.edgeOffset)
    && approximatelyEqual(previous.minimumCardInset, next.minimumCardInset)
    && approximatelyEqual(previous.geometry.cardWidth, next.geometry.cardWidth)
    && approximatelyEqual(previous.geometry.fanRadius, next.geometry.fanRadius)
    && approximatelyEqual(previous.geometry.spanDegrees, next.geometry.spanDegrees);
}

function useHandViewportBounds(owner: HandOwner, cardCount: number) {
  const [bounds, setBounds] = useState<HandViewportBounds | null>(null);

  useEffect(() => {
    let frame = 0;
    let observer: ResizeObserver | null = null;

    const measure = () => {
      const playArea = document.querySelector<HTMLElement>(
        '[data-gameplay-surface="true"]',
      );
      if (!playArea) return;

      const playRect = playArea.getBoundingClientRect();
      const viewport=document.querySelector<HTMLElement>("[data-persistent-gameplay-hud]");
      const width=viewport?.clientWidth||window.innerWidth;
      const compact = width <= 760;
      const anchor=viewport?.querySelector<HTMLElement>(`[data-hud-region="${owner==="player"?"action":"progression"}"]`)?.getBoundingClientRect();

      const characterArea = playArea.querySelector<HTMLElement>(
        `[data-zone-owner="${owner}"][data-zone-group="character-cards"]`,
      );
      const stackArea = playArea.querySelector<HTMLElement>(
        `[data-zone-owner="${owner}"][data-zone-group="play-area-cards"]`,
      );
      const portrait = characterArea && getComputedStyle(characterArea).getPropertyValue("--portrait-zones").trim() === "1";
      const handLane = portrait
        ? (owner === "player" ? playRect.bottom - characterArea.getBoundingClientRect().bottom
          : characterArea.getBoundingClientRect().top - playRect.top)
        : 0;
      const obstacleRects = [characterArea, stackArea]
        .filter((element): element is HTMLElement => Boolean(element))
        .map((element) => element.getBoundingClientRect())
        .sort((left, right) => left.left - right.left);

      const zoneGap = portrait
        ? portraitHandEdgeGap(playRect.width)
        : clamp(playRect.width * 0.012, MIN_ZONE_GAP, MAX_ZONE_GAP);
      let safeLeft = playRect.left + zoneGap;
      let safeRight = playRect.right - zoneGap;

      // Portrait card zones occupy separate vertical bands, so they do not
      // reduce the Hand's horizontal lane. Landscape keeps the zone corridor.
      if (!portrait && obstacleRects.length === 2) {
        safeLeft = Math.max(safeLeft, obstacleRects[0].right + zoneGap);
        safeRight = Math.min(safeRight, obstacleRects[1].left - zoneGap);
      } else if (!portrait) {
        // The zones normally exist before this layer measures. This fallback
        // preserves their known mirrored footprints during the first frame.
        safeLeft = Math.max(safeLeft, playRect.left + playRect.width * 0.29);
        safeRight = Math.min(safeRight, playRect.right - playRect.width * 0.21);
      }

      if (safeRight <= safeLeft) {
        const fallbackHalfWidth = Math.max(1, playRect.width * 0.2);
        const playCenter = playRect.left + playRect.width / 2;
        safeLeft = playCenter - fallbackHalfWidth;
        safeRight = playCenter + fallbackHalfWidth;
      }

      const safeWidth = Math.max(1, safeRight - safeLeft);
      const portraitFanScale = portrait ? 1.4 : 1;
      const geometrySafeWidth = portrait
        ? Math.max(1, Math.min(playRect.width - zoneGap * 2, safeWidth * portraitFanScale))
        : safeWidth;
      // Rule 1: card dimensions are stable for a given viewport. The geometry
      // solver is allowed to compress only the angular spacing between cards.
      const baseCardWidth = compact
        ? clamp(width * 0.12, 54.4, 80)
        : clamp(width * 0.072, 75.2, 116);
      const fixedCardWidth = portrait
        ? portraitHandCardWidth(width, handLane)
        : Math.min(baseCardWidth, playRect.height * .36);
      const geometry = boundedHandFanGeometry({
        cardCount,
        safeWidth: geometrySafeWidth,
        desiredCardWidth: fixedCardWidth,
        radiusRatio: compact ? 5.4 : 8.35,
        renderedWidthScale: portraitFanScale,
      });
      // In very short portrait lanes, retain an exposed hit region even
      // when the fan is smaller than the foreground identity row. The fan
      // still references the central HUD edge; only its internal inset grows.
      const identity=viewport?.dataset.hudLayout==="portrait"
        ?viewport.querySelector<HTMLElement>(`[data-hud-region="${owner}"]`)?.getBoundingClientRect():null;
      const overlayDepth=anchor&&identity?Math.max(0,owner==="player"?anchor.top-identity.top:identity.bottom-anchor.bottom):0;
      const cardHeight=geometry.cardWidth*7/5;
      const halfAngle=geometry.spanDegrees*Math.PI/360;
      const fanSag=(cardHeight+geometry.fanRadius)*(1-Math.cos(halfAngle))+geometry.cardWidth/2*Math.sin(halfAngle);
      const exposedHeight=Math.min(cardHeight,Math.max(28,cardHeight*.6));
      const minimumCardInset=overlayDepth?Math.max(0,overlayDepth+exposedHeight-cardHeight+fanSag):0;
      const nextBounds: HandViewportBounds = {
        centerX: (safeLeft + safeRight) / 2,
        safeWidth: geometrySafeWidth,
        edgeOffset: anchor
          ? Math.max(0,owner==="player"?window.innerHeight-anchor.top:anchor.bottom)
          : handViewportEdgeOffset(window.innerHeight,playRect.top,playRect.bottom,owner),
        minimumCardInset,
        geometry,
      };

      setBounds((previous) => sameBounds(previous, nextBounds) ? previous : nextBounds);
    };

    const attach = () => {
      measure();
      if (typeof ResizeObserver === "undefined") return;

      const playArea = document.querySelector<HTMLElement>(
        '[data-gameplay-surface="true"]',
      );
      observer = new ResizeObserver(measure);
      const elements = [
        document.querySelector<HTMLElement>("[data-persistent-gameplay-hud]"),
        document.querySelector<HTMLElement>('[data-persistent-gameplay-hud] [data-hud-region="action"]'),
        document.querySelector<HTMLElement>('[data-persistent-gameplay-hud] [data-hud-region="progression"]'),
        playArea,
        playArea?.querySelector<HTMLElement>(
          `[data-zone-owner="${owner}"][data-zone-group="character-cards"]`,
        ),
        playArea?.querySelector<HTMLElement>(
          `[data-zone-owner="${owner}"][data-zone-group="play-area-cards"]`,
        ),
      ];
      for (const element of elements) {
        if (element) observer.observe(element);
      }
    };

    frame = window.requestAnimationFrame(attach);
    window.addEventListener("resize", measure);
    window.addEventListener("gameplay-viewport-moved",measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("gameplay-viewport-moved",measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, [cardCount, owner]);

  return bounds;
}

function cardStyle(rotationDegrees: number, zIndex: number, owner: HandOwner) {
  // The opponent fan is mirrored around the top pivot so its visual order
  // still runs left-to-right while the card backs face the opponent.
  const displayedRotation = owner === "opponent" ? -rotationDegrees : rotationDegrees;
  return {
    "--hand-rotation": `${displayedRotation}deg`,
    // The player hover treatment applies this opposite rotation inside the
    // already-positioned card, leaving the card in its fan slot while making
    // the face perfectly upright.
    "--hand-counter-rotation": `${-displayedRotation}deg`,
    zIndex,
  } as CSSProperties;
}

function handLayerStyle(bounds: HandViewportBounds | null) {
  if (!bounds) return undefined;
  return {
    left: bounds.centerX,
    width: bounds.safeWidth,
    "--hand-card-width": `${bounds.geometry.cardWidth}px`,
    "--hand-fan-radius": `${bounds.geometry.fanRadius}px`,
    "--hand-anchor-offset": `${bounds.edgeOffset}px`,
    "--hand-minimum-inset": `${bounds.minimumCardInset}px`,
  } as CSSProperties;
}

function PlayerHand({
  cards,
  bounds,
  match,
  playerId,
  actionMode,
  selectedCardId,
  selectedDiscardCardIds,
  onCardSelect,
  onDiscardCardSelect,
  dragEnabled,
  selectionLocked=false,
}: {
  cards: readonly GameCard[];
  bounds: HandViewportBounds | null;
  match: MatchState | null;
  playerId?: string;
  actionMode: HandActionMode;
  selectedCardId: string;
  selectedDiscardCardIds: readonly string[];
  onCardSelect?: (cardId: string) => void;
  onDiscardCardSelect?: (cardId: string) => void;
  dragEnabled: boolean;
  selectionLocked?:boolean;
}) {
  if (!cards.length) return null;
  const layout = handCardLayout(cards.length, bounds?.geometry.spanDegrees);

  const selectWithKeyboard = (
    event: KeyboardEvent<HTMLLIElement>,
    cardId: string,
    actionable: boolean,
  ) => {
    const select = actionMode === "discard" ? onDiscardCardSelect : onCardSelect;
    if (selectionLocked||event.repeat||!actionable || !select || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    select(cardId);
  };

  return (
    <section
      className={`${styles.handLayer} ${styles.playerHandLayer}`}
      style={handLayerStyle(bounds)}
      aria-label={`Your hand, ${cards.length} card${cards.length === 1 ? "" : "s"}`}
      data-zone-kind="hand"
      data-zone-owner="player"
      data-card-count={cards.length}
      data-action-mode={actionMode ?? undefined}
      data-safe-width={bounds ? Math.round(bounds.safeWidth) : undefined}
      data-rendered-width={bounds ? Math.round(bounds.geometry.renderedWidth) : undefined}
    >
      <ol className={styles.handCards}>
        {cards.map((card, index) => {
          const position = layout[index];
          const actionable = handCardIsActionable(match, playerId, card, actionMode);
          const draggable = dragEnabled && handDropActions(match,playerId,card.id).length>0;
          const selected = actionable && (actionMode === "discard"
            ? selectedDiscardCardIds.includes(card.id)
            : card.id === selectedCardId);
          return (
            <li
              className={`${styles.handCard} ${selected ? styles.selectedHandCard : ""}`}
              data-card-id={card.id}
              data-card-type={card.type}
              data-hand-drag-source={draggable ? "true" : undefined}
              data-actionable={actionable ? "true" : "false"}
              data-selected={selected ? "true" : "false"}
              style={cardStyle(position.rotationDegrees, position.zIndex, "player")}
              key={card.id}
              title={card.displayName || card.name}
              role={actionable ? "button" : undefined}
              tabIndex={actionable ? 0 : undefined}
              aria-pressed={actionable ? selected : undefined}
              aria-disabled={actionable&&selectionLocked?true:undefined}
              aria-label={actionable
                ? `${card.displayName || card.name}, choose for ${actionMode === "discard" ? "Discard" : actionMode === "energize" ? "Energize" : "Play Card"}`
                : undefined}
              onClick={() => !selectionLocked&&actionable && (actionMode === "discard"
                ? onDiscardCardSelect?.(card.id)
                : onCardSelect?.(card.id))}
              onKeyDown={(event) => selectWithKeyboard(event, card.id, actionable)}
            >
              <div className={styles.handCardSurface} data-hand-card-surface="true">
                <ResponsiveCardImage
                  className={styles.handCardImage}
                  src={card.art}
                  cardType={card.type}
                  alt={card.displayName || card.name}
                  eager
                  draggable={false}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function OpponentHand({
  cards,
  cardCount,
  bounds,
  revealFaces,
  now,
}: {
  cards: readonly GameCard[];
  cardCount: number;
  bounds: HandViewportBounds | null;
  revealFaces: boolean;
  now: number;
}) {
  if (!cardCount) return null;
  const layout = handCardLayout(cardCount, bounds?.geometry.spanDegrees);
  const revealedCount = revealFaces
    ? cardCount
    : cards.filter((card) => opponentHandCardIsRevealed(card, now)).length;

  return (
    <section
      className={`${styles.handLayer} ${styles.opponentHandLayer}`}
      style={handLayerStyle(bounds)}
      aria-label={revealedCount === 0
        ? `Opponent hand, ${cardCount} hidden card${cardCount === 1 ? "" : "s"}`
        : revealedCount === cardCount
          ? `Opponent hand, ${cardCount} revealed card${cardCount === 1 ? "" : "s"}`
          : `Opponent hand, ${revealedCount} revealed and ${cardCount - revealedCount} hidden cards`}
      data-zone-kind="hand"
      data-zone-owner="opponent"
      data-card-count={cardCount}
      data-hidden={revealedCount === cardCount ? "false" : "true"}
      data-revealed-count={revealedCount}
      data-safe-width={bounds ? Math.round(bounds.safeWidth) : undefined}
      data-rendered-width={bounds ? Math.round(bounds.geometry.renderedWidth) : undefined}
    >
      <ol className={styles.handCards}>
        {layout.map((position, index) => {
          const card = cards[index];
          const faceUp = Boolean(card) && (revealFaces || opponentHandCardIsRevealed(card, now));
          return (
            <li
              className={styles.handCard}
              style={cardStyle(position.rotationDegrees, position.zIndex, "opponent")}
              data-card-id={faceUp ? card?.id : undefined}
              data-card-type={faceUp ? card?.type : undefined}
              title={faceUp ? card?.displayName || card?.name : undefined}
              key={faceUp ? card!.id : `opponent-hidden-card-${index}`}
            >
              <div className={styles.handCardSurface} data-hand-card-surface="true">
                <ResponsiveCardImage
                  className={`${styles.handCardImage} ${faceUp ? "" : styles.opponentCardBack}`}
                  src={faceUp ? card!.art : CARD_BACK_ART}
                  cardType={faceUp ? card!.type : undefined}
                  alt={faceUp ? card!.displayName || card!.name : ""}
                  ariaHidden={!faceUp}
                  draggable={false}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function CardHandLayer({
  match,
  playerId,
  actionMode = null,
  selectedCardId = "",
  selectedDiscardCardIds = [],
  revealOpponentCards = false,
  dragEnabled = false,
  interactionLocked=false,
  onCardSelect,
  onDiscardCardSelect,
}: {
  match: MatchState | null;
  playerId?: string;
  actionMode?: HandActionMode;
  selectedCardId?: string;
  selectedDiscardCardIds?: readonly string[];
  revealOpponentCards?: boolean;
  dragEnabled?: boolean;
  interactionLocked?:boolean;
  onCardSelect?: (cardId: string) => void;
  onDiscardCardSelect?: (cardId: string) => void;
}) {
  const cards = playerHandCards(match, playerId);
  const opponentCards = opponentHandCards(match, playerId);
  const opponentCardCount = opponentHandCardCount(match, playerId);
  const revealOpponentAiCards = useAdministratorAiVisibility(match, playerId);
  const revealOpponentHand = revealOpponentCards || revealOpponentAiCards;
  const [revealClock, setRevealClock] = useState(() => Date.now());
  useEffect(() => {
    if (revealOpponentHand) return;
    const now = Date.now();
    const deadline = opponentCards.reduce((earliest, card) => {
      const until = Number(card.revealedToOpponentsUntil ?? 0);
      if (until <= now) return earliest;
      return earliest === 0 ? until : Math.min(earliest, until);
    }, 0);
    if (!deadline) return;
    const timer = window.setTimeout(() => setRevealClock(Date.now()), Math.max(0, deadline - now + 25));
    return () => window.clearTimeout(timer);
  }, [opponentCards, revealOpponentHand, revealClock]);
  const playerBounds = useHandViewportBounds("player", cards.length);
  const opponentBounds = useHandViewportBounds("opponent", opponentCardCount);
  const effectiveActionMode = (!onCardSelect&&!onDiscardCardSelect)?null:resolvedHandActionMode(match, playerId, actionMode);
  if (!cards.length && !opponentCardCount) return null;

  return (
    <>
      <LikelyCardImagePreloader sources={cards.filter((card) => handCardIsActionable(match, playerId, card, effectiveActionMode)).map((card) => card.art)} />
      <OpponentHand
        cards={opponentCards}
        cardCount={opponentCardCount}
        bounds={opponentBounds}
        revealFaces={revealOpponentHand}
        now={revealClock}
      />
      <PlayerHand
        cards={cards}
        bounds={playerBounds}
        match={match}
        playerId={playerId}
        actionMode={effectiveActionMode}
        dragEnabled={dragEnabled&&!interactionLocked}
        selectionLocked={interactionLocked||(!onCardSelect&&!onDiscardCardSelect)}
        selectedCardId={selectedCardId}
        selectedDiscardCardIds={selectedDiscardCardIds}
        onCardSelect={onCardSelect}
        onDiscardCardSelect={onDiscardCardSelect}
      />
    </>
  );
}
