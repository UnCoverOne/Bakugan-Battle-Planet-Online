"use client";

import {useCallback} from "react";
import {DamageIndicator,type DamagePresentation} from "./DamageIndicator";
import {MAX_ACTIVE_ANIMATIONS} from "./animation/core/scheduler";
import { OriginalImage } from "@/components/media/OriginalImage";
import { BakuCoreArt } from "@/components/bakucore/BakuCoreArt";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { GameCard, MatchState } from "../../lib/game";
import {
  energyCardCanTap,
  energyZoneViews,
  type EnergyZoneView,
} from "../../lib/energy";
import {
  deckEnergyFaceVisible,
  nextDeckEnergyFaceRevealExpiry,
} from "../../lib/energyVisibility";
import {
  playerCanDrawTurnCard,
  type TurnStartMatchState,
} from "../../lib/turnStart";
import { useBakuCorePresentation } from "./BakuCorePresentation";
import { useGameplayFocusSurface } from "./GameplayFocusLayer";
import { useAdministratorAiVisibility } from "../application/useAdministratorAiVisibility";
import {
  EMPTY_GAME_SCREEN_ZONE_STATE,
  buildGameScreenZoneState,
  buildHeldCoreZoneState,
  deckBackAssetCount,
  heldCoreFanSlot,
  safeCardCount,
  type CharacterCardSlot,
  type GameScreenOwnerState,
  type HeldCoreZoneView,
  type ZoneOwner,
} from "./gameScreenState";
import gameStyles from "./GameScreen.module.css";
import { Playmat } from "./Playmat";
import { LiveHideMatrix } from "./HideMatrix";
import coreStyles from "./HeldBakuCoreZone.module.css";
import characterStyles from "./CharacterCardPresentation.module.css";
import { ResponsiveCardImage } from "./ResponsiveCardImage";
import { boardStackPositions, PORTRAIT_BOARD_ZONE, gearOffsets, deckOffsets } from "./boardZoneGeometry";
import { ZoneCounter } from "./ZoneCounter";
import {useBoardChoiceHud} from "./boardChoiceHud";
import {CardZoneBrowser} from "./CardZoneBrowser";
import {observableMixedDeckField,renderableDeckInspectionField} from "./deckInspectionPresentation";
import {playableDiscardCards} from "./matchHudState";

const styles = { ...gameStyles, ...coreStyles, ...characterStyles };

const CARD_BACK_ART = "/assets/cards/card-back.png";
const ENERGY_SYMBOL_ART = "/assets/symbols/energy.svg";
const CARD_PREVIEW_CLEAR_EVENT = "bbp-card-preview-clear";

type CardStackZoneKind = "discard-pile" | "deck";
type CardStackZoneDefinition = {
  kind: CardStackZoneKind;
  lines: readonly string[];
};
type OwnerZoneCounts = {
  hero: number;
  deck: number;
  discardPile: number;
};
type EnergyTapHandler = (cardId: string) => void | Promise<void>;
type DrawHandler = () => void | Promise<void>;

export type GameScreenZoneCounts = Record<ZoneOwner, OwnerZoneCounts>;

const EMPTY_ZONE_COUNTS: GameScreenZoneCounts = {
  player: { hero: 0, deck: 0, discardPile: 0 },
  opponent: { hero: 0, deck: 0, discardPile: 0 },
};

const PLAYER_CHARACTER_CARD_SLOTS: readonly CharacterCardSlot[] = [1, 2, 3];
const OPPONENT_CHARACTER_CARD_SLOTS: readonly CharacterCardSlot[] = [3, 2, 1];

const PLAYER_CARD_STACK_ZONES: readonly CardStackZoneDefinition[] = [
  { kind: "discard-pile", lines: ["Discard", "Pile"] },
  { kind: "deck", lines: ["Deck"] },
];

const OPPONENT_CARD_STACK_ZONES: readonly CardStackZoneDefinition[] = [
  { kind: "deck", lines: ["Deck"] },
  { kind: "discard-pile", lines: ["Discard", "Pile"] },
];

function ownerLabel(owner: ZoneOwner) {
  return owner === "player" ? "Your" : "Opponent";
}

function stackCount(counts: OwnerZoneCounts, kind: CardStackZoneKind) {
  return safeCardCount(kind === "deck" ? counts.deck : counts.discardPile);
}

function ZoneLabel({ lines }: { lines: readonly string[] }) {
  return <>{lines.map((line) => <span className={styles.zoneLabel} key={line}>{line}</span>)}</>;
}

