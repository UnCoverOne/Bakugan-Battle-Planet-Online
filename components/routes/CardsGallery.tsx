"use client";
import { useContextMenu, type ContextAction } from "../application/useContextMenu";

import { OrderedList } from "../design-system/OrderedList";
import { ArtworkFrame } from "../design-system/Skeleton";

import type { GameCard } from "../../lib/game";
import type { ReactNode } from "react";
import type { CompendiumDensity } from "../../lib/compendium";
import { CARD_SET_INFO, cardSetCode } from "../../lib/content/catalogue";
import { ResponsiveCardImage } from "../cards/ResponsiveCardImage";
import { BakuganRollingStat } from "../cards/BakuganRollingStats";
import { bakuganRollingValues } from "../../lib/bakugan-rolling";
import { CARD_PUBLICATION_LABEL, type CardPublicationStatus } from "../../lib/content/card-import";
import { StatusChip } from "../design-system/primitives";
import { CardFactionTag } from "./CardFactionTag";
import styles from "./CardsGallery.module.css";

type CardsGalleryProps = {
  cards: readonly GameCard[];
  density: CompendiumDensity;
  selectedId?: string;
  selectedIds?: readonly string[];
  onSelect: (card: GameCard, trigger: HTMLButtonElement) => void;
  onInspect?: (card: GameCard, trigger: HTMLButtonElement) => void;
  /** Optional builder controls are outside the artwork/inspect button. */
  renderControls?: (card: GameCard) => ReactNode;
  contextActions?: (card: GameCard) => ContextAction[];
  collection?: boolean;
  publicationStatus?: (card: GameCard) => CardPublicationStatus;
  resolveCard?: (card: GameCard) => GameCard;
};

/** The Cards catalogue's two visual modes, independent of BakuCores and the inspector. */
export function CardsGallery({ cards, density, selectedId, selectedIds, onSelect, onInspect, renderControls, resolveCard, contextActions, publicationStatus, collection = false }: CardsGalleryProps) {
  const menu = useContextMenu();
  const compact = density === "compact";

  return <><OrderedList data-ui="card-grid" data-cards-gallery data-cards-view={compact ? "compact" : "detailed"}
    className={`${styles.gallery} ${compact ? styles.compact : ""}`}
    aria-label={compact ? "Compact card previews" : "Detailed card previews"}>
    {cards.map(card => {
      const displayed = resolveCard?.(card) ?? card;
      const factions = [...new Set(displayed.factions.length ? displayed.factions : [displayed.faction])];
      const set = cardSetCode(displayed);
      const setName = CARD_SET_INFO[set].name;
      const rolling = bakuganRollingValues(displayed);
      const status=publicationStatus?.(displayed);

      const tile = <button key={card.catalogId} type="button" className={styles.tile}
        aria-label={`Inspect ${displayed.displayName}, ${factions.join(" / ")}, ${displayed.type}, ${setName}${rolling ? `, Roll Accuracy ${rolling.rollAccuracy}%, Double Core Chance ${rolling.doubleCoreChance}%` : ""}`}
        aria-pressed={selectedId === displayed.catalogId || Boolean(selectedIds?.includes(displayed.catalogId))}
        {...menu.bind(displayed.displayName, [{label:"Inspect card",run:()=>(onInspect??onSelect)(displayed, document.activeElement as HTMLButtonElement)}, {label:"Copy card name",run:()=>{void navigator.clipboard.writeText(displayed.displayName).catch(()=>{});}}, ...(contextActions?.(displayed)??[])])}
        onClick={event => onSelect(displayed, event.currentTarget)}>
        <ArtworkFrame source={displayed.art} className={styles.artwork} data-card-preview>
          <ResponsiveCardImage card={displayed} presentation="tile" alt="" />
        </ArtworkFrame>
        {status&&<StatusChip tone={status==="live"?"success":status==="incomplete"?"danger":"warning"}>{CARD_PUBLICATION_LABEL[status]}</StatusChip>}
        {!compact && <span className={styles.details} data-card-details data-collection-details={collection || undefined}>
          <strong className={styles.name} data-card-name title={displayed.displayName}>{displayed.displayName}</strong>
          {!collection && <span className={`${styles.metadata} ${rolling ? styles.metadataWithRolling : ""}`} data-card-meta>
            <span className={styles.factions} aria-label={factions.join(" / ")}>
              {factions.map(faction => <CardFactionTag key={faction} faction={faction} />)}
            </span>
            <span className={`${styles.tag} ${styles.typeTag}`}
              title={displayed.type === "Character" ? "Character Card" : displayed.type}
              aria-label={displayed.type === "Character" ? "Character Card" : displayed.type}>
              {displayed.type === "Character" ? "CC" : displayed.type}
            </span>
            <span className={styles.tag} title={setName} aria-label={setName}>{set}</span>
            {rolling && <>
              <span className={`${styles.tag} ${styles.rollingTag}`}><BakuganRollingStat kind="rollAccuracy" value={rolling.rollAccuracy} plain /></span>
              <span className={`${styles.tag} ${styles.rollingTag}`}><BakuganRollingStat kind="doubleCoreChance" value={rolling.doubleCoreChance} plain /></span>
            </>}
          </span>}
        </span>}
      </button>;
      return renderControls ? <div key={card.catalogId} className={styles.entry} data-collection-entry={collection || undefined}>{tile}{renderControls(displayed)}</div> : tile;
    })}
  </OrderedList>{menu.popup}</>;
}