function HeldCoreZone({
  owner,
  zone,
  hiddenCells,
}: {
  owner: ZoneOwner;
  zone: HeldCoreZoneView;
  hiddenCells: ReadonlySet<string>;
}) {
  const { slot, bakugan, placements } = zone;
  const visibleCount=placements.filter(placement=>!hiddenCells.has(placement.cell)).length;
  const label = bakugan
    ? `${bakugan.name} BakuCore zone, ${visibleCount} BakuCore${visibleCount === 1 ? "" : "s"}`
    : `${ownerLabel(owner)} Character Card ${slot} BakuCore zone, 0 BakuCores`;

  return (
    <div
      className={styles.heldCoreZone}
      data-core-zone-id={`${owner}-bakucore-${slot}`}
      data-zone-owner={owner}
      data-slot={slot}
      data-bakugan-id={bakugan?.id}
      data-core-count={visibleCount}
      aria-label={label}
    >
      <span className={styles.heldCoreZoneLabel} aria-hidden="true">BAKUCORE</span>
      {placements.map((placement, index) => {
        if(hiddenCells.has(placement.cell))return null;
        const fan=heldCoreFanSlot(placements.length,index);
        const style = {
          "--held-core-left": `${fan.leftPercent}%`,
          "--held-core-width": `${fan.widthPercent}%`,
          "--held-core-rotation": `${fan.rotationDegrees}deg`,
          "--held-core-order": index,
        } as CSSProperties;
        return (
          <BakuCoreArt
            core={placement.core}
            className={styles.heldCore}
            alt={placement.core.name}
            draggable={false}
            data-core-cell={placement.cell}
            style={style}
            key={placement.cell}
          />
        );
      })}
    </div>
  );
}

function BakuGearZone({
  owner,
  bakugan,
}: {
  owner: ZoneOwner;
  bakugan: HeldCoreZoneView["bakugan"];
}) {
  const gear = bakugan?.bakuGear ?? [];
  const offsets = gearOffsets(gear.length);
  if (!bakugan || !gear.length) return null;

  return (
    <div
      className={styles.bakuGearZone}
      data-zone-kind="baku-gear"
      data-zone-owner={owner}
      data-bakugan-id={bakugan.id}
      data-gear-count={gear.length}
      aria-label={`${bakugan.name} Baku-Gear zone, ${gear.length} attached Baku-Gear card${gear.length === 1 ? "" : "s"}`}
    >
      <span className={styles.bakuGearZoneLabel} aria-hidden="true">BAKU-GEAR</span>
      <div className={styles.bakuGearCards}>
        {gear.map((card, index) => (
          <figure
            className={styles.bakuGearCard}
            data-card-id={card.id}
            data-card-catalog-id={card.catalogId}
            data-card-type={card.type}
            style={{
              "--gear-order": index,
              "--gear-stagger": `calc(var(--board-card-width) * ${offsets[index]})`,
            } as CSSProperties}
            key={card.id}
          >
            <ResponsiveCardImage
              className={styles.bakuGearImage}
              src={card.art}
              cardType={card.type}
              alt={card.displayName || card.name}
              eager={bakugan.open}
              draggable={false}
              dataCardId={card.id}
            />
          </figure>
        ))}
      </div>
    </div>
  );
}

function CharacterCardZone({
  owner,
  zone,
  activeBakuganId,
  hiddenCells,
}: {
  owner: ZoneOwner;
  zone: HeldCoreZoneView;
  activeBakuganId?:string;
  hiddenCells:ReadonlySet<string>;
}) {
  const { slot, bakugan } = zone;
  const characterCard = bakugan?.character;
  const evoCard = bakugan?.evoStack.at(-1);
  const fusionCard = bakugan?.fused ? bakugan.fusionCharacter : undefined;
  const baseCard=fusionCard??characterCard;
  const card=evoCard??baseCard;
  const active=Boolean(bakugan&&activeBakuganId===bakugan.id);
  const cardKind = evoCard ? "Evo" : fusionCard ? "Fusion Character" : "Character";
  const label = card
    ? `${ownerLabel(owner)} ${cardKind} Card ${slot}: ${card.displayName || card.name}`
    : `${ownerLabel(owner)} Character Card ${slot} zone`;

  return (
    <li className={styles.characterCardSlot} data-character-slot={slot} data-character-active={active?"true":"false"} data-faction={bakugan?.faction} data-evo-count={bakugan?.evoStack.length}>
      <HeldCoreZone owner={owner} zone={zone} hiddenCells={hiddenCells} />
      <div className={styles.characterCardLayer} data-character-presentation>
        <BakuGearZone owner={owner} bakugan={bakugan} />
        <div
          className={styles.characterCardZone}
          data-zone-kind="character-card"
          data-zone-owner={owner}
          data-zone-id={`${owner}-character-card-${slot}`}
          data-slot={slot}
          data-bakugan-id={bakugan?.id}
          data-card-id={card?.id}
          data-card-type={card?.type}
          data-faction={bakugan?.faction}
          data-evo-count={bakugan?.evoStack.length}
          data-evo-top-id={evoCard?.id}
          data-base-character-card-id={characterCard?.id}
          data-fusion-character-card-id={fusionCard?.id}
          data-fused={bakugan?.fused ? "true" : "false"}
          data-evo-card-id={evoCard?.id}
          data-character-open={bakugan?.open ? "true" : "false"}
          aria-label={label}
        >
          {baseCard ? (
            <ResponsiveCardImage
              className={styles.characterCardImage}
              src={baseCard.art}
              cardType={baseCard.type}
              alt={baseCard.displayName || baseCard.name}
              eager={bakugan?.open}
              draggable={false}
              dataCardId={baseCard.id}
              key={baseCard.id}
            />
          ) : <ZoneLabel lines={["Character", `Card ${slot}`]} />}
          {bakugan&&bakugan.evoStack.length>0&&<div className={styles.evoStack} data-evo-stack="true" data-evo-count={bakugan.evoStack.length} aria-label={`${bakugan.name} Evo stack, ${bakugan.evoStack.length} cards`}>
            {bakugan.evoStack.map((evo,index)=>{
              const depth=bakugan.evoStack.length-index-1;
              return <ResponsiveCardImage className={styles.evoCard} src={evo.art} cardType={evo.type} alt={evo.displayName||evo.name} draggable={false} dataCardId={evo.id} key={evo.id}
                style={{"--evo-order":index,"--evo-offset-x":`${Math.min(4,depth)*-1.2}%`,"--evo-offset-y":`${Math.min(4,depth)*-.8}%`} as CSSProperties}/>;
            })}
            <span className={styles.evoBadge} aria-hidden="true">EVO {bakugan.evoStack.length}</span>
          </div>}
          {bakugan?.open&&<span className={styles.openIndicator} data-character-open-indicator="true" aria-hidden="true">OPEN</span>}
        </div>
      </div>
    </li>
  );
}

function DeckStack({ count, owner }: { count: number; owner: ZoneOwner }) {
  const visualCount = deckBackAssetCount(count);
  if (visualCount === 0) return null;

  return (
    <div className={styles.deckBackStack} aria-hidden="true">
      {Array.from({ length: visualCount }, (_, index) => {
        const offset = deckOffsets(visualCount)[index];
        const style = {
          "--deck-x": `calc(var(--board-card-width) * ${offset})`,
          "--deck-y": `calc(var(--board-card-width) * ${-offset})`,
          "--deck-order": index,
        } as CSSProperties;
        return (
          <OriginalImage
            data-shuffle-back="" className={styles.deckBackCard}
            src={CARD_BACK_ART}
            alt=""
            draggable={false}
            data-zone-owner={owner}
            style={style}
            key={`${owner}-deck-back-${index}`}
          />
        );
      })}
    </div>
  );
}

// Keep one settled face below each possible active flight (bounded by the
// runtime's budget). Key the actual image by physical instance, not stack slot.
function DiscardCard({ cards }: { cards:readonly GameCard[] }) {
  return <>{cards.slice(-(MAX_ACTIVE_ANIMATIONS+1)).reverse().map((card,index)=>
    <DiscardStackFace key={card.id} card={card} index={index}/>)}</>;
}
function DiscardStackFace({card,index}:{card:GameCard;index:number}){
  const wrapper=useRef<HTMLSpanElement>(null),[ready,setReady]=useState(false);
  useLayoutEffect(()=>{
    const image=wrapper.current?.querySelector("img");if(!image)return;
    let active=true;
    const loaded=()=>{if(image.naturalWidth<=0)return;const decoded=image.decode?.();if(decoded)void decoded.then(()=>{if(active)setReady(true);}).catch(()=>{});else if(active)setReady(true);};
    image.addEventListener("load",loaded);if(image.complete)loaded();
    return()=>{active=false;image.removeEventListener("load",loaded);};
  },[card.art]);
  return <span ref={wrapper} className={styles.discardFace} style={{zIndex:20-index,visibility:ready?undefined:"hidden"}}>
    <span className={styles.discardSlot} data-card-id={card.id}>
      <ResponsiveCardImage eager={index===0} className={styles.stackArtwork}
        src={card.art} cardType={card.type} alt={index===0?card.displayName||card.name:""}
        ariaHidden={index!==0} draggable={false}/>
    </span>
  </span>;
}

function CardStackZone({
  owner,
  kind,
  lines,
  count,
  latestDiscard,
  discardCards,
  discardOpen,
  drawAvailable = false,
  drawPending = false,
  onDrawDeck,
  damage,
  damagePending=false,
  onFlipDamage,
  onFlipTieBreak,
  tieBreakPending=false,
  onOpenDiscard,
}: {
  owner: ZoneOwner;
  kind: CardStackZoneKind;
  lines: readonly string[];
  count: number;
  latestDiscard: GameCard | null;
  discardCards:readonly GameCard[];
  discardOpen: boolean;
  drawAvailable?: boolean;
  drawPending?: boolean;
  onDrawDeck?: () => void;
  damage?:DamagePresentation|null;
  damagePending?:boolean;
  onFlipDamage?:()=>void;
  onFlipTieBreak?:()=>void;
  tieBreakPending?:boolean;
  onOpenDiscard: (owner: ZoneOwner) => void;
}) {
  const label = lines.join(" ");
  const cardCount = safeCardCount(count);
  const hasVisual = kind === "deck" ? cardCount > 0 : Boolean(latestDiscard);
  const canOpenDiscard = kind === "discard-pile" && cardCount > 0;
  const canDrawDeck = kind === "deck" && owner === "player" && drawAvailable && Boolean(onDrawDeck);
  const canFlipDamage=kind==="deck"&&owner==="player"&&Boolean(damage?.view.canFlip&&onFlipDamage)&&!damagePending;
  const canFlipTieBreak=kind==="deck"&&owner==="player"&&Boolean(onFlipTieBreak)&&!tieBreakPending;
  const flipSelected=kind==="discard-pile"&&Boolean(damage?.view.revealedId&&latestDiscard?.id===damage.view.revealedId);
  const interactive = canOpenDiscard || canDrawDeck || canFlipDamage || canFlipTieBreak;
  const activate = () => {
    if (canFlipTieBreak) onFlipTieBreak?.();
    else if (canFlipDamage) onFlipDamage?.();
    else if (canDrawDeck) onDrawDeck?.();
    else if (canOpenDiscard) onOpenDiscard(owner);
  };
  const className = [
    styles.cardStackZone,
    canOpenDiscard ? styles.cardStackZoneInteractive : "",
    canDrawDeck||canFlipDamage||canFlipTieBreak ? styles.cardStackZoneDrawReady : "",
    (drawPending||tieBreakPending) && kind === "deck" && owner === "player" ? styles.cardStackZoneDrawPending : "",
  ].filter(Boolean).join(" ");
  const interactionLabel = canFlipTieBreak?", flip top card for Tie Break":canFlipDamage?", flip next damage card":canDrawDeck
    ? ", click to draw"
    : canOpenDiscard ? ", open discard pile" : "";

  return (
    <li
      className={className}
      data-zone-kind={kind}
      data-zone-owner={owner}
      data-zone-id={`${owner}-${kind}`}
      data-card-id={kind === "discard-pile" ? latestDiscard?.id : undefined}
      data-card-type={kind === "discard-pile" ? latestDiscard?.type : undefined}
      data-card-count={cardCount}
      data-top-card-id={kind === "discard-pile" ? latestDiscard?.id : undefined}
      data-damage-flip-available={canFlipDamage?"true":undefined}
      data-tie-break-flip-available={canFlipTieBreak?"true":undefined}
      data-revealed-flip={flipSelected?"true":undefined}
      data-draw-available={canDrawDeck ? "true" : undefined}
      data-draw-pending={drawPending && kind === "deck" && owner === "player" ? "true" : undefined}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-busy={(drawPending||tieBreakPending||Boolean(damage&&damagePending)) && kind === "deck" && owner === "player" ? true : undefined}
      aria-haspopup={canOpenDiscard ? "dialog" : undefined}
      aria-expanded={canOpenDiscard ? discardOpen : undefined}
      aria-label={`${ownerLabel(owner)} ${label} zone, ${cardCount} cards${interactionLabel}`}
      onClick={activate}
      onKeyDown={(event) => {
        if (!interactive || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        activate();
      }}
    >
      {!hasVisual && <ZoneLabel lines={lines} />}
      {kind === "deck"
        ? <DeckStack count={cardCount} owner={owner} />
        : <DiscardCard cards={discardCards} />}
      <ZoneCounter>{cardCount}</ZoneCounter>
      {kind==="deck"&&damage&&<DamageIndicator presentation={damage}/>}
    </li>
  );
}

function HeroStack({
  cards,
}: {
  cards: readonly GameCard[];
}) {
  if (!cards.length) return null;
  const upright = cards.map(() => false);
  const positions = boardStackPositions(upright);
  const portraitPositions = boardStackPositions(upright,PORTRAIT_BOARD_ZONE);

  return (
    <div className={styles.heroCardStack}>
      {cards.map((card, index) => {
        const left = positions[index];
        const style = { "--hero-left": `${left}%`, "--hero-left-portrait": `${portraitPositions[index]}%`, "--hero-order": index } as CSSProperties;
        return (
          <span className={styles.heroSlot} data-card-id={card.id} style={style} key={card.id}>
            <ResponsiveCardImage className={styles.stackArtwork} src={card.art} cardType={card.type}
              alt={card.displayName || card.name} draggable={false}/>
          </span>
        );
      })}
    </div>
  );
}

function HeroZone({
  owner,
  cards,
  count,
}: {
  owner: ZoneOwner;
  cards: readonly GameCard[];
  count: number;
}) {
  const cardCount = safeCardCount(count);
  return (
    <div
      className={styles.heroZone}
      data-zone-kind="hero"
      data-zone-owner={owner}
      data-zone-id={`${owner}-hero`}
      data-card-count={cardCount}
      aria-label={`${ownerLabel(owner)} Hero zone, ${cardCount} cards`}
    >
      {!cards.length && <ZoneLabel lines={["Hero", "Zone"]} />}
      <HeroStack cards={cards} />
      <ZoneCounter>{cardCount}</ZoneCounter>
    </div>
  );
}

function EnergyCardStack({
  owner,
  energy,
  pendingCardId,
  onTap,
  canTap,
  revealFaces = false,
  temporaryRevealCardIds,
}: {
  owner: ZoneOwner;
  energy: EnergyZoneView;
  pendingCardId?: string;
  onTap?: EnergyTapHandler;
  canTap?: (cardId: string) => boolean;
  revealFaces?: boolean;
  temporaryRevealCardIds?: ReadonlySet<string>;
}) {
  const targeting=useBoardChoiceHud()?.targetKind==="energy";
  if (!energy.cards.length) return null;
  const tappedIds = new Set(energy.unchargedEnergyIds);
  const tappedPattern = energy.cards.map(card => tappedIds.has(card.id));
  const positions = boardStackPositions(tappedPattern);
  const portraitPositions = boardStackPositions(tappedPattern,PORTRAIT_BOARD_ZONE);

  return (
    <div className={styles.energyCardStack}>
      {energy.cards.map((card, index) => {
        const tapped = tappedIds.has(card.id);
        const faceVisible = revealFaces || temporaryRevealCardIds?.has(card.id) === true;
        const actionable = owner === "player"
          && Boolean(onTap)
          && !tapped
          && pendingCardId !== card.id
          && (canTap?.(card.id) ?? true);
        const left = positions[index];
        const style = {
          "--energy-left": `${left}%`,
          "--energy-left-portrait": `${portraitPositions[index]}%`,
          "--energy-order": index,
        } as CSSProperties;

        return (
          <button
            type="button"
            className={`${styles.energyCard} ${tapped ? styles.energyCardTapped : ""}`}
            style={style}
            data-card-id={card.id}
            data-tapped={tapped ? "true" : "false"}
            aria-pressed={tapped}
            aria-label={tapped
              ? `${ownerLabel(owner)} Energy card ${index + 1}, tapped`
              : `${ownerLabel(owner)} Energy card ${index + 1}${owner === "player" ? ", tap to generate 1 Energy" : ""}`}
            disabled={!actionable&&!targeting}
            onClick={() => {if(!targeting)onTap?.(card.id);}}
            key={card.id}
          >
            <OriginalImage
              src={faceVisible ? card.art : CARD_BACK_ART}
              alt={faceVisible ? card.displayName || card.name : ""}
              aria-hidden={!faceVisible}
              data-hidden={faceVisible ? "false" : "true"}
              draggable={false}
            />
          </button>
        );
      })}
    </div>
  );
}

function EnergyZone({
  owner,
  energy,
  pendingCardId,
  onTap,
  canTap,
  revealFaces = false,
  temporaryRevealCardIds,
}: {
  owner: ZoneOwner;
  energy: EnergyZoneView;
  pendingCardId?: string;
  onTap?: EnergyTapHandler;
  canTap?: (cardId: string) => boolean;
  revealFaces?: boolean;
  temporaryRevealCardIds?: ReadonlySet<string>;
}) {
  return (
    <div
      className={styles.energyZone}
      data-zone-kind="energy"
      data-zone-owner={owner}
      data-zone-id={`${owner}-energy`}
      data-card-count={energy.cards.length}
      data-charged-card-count={energy.chargedEnergyCount}
      data-available-energy={energy.availableEnergy}
      aria-label={`${ownerLabel(owner)} Energy Card zone, ${energy.chargedEnergyCount} charged of ${energy.cards.length} cards, ${energy.availableEnergy} produced Energy available`}
    >
      {!energy.cards.length && <ZoneLabel lines={["Energy", "Card Zone"]} />}
      <EnergyCardStack
        owner={owner}
        energy={energy}
        pendingCardId={pendingCardId}
        onTap={onTap}
        canTap={canTap}
        revealFaces={revealFaces}
        temporaryRevealCardIds={temporaryRevealCardIds}
      />
      <ZoneCounter energy label={`${energy.availableEnergy} available Energy`}>
        <span>{energy.availableEnergy}</span>
        <OriginalImage src={ENERGY_SYMBOL_ART} alt="Energy" draggable={false} />
      </ZoneCounter>
      <ZoneCounter wide>
        {safeCardCount(energy.chargedEnergyCount)}/{safeCardCount(energy.cards.length)}
      </ZoneCounter>
    </div>
  );
}

function PlayerZoneLayout({
  owner,
  counts,
  state,
  coreZones,
  hiddenCoreCells,
  activeBakuganId,
  energy,
  pendingEnergyCardId,
  onTapEnergyCard,
  canTapEnergyCard,
  revealEnergyFaces = false,
  temporaryEnergyRevealCardIds,
  drawAvailable = false,
  drawPending = false,
  onDrawDeck,
  damage,
  damagePending=false,
  onFlipDamage,
  onFlipTieBreak,
  tieBreakPending=false,
  openDiscardOwner,
  onOpenDiscard,
}: {
  owner: ZoneOwner;
  counts: OwnerZoneCounts;
  state: GameScreenOwnerState;
  coreZones: readonly HeldCoreZoneView[];
  hiddenCoreCells:ReadonlySet<string>;
  activeBakuganId?:string;
  energy: EnergyZoneView;
  pendingEnergyCardId?: string;
  onTapEnergyCard?: EnergyTapHandler;
  canTapEnergyCard?: (cardId: string) => boolean;
  revealEnergyFaces?: boolean;
  temporaryEnergyRevealCardIds?: ReadonlySet<string>;
  drawAvailable?: boolean;
  drawPending?: boolean;
  onDrawDeck?: () => void;
  damage?:DamagePresentation|null;
  damagePending?:boolean;
  onFlipDamage?:()=>void;
  onFlipTieBreak?:()=>void;
  tieBreakPending?:boolean;
  openDiscardOwner: ZoneOwner | null;
  onOpenDiscard: (owner: ZoneOwner) => void;
}) {
  const isOpponent = owner === "opponent";
  const characterSlots = isOpponent
    ? (coreZones.length === 4 ? [4, ...OPPONENT_CHARACTER_CARD_SLOTS] as const : OPPONENT_CHARACTER_CARD_SLOTS)
    : (coreZones.length === 4 ? [...PLAYER_CHARACTER_CARD_SLOTS, 4] as const : PLAYER_CHARACTER_CARD_SLOTS);
  const cardStackZones = isOpponent
    ? OPPONENT_CARD_STACK_ZONES
    : PLAYER_CARD_STACK_ZONES;

  return (
    <>
      <section
        className={`${styles.characterCardArea} ${
          isOpponent ? styles.opponentCharacterCardArea : styles.playerCharacterCardArea
        }`}
        data-zone-owner={owner}
        data-zone-group="character-cards"
        data-temporary-combatant={coreZones.length === 4 ? "true" : undefined}
        aria-label={`${ownerLabel(owner)} Bakugan Character card area`}
      >
        <ol className={styles.characterCardZones}>
          {characterSlots.map((slot) => (
            <CharacterCardZone
              key={`${owner}-${slot}`}
              owner={owner}
              zone={coreZones[slot - 1] ?? { slot, bakugan: null, placements: [] }}
              hiddenCells={hiddenCoreCells}
              activeBakuganId={activeBakuganId}
            />
          ))}
        </ol>
      </section>

      <section
        className={`${styles.cardStackArea} ${
          isOpponent ? styles.opponentCardStackArea : styles.playerCardStackArea
        }`}
        data-zone-owner={owner}
        data-zone-group="play-area-cards"
        aria-label={`${ownerLabel(owner)} Energy, Hero, deck, and discard pile area`}
      >
        <EnergyZone
          owner={owner}
          energy={energy}
          pendingCardId={pendingEnergyCardId}
          onTap={onTapEnergyCard}
          canTap={canTapEnergyCard}
          revealFaces={revealEnergyFaces}
          temporaryRevealCardIds={temporaryEnergyRevealCardIds}
        />
        <div className={styles.cardStackMain}>
          <HeroZone
            owner={owner}
            cards={state.heroCards}
            count={counts.hero}
          />
          <ol className={styles.cardStackZones}>
            {cardStackZones.map((zone) => (
              <CardStackZone
                key={`${owner}-${zone.kind}`}
                owner={owner}
                {...zone}
                count={stackCount(counts, zone.kind)}
                latestDiscard={state.latestDiscard}
                discardCards={state.discardCards}
                discardOpen={openDiscardOwner === owner}
                drawAvailable={zone.kind === "deck" && owner === "player" && drawAvailable}
                drawPending={zone.kind === "deck" && owner === "player" && drawPending}
                onDrawDeck={zone.kind === "deck" && owner === "player" ? onDrawDeck : undefined}
                damage={damage}
                damagePending={damagePending}
                onFlipDamage={onFlipDamage}
                onFlipTieBreak={onFlipTieBreak}
                tieBreakPending={tieBreakPending}
                onOpenDiscard={onOpenDiscard}
              />
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}

export function GameScreen({
  onExit,
  onDrawCard,
  onTapEnergyCard,onPlayDiscard,
  match,
  playerId,
  presentationMode = "live",
  enableSnapshotActions = false,
  onEditTestZone,
  containerLayout = false,
  logicalClock,
  playmatId,
  placementMode,
  damage,
  damagePending=false,
  onFlipDamage,
  onFlipTieBreak,
  tieBreakPending=false,
  zoneCounts = EMPTY_ZONE_COUNTS,
}: {
  onExit?: () => void;
  onDrawCard?: DrawHandler;
  onTapEnergyCard?: EnergyTapHandler;
  onPlayDiscard?:(id:string)=>Promise<void>|void;
  match?: MatchState | null;
  playerId?: string;
  presentationMode?: "live" | "replay";
  enableSnapshotActions?:boolean;
  onEditTestZone?:(owner:"player"|"opponent",zone:"discard")=>void;
  containerLayout?: boolean;
  logicalClock?:number;
  playmatId?: string;
  placementMode?: "initial"|"return"|null;
  damage?:DamagePresentation|null;
  damagePending?:boolean;
  onFlipDamage?:()=>void;
  onFlipTieBreak?:()=>void;
  tieBreakPending?:boolean;
  zoneCounts?: GameScreenZoneCounts;
}) {
  const registerFocusSurface = useGameplayFocusSurface();
  const [pendingEnergyCardId, setPendingEnergyCardId] = useState("");
  const [energyError, setEnergyError] = useState("");
  const [drawPending, setDrawPending] = useState(false);
  const [drawError, setDrawError] = useState("");
  const [drawClock, setDrawClock] = useState(() => Date.now());
  const [energyRevealClock, setEnergyRevealClock] = useState(() => Date.now());
  const [openDiscardOwner, setOpenDiscardOwner] = useState<ZoneOwner | null>(null);
  const [discardPlayError,setDiscardPlayError]=useState(""),[discardPlayBusy,setDiscardPlayBusy]=useState(false);
  const discardPlayLock=useRef(false);
  const targetingSession=useBoardChoiceHud();
  const placementLocked=Boolean(placementMode||match?.phase==="startingPlayer"||match?.phase==="retract"||match?.phase==="placement");
  const activeTargeting=!placementLocked&&(presentationMode==="live"||enableSnapshotActions)&&targetingSession&&targetingSession.matchId===match?.id?targetingSession:null;
  const discardTargeting=activeTargeting?.targetKind==="discard-pile-cards"?activeTargeting:null;
  const previousDiscard=useRef<{id:string;owner:ZoneOwner|null}|null>(null);
  const discardTargetId=activeTargeting?.id??"";
  useEffect(()=>{
    if(!discardTargetId){if(previousDiscard.current){setOpenDiscardOwner(previousDiscard.current.owner);previousDiscard.current=null;}return;}
    if(previousDiscard.current?.id!==discardTargetId){if(!previousDiscard.current)previousDiscard.current={id:discardTargetId,owner:openDiscardOwner};else previousDiscard.current.id=discardTargetId;}
    const owners=discardTargeting?.discardOwners??[];
    if(!owners.length&&openDiscardOwner)setOpenDiscardOwner(null);
    else if(owners.length&&(!openDiscardOwner||!owners.includes(openDiscardOwner)))setOpenDiscardOwner(owners[0]);
  },[discardTargetId,discardTargeting?.discardOwners,openDiscardOwner]);
  const { hiddenCoreCells,phase:rollPhase } = useBakuCorePresentation();

  const zoneState = match
    ? buildGameScreenZoneState(match, playerId)
    : EMPTY_GAME_SCREEN_ZONE_STATE;
  const heldCoreZones = buildHeldCoreZoneState(match, playerId,rollPhase==="target"||rollPhase==="trace"?hiddenCoreCells:[]);
  const energyState = energyZoneViews(match, playerId);
  const revealOpponentAiCards = useAdministratorAiVisibility(match, playerId);
  const localPlayerId = playerId ?? match?.players[0]?.id;
  const opposingPlayerId=match?.players.find(player=>player.id!==localPlayerId)?.id;
  const deckBrowserActive=(presentationMode==="live"||enableSnapshotActions)&&!match?.triggerOrders.some(r=>!r.orderedIds)&&Boolean(activeTargeting?.presentation==="deck-browser"||renderableDeckInspectionField(match?.pendingChoice?.schema.fields,localPlayerId)||observableMixedDeckField(match?.pendingChoice?.schema.fields,localPlayerId));
  const discardPlayable=onPlayDiscard&&openDiscardOwner==="player"&&!activeTargeting?new Set(playableDiscardCards(match,localPlayerId).map(c=>c.id)):undefined;
  const playDiscard=async(id:string)=>{if(!onPlayDiscard||discardPlayLock.current||!discardPlayable?.has(id))return;discardPlayLock.current=true;setDiscardPlayBusy(true);setDiscardPlayError("");try{await onPlayDiscard(id);setOpenDiscardOwner(null);}catch(cause){setDiscardPlayError(cause instanceof Error?cause.message:"Could not play card.");}finally{discardPlayLock.current=false;setDiscardPlayBusy(false);}};
  const temporaryEnergyFaceCardIds = new Set(
    energyState.player.cards
      .filter((card) => deckEnergyFaceVisible(card, energyRevealClock))
      .map((card) => card.id),
  );
  const turnStartState = match as TurnStartMatchState | null | undefined;
  const drawAvailable = Boolean(
    onDrawCard
    && !drawPending
    && playerCanDrawTurnCard(match, localPlayerId, logicalClock??drawClock),
  );
  const resolvedCounts: GameScreenZoneCounts = match
    ? {
      player: {
        hero: zoneState.player.heroCards.length,
        deck: zoneState.player.deckCount,
        discardPile: zoneState.player.discardCount,
      },
      opponent: {
        hero: zoneState.opponent.heroCards.length,
        deck: zoneState.opponent.deckCount,
        discardPile: zoneState.opponent.discardCount,
      },
    }
    : zoneCounts;

  useLayoutEffect(() => {
    setEnergyRevealClock(Date.now());
  }, [match?.id, match?.version]);

  const nextEnergyRevealExpiry = nextDeckEnergyFaceRevealExpiry(
    energyState.player.cards,
    energyRevealClock,
  );
  useEffect(() => {
    if (nextEnergyRevealExpiry == null) return;
    const delay = Math.max(0, nextEnergyRevealExpiry - Date.now());
    const timeout = window.setTimeout(() => setEnergyRevealClock(Date.now()), delay + 20);
    return () => window.clearTimeout(timeout);
  }, [nextEnergyRevealExpiry]);

  useEffect(() => {
    setDrawClock(Date.now());
    const readyAt = turnStartState?.drawReadyAt;
    if (!readyAt) return;
    const delay = readyAt - Date.now();
    if (delay <= 0) return;
    const timeout = window.setTimeout(() => setDrawClock(Date.now()), delay + 20);
    return () => window.clearTimeout(timeout);
  }, [match?.id, match?.version, turnStartState?.drawReadyAt]);

  const closeDiscard = useCallback(() => {if(!discardTargeting)setOpenDiscardOwner(null);},[discardTargeting]);
  const openDiscard = (owner: ZoneOwner) => {
    if(placementLocked||deckBrowserActive||activeTargeting&&(!discardTargeting||!discardTargeting.discardOwners?.includes(owner)))return;
    setDiscardPlayError("");
    if (!zoneState[owner].discardCards.length) return;
    window.dispatchEvent(new Event(CARD_PREVIEW_CLEAR_EVENT));
    setOpenDiscardOwner(owner);
  };

  useEffect(() => {
    if (!onExit && !openDiscardOwner) return;
    const exitOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape"||event.defaultPrevented||activeTargeting||match?.pendingChoice||match?.triggerOrders.some(r=>!r.orderedIds)) return;
      event.preventDefault();
      if (openDiscardOwner) closeDiscard();
      else onExit?.();
    };
    window.addEventListener("keydown", exitOnEscape);
    return () => window.removeEventListener("keydown", exitOnEscape);
  }, [onExit, openDiscardOwner, activeTargeting, match?.pendingChoice, match?.triggerOrders, closeDiscard]);

  useEffect(() => {
    if (openDiscardOwner && !zoneState[openDiscardOwner].discardCards.length) {
      setOpenDiscardOwner(null);
    }
  }, [match?.version, openDiscardOwner, zoneState]);

  const drawFromDeck = async () => {
    if (!onDrawCard || drawPending || !playerCanDrawTurnCard(match, localPlayerId, logicalClock??Date.now())) return;
    setDrawPending(true);
    setDrawError("");
    try {
      await onDrawCard();
    } catch (error) {
      setDrawError(error instanceof Error ? error.message : "The card could not be drawn.");
    } finally {
      setDrawPending(false);
    }
  };

  const tapEnergy = async (cardId: string) => {
    if (!onTapEnergyCard || pendingEnergyCardId) return;
    setPendingEnergyCardId(cardId);
    setEnergyError("");
    try {
      await onTapEnergyCard(cardId);
    } catch (error) {
      setEnergyError(error instanceof Error ? error.message : "Energy card could not be tapped.");
    } finally {
      setPendingEnergyCardId("");
    }
  };

  useEffect(()=>{if(placementLocked)setOpenDiscardOwner(null);},[placementLocked]);

  const openDiscardCards = openDiscardOwner
    ? zoneState[openDiscardOwner].discardCards
    : [];

  return (
    <>
      <div
        className={`${styles.screen} ${presentationMode === "replay" ? styles.replayScreen : ""}`}
        data-presentation-mode={presentationMode}
        data-container-layout={containerLayout||undefined}
        data-core-placement-mode={placementMode||undefined}
      >
        <div ref={registerFocusSurface} className={styles.playArea} data-gameplay-surface="true" aria-label="Game play area">
          <Playmat playmatId={playmatId} />
          <LiveHideMatrix cells={(match?.placements??[]).map(p=>p.cell)} placement={Boolean(placementMode)}/>

          <PlayerZoneLayout
            owner="opponent"
            counts={resolvedCounts.opponent}
            state={zoneState.opponent}
            coreZones={heldCoreZones.opponent}
            hiddenCoreCells={hiddenCoreCells}
            activeBakuganId={opposingPlayerId?match?.selected[opposingPlayerId]:undefined}
            energy={energyState.opponent}
            damage={damage?.view.ownerId===opposingPlayerId?damage:null}
            revealEnergyFaces={revealOpponentAiCards}
            openDiscardOwner={openDiscardOwner}
            onOpenDiscard={openDiscard}
          />
          <PlayerZoneLayout
            owner="player"
            counts={resolvedCounts.player}
            state={zoneState.player}
            coreZones={heldCoreZones.player}
            hiddenCoreCells={hiddenCoreCells}
            activeBakuganId={localPlayerId?match?.selected[localPlayerId]:undefined}
            energy={energyState.player}
            damage={damage?.view.ownerId===localPlayerId?damage:null}
            damagePending={damagePending}
            onFlipDamage={presentationMode==="live"||enableSnapshotActions?onFlipDamage:undefined}
            onFlipTieBreak={presentationMode==="live"||enableSnapshotActions?onFlipTieBreak:undefined}
            tieBreakPending={(presentationMode==="live"||enableSnapshotActions)&&tieBreakPending}
            pendingEnergyCardId={pendingEnergyCardId}
            onTapEnergyCard={tapEnergy}
            canTapEnergyCard={(cardId) => !placementLocked&&Boolean(onTapEnergyCard)&&energyCardCanTap(match, playerId, cardId)}
            temporaryEnergyRevealCardIds={temporaryEnergyFaceCardIds}
            drawAvailable={drawAvailable}
            drawPending={drawPending}
            onDrawDeck={() => void drawFromDeck()}
            openDiscardOwner={openDiscardOwner}
            onOpenDiscard={openDiscard}
          />
        </div>
        {energyError && <div className={styles.energyError} role="alert">{energyError}</div>}
        {drawError && <div className={styles.energyError} role="alert">{drawError}</div>}
      </div>
      {!placementLocked&&!deckBrowserActive&&openDiscardOwner && openDiscardCards.length ? (
        <CardZoneBrowser zone="discard" owner={openDiscardOwner} cards={[...openDiscardCards].reverse()}
          onEdit={onEditTestZone&&!discardTargeting?()=>onEditTestZone(openDiscardOwner,"discard"):undefined} onClose={discardTargeting?undefined:closeDiscard} targeting={Boolean(discardTargeting)} hudControlled={Boolean(discardTargeting)} busy={Boolean(discardTargeting?.busy||discardPlayBusy)}
          playable={discardPlayable} onPlay={id=>void playDiscard(id)}
          owners={discardTargeting?.discardOwners} onSwitch={openDiscard}
          selection={discardTargeting?.field?{selected:discardTargeting.selectedIds??[],eligible:new Set(discardTargeting.field.options.filter(o=>!o.disabled).map(o=>o.id)),minimum:discardTargeting.field.minimum,maximum:discardTargeting.field.maximum,instruction:discardTargeting.field.label}:undefined}
          error={discardTargeting?undefined:discardPlayError}
        />
      ) : null}
    </>
  );
}
