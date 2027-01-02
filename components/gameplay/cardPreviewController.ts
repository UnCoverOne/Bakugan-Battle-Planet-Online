import {disclosedDeckPreviewOption} from "./deckInspectionPresentation";
import {combatants} from "../../lib/combatants";
import { resolveCharacterCardPreview } from "./gameScreenState";
import {publicBrawlCards} from "./brawlState";
import {batchEffectIsPublic} from "./batchPresentationState";
import {cardTimelineEntries} from "../../lib/chat";
import {effectInteraction,type InteractionTarget,type PreviewOutcome} from "../../lib/gameplay-interactions";
import type { CardType, Core, GameCard, MatchState } from "../../lib/game";
import {CARD_BY_ID} from "../../lib/data";
import {placementItems} from "./corePlacementState";
import { fingerprintedAsset } from "../../lib/assets";
import { canonicalAssetPath } from "../../lib/asset-paths";
import {
  cardPreviewOrientation,
  cardPreviewSideForZone,
  cardPreviewZoneAllowed,
  type CardPreviewOrientation,
  type CardPreviewSide,
  type CardPreviewZoneKind,
} from "./cardPreviewState";

export type CardPreviewDetails = {
  name: string;
  type: string;
  faction: string;
  cost: string;
  effect: string;
  mechanics: string;
  stats: string;
  cores: string;
};

export type PreviewArtworkDescriptor = {
  src:string;
  label:string;
  orientation:CardPreviewOrientation;
  previewKind:"card"|"core";
  cardType?:CardType;
  details:CardPreviewDetails;
  outcome?:PreviewOutcome;
  detail?:string;
  relation?:"target"|"affected";
  key?:string;
};

export type CardPreviewDescriptor = {
  targetId: string;
  src: string;
  label: string;
  side: CardPreviewSide;
  orientation: CardPreviewOrientation;
  previewKind: "card" | "core";
  cardType?: CardType;
  details: CardPreviewDetails;
  targets?:PreviewArtworkDescriptor[];
  outcome?:PreviewOutcome;
};

export type PreviewElement = HTMLElement | SVGElement;

type ZoneMetadata = {
  zone: PreviewElement;
  zoneKind: CardPreviewZoneKind;
  zoneOwner: string;
};

const MISSING_ART_PATTERN = /card-missing\.svg(?:$|[?#])/i;
const PREVIEW_ASSET_BASE = "https://bakugan-preview.invalid";
const IMAGE_PROXY_PATHS = new Set(["/_vinext/image", "/_next/image"]);

function isPreviewElement(element: Element): element is PreviewElement {
  return element instanceof HTMLElement || element instanceof SVGElement;
}

function elementData(element: Element, key: string) {
  return isPreviewElement(element) ? element.dataset[key] ?? "" : "";
}

function imageSource(image: HTMLImageElement | null): string {
  return image?.currentSrc || image?.getAttribute("src") || "";
}

/**
 * Responsive card images are delivered through the framework image proxy. The
 * Hero zone has one DOM image per card but no instance ID on that image, so its
 * fallback resolver must compare the canonical artwork URL hidden in the
 * proxy's `url` parameter rather than the proxy endpoint itself.
 */
export function canonicalPreviewPath(source: string): string {
  try {
    const url = new URL(source, PREVIEW_ASSET_BASE);
    if (IMAGE_PROXY_PATHS.has(url.pathname)) {
      const original = url.searchParams.get("url");
      if (original && original !== source) return canonicalPreviewPath(original);
    }
    return canonicalAssetPath(url.pathname).replace("/thumb/", "/full/");
  } catch {
    return source.split(/[?#]/, 1)[0] ?? "";
  }
}

/**
 * A BakuCore is previewable only when the playmat is actually rendering its
 * front artwork. Accessibility labels are mutable while a rules choice is
 * active and must never be treated as hidden-information state.
 */
export function corePreviewSourceIsRevealed(
  renderedSource: string,
  coreArt: string,
  attached = false,
) {
  if (attached) return true;
  const renderedPath = canonicalPreviewPath(renderedSource);
  return Boolean(renderedPath && renderedPath === canonicalPreviewPath(coreArt));
}

function coreImageSource(element: PreviewElement): string {
  const image = element.querySelector("image");
  return image?.getAttribute("href") ?? image?.getAttribute("xlink:href") ?? imageSource(element.querySelector<HTMLImageElement>("img"));
}

function cardsInMatch(match: MatchState | null): GameCard[] {
  if (!match) return [];
  const cards = match.players.flatMap((player) => [
    ...player.hand,
    ...player.deckCards,
    ...player.discard,
    ...player.energyZone,
    ...player.heroes,
    ...combatants(player).flatMap((bakugan) => [
      bakugan.character,
      ...bakugan.evoStack,
      ...(bakugan.bakuGear ?? []),
    ]),
  ]);
  cards.push(...match.batch.map((pending) => pending.card));
  if (match.revealedFlip) cards.push(match.revealedFlip);
  return cards;
}

function detailsForCard(card: GameCard): CardPreviewDetails {
  const stats = [
    card.bPower != null ? `${card.bPower} B-Power` : "",
    card.damage != null ? `${card.damage} Damage` : "",
  ].filter(Boolean).join(" • ");
  return {
    name: card.displayName || card.name || "Unknown Card",
    type: card.type || "Card",
    faction: card.factions?.length ? card.factions.join(" / ") : card.faction,
    cost: card.type === "Character" ? "" : `Cost ${card.cost}`,
    effect: card.effect?.trim() || "No effect text is available for this card.",
    mechanics: card.mechanics?.filter(Boolean).join(" • ") ?? "",
    stats,
    cores: card.coreTypes?.length ? card.coreTypes.join(" • ") : "",
  };
}

function signed(value: number, suffix: string) {
  if (!value) return "";
  return `${value > 0 ? "+" : ""}${value} ${suffix}`;
}

function detailsForCore(core: Core): CardPreviewDetails {
  const baseStats = [
    signed(core.bonus, "B-Power"),
    signed(core.damageBonus, "Damage"),
    core.frostStrike ? `+${core.frostStrike} FrostStrike` : "",
    core.shadowStrike ? "ShadowStrike" : "",
    core.bakuGearCostReduction ? `Baku-Gear costs ${core.bakuGearCostReduction} less Energy` : "",
  ].filter(Boolean);
  const fusionStats = [
    signed(core.fusionBonus ?? 0, "B-Power"),
    signed(core.fusionDamageBonus ?? 0, "Damage"),
    core.fusionFrostStrike ? `+${core.fusionFrostStrike} FrostStrike` : "",
  ].filter(Boolean);
  const conditionalStats = [
    signed(core.conditionalBonus ?? 0, "B-Power"),
    signed(core.conditionalDamage ?? 0, "Damage"),
  ].filter(Boolean);
  const condition = core.conditionalFactions?.length
    ? `When attached to ${core.conditionalFactions.join(" or ")}: ${conditionalStats.join(" • ") || "conditional bonus"}.`
    : "";
  const fusion = fusionStats.length ? `While fused: ${fusionStats.join(" • ")}.` : "";
  return {
    name: core.name,
    type: `${core.type} BakuCore`,
    faction: core.conditionalFactions?.join(" / ") ?? "",
    cost: "",
    effect: [condition, fusion, baseStats.join(" • ")].filter(Boolean).join(" ") || "This BakuCore has a conditional printed modifier.",
    mechanics: [core.shadowStrike ? "ShadowStrike" : "", core.frostStrike || core.fusionFrostStrike ? "FrostStrike" : "", core.fusionBonus || core.fusionDamageBonus ? "Fusion" : ""].filter(Boolean).join(" • "),
    stats: baseStats.join(" • "),
    cores: core.type,
  };
}

function zoneMetadata(element: Element): ZoneMetadata | null {
  if(element.closest('[data-batch-pass-through="true"],[data-batch-terminal="true"]'))return null;
  const zone = element.closest("[data-zone-kind]");
  const zoneKind = zone ? elementData(zone, "zoneKind") : "";
  if (!zone || !isPreviewElement(zone) || !cardPreviewZoneAllowed(zoneKind)) return null;
  if (zoneKind === "hand" && elementData(zone, "zoneOwner") === "opponent" && elementData(zone, "hidden") === "true") {
    return null;
  }
  return { zone, zoneKind, zoneOwner: elementData(zone, "zoneOwner") };
}

export function previewElementFromTarget(target: EventTarget | null): PreviewElement | null {
  if (!(target instanceof Element)) return null;
  const inventory = target.closest("[data-placement-core-id]");
  if(inventory&&isPreviewElement(inventory)&&elementData(inventory,"placementDragging")!=="true")return inventory;
  const core = target.closest("[data-core-cell]");
  if (core && isPreviewElement(core)) return core;

  const metadata = zoneMetadata(target);
  if (!metadata) return null;
  switch (metadata.zoneKind) {
    case "target-source":
    case "brawl-source":
      return elementData(metadata.zone,"cardId")?metadata.zone:null;
    case "event-log":
      return elementData(metadata.zone,"logId")?metadata.zone:null;
    case "character-card":
    case "discard-pile":
      return elementData(metadata.zone, "cardId") || elementData(metadata.zone, "topCardId")
        ? metadata.zone
        : null;
    case "baku-gear": {
      const card = target.closest("[data-card-id]");
      return card && isPreviewElement(card) ? card : null;
    }
    case "hand": {
      const card = target.closest("li[data-card-id]");
      return card && isPreviewElement(card) ? card : null;
    }
    case "deck-browser":
    case "discard-browser":
    case "batch": {
      const card = target.closest("figure[data-card-id]");
      return card && isPreviewElement(card) ? card : null;
    }
    case "hero": {
      const slot = target.closest("[data-card-id]");
      return slot && isPreviewElement(slot) && metadata.zone.contains(slot) ? slot : null;
    }
    default:
      return null;
  }
}

function resolveCard(match: MatchState | null, element: PreviewElement, metadata: ZoneMetadata, playerId?:string) {
  if (metadata.zoneKind === "character-card") {
    return resolveCharacterCardPreview(match, playerId, metadata.zoneOwner,
      elementData(metadata.zone, "bakuganId"), elementData(metadata.zone, "cardId"));
  }
  if(metadata.zoneKind==="brawl-source")return publicBrawlCards(match).find(c=>c.id===elementData(metadata.zone,"cardId"))??null;
  if(metadata.zoneKind==="target-source"){
    const id=elementData(metadata.zone,"cardId");
    if(!match?.pendingChoice||match.pendingChoice.cardId!==id&&match.pendingChoice.schema.sourceId!==id)return null;
    return cardsInMatch(match).find(c=>c.id===id&&c.catalogId!=="hidden"&&!c.art.includes("/card-back.png"))??null;
  }
  if(metadata.zoneKind==="deck-browser"){
    const id=elementData(element,"cardId");
    const option=disclosedDeckPreviewOption(match?.pendingChoice?.schema.fields,playerId??match?.players[0]?.id,id);
    if(!option?.card||option.card.catalogId==="hidden")return null;
    const canonical=cardsInMatch(match).find(c=>c.id===id&&c.catalogId===option.card!.catalogId);
    const definition=CARD_BY_ID.get(option.card.catalogId);
    return canonical??(definition?{...definition,...option.card}:null);
  }
  const cards = cardsInMatch(match);
  const cardId = metadata.zoneKind === "discard-pile"
    ? elementData(metadata.zone, "topCardId") || elementData(metadata.zone, "cardId")
    : elementData(element, "cardId") || elementData(metadata.zone, "cardId");
  if (cardId) {
    const byId = cards.find((card) => card.id === cardId);
    if (byId) return byId;
  }

  const catalogId = elementData(element, "cardCatalogId") || elementData(metadata.zone, "cardCatalogId");
  if (catalogId) {
    const byCatalog = cards.find((card) => card.catalogId === catalogId);
    if (byCatalog) return byCatalog;
  }

  if (metadata.zoneKind !== "hero") return null;
  const image = element.querySelector<HTMLImageElement>("img");
  const sourcePath = canonicalPreviewPath(imageSource(image));
  const label = image?.alt.trim().toLowerCase() ?? "";
  return cards.find((card) => (
    sourcePath
    && canonicalPreviewPath(card.art) === sourcePath
    && (!label || card.displayName.toLowerCase() === label || card.name.toLowerCase() === label)
  )) ?? null;
}

function describeInteractionTarget(t:InteractionTarget):PreviewArtworkDescriptor{
  const item=t.kind==="card"?{src:t.card.art,label:t.card.displayName||t.card.name,orientation:cardPreviewOrientation(t.card.type),previewKind:"card" as const,cardType:t.card.type,details:detailsForCard(t.card)}:{src:t.core.art,label:t.core.name,orientation:"core" as const,previewKind:"core" as const,details:detailsForCore(t.core)};
  return {...item,key:t.key,outcome:t.outcome,detail:t.detail,relation:t.relation};
}

function describeCorePreview(
  match: MatchState | null,
  element: PreviewElement,
  elementToken: string,
): CardPreviewDescriptor | null {
  const cell = elementData(element, "coreCell");
  const placement = match?.placements.find((candidate) => candidate.cell === cell);
  if (!placement) return null;
  const revealed = corePreviewSourceIsRevealed(
    coreImageSource(element),
    placement.core.art,
    Boolean(placement.attachedTo),
  );
  const brawlCore=elementData(element,"brawlCore")==="true"&&Boolean(placement.revealed||placement.attachedTo||match?.players.some(p=>p.bakugan.some(b=>b.heldCoreCells.includes(cell))));
  if ((!revealed&&!brawlCore) || placement.core.catalogId==="hidden" || /(?:\/core-backs\/|\/bakucores\/backs\/)/.test(placement.core.art)) return null;
  const core = placement.core;
  const identity = [cell, core.id, core.art, core.name, "left", "core"].join("\u0000");
  return {
    targetId: `${elementToken}:${identity}`,
    src: core.art,
    label: core.name,
    side: "left",
    orientation: "core",
    previewKind: "core",
    details: detailsForCore(core),
  };
}

export function describePreviewElement(
  match: MatchState | null,
  element: PreviewElement,
  elementToken: string,
  playerId?:string,
): CardPreviewDescriptor | null {
  if (!element.isConnected) return null;
  const inventoryKey=elementData(element,"placementCoreId");
  if(inventoryKey){
    const viewer=playerId??match?.players[0]?.id;
    const rail=element.closest("[data-core-placement-rail]");
    if(!match||!viewer||rail?.getAttribute("data-placement-viewer")!==viewer||elementData(element,"placementDragging")==="true")return null;
    const core=placementItems(match,viewer).find(item=>item.key===inventoryKey)?.core;
    if(!core||core.catalogId==="hidden"||/(?:\/core-backs\/|\/bakucores\/backs\/)/.test(core.art)||!corePreviewSourceIsRevealed(coreImageSource(element),core.art))return null;
    return {targetId:elementToken+":placement:"+inventoryKey,src:core.art,label:core.name,side:"left",orientation:"core",previewKind:"core",details:detailsForCore(core)};
  }
  if (elementData(element, "coreCell")) {
    return describeCorePreview(match, element, elementToken);
  }

  const metadata = zoneMetadata(element);
  if (!metadata || metadata.zoneKind === "bakucore") return null;
  const timeline=metadata.zoneKind==="event-log"?cardTimelineEntries(match).find(e=>e.id===elementData(element,"logId")):undefined;
  const batchEffect=metadata.zoneKind==="batch"?match?.batch.find(e=>e.id===elementData(element,"ruleObjectId")):undefined;
  if(metadata.zoneKind==="batch"&&(!batchEffect||!batchEffectIsPublic(batchEffect)))return null;
  const interaction=timeline?.interaction??(match&&batchEffect?effectInteraction(match,batchEffect,"pending"):undefined);
  const card=timeline?.card??batchEffect?.card??resolveCard(match,element,metadata,playerId);
  if (!card || card.catalogId==="hidden") return null;
  const side = cardPreviewSideForZone(metadata.zoneKind, metadata.zoneOwner);
  const orientation = cardPreviewOrientation(card.type);
  const targets=interaction?.targets.map(describeInteractionTarget)??[];
  const scopedText=batchEffect?.effect?.trim()||card.effect;
  const identity = [card.id,card.art,card.type,scopedText,side,orientation,batchEffect?.id??interaction?.effectId,interaction?.status,JSON.stringify(targets)].join("\u0000");
  return {
    targetId: `${elementToken}:${identity}`,
    src: card.art,
    label: card.displayName || card.name || "Card",
    side,
    orientation,
    previewKind: "card",
    cardType: card.type,
    details: {...detailsForCard(card),effect:scopedText||detailsForCard(card).effect},
    targets,
    outcome:interaction?.status==="negated"?"negated":undefined,
  };
}

/**
 * Discard presentation is based on card data, while the existing discard DOM is
 * intentionally generic. Keep its type metadata synchronized without making
 * card-preview ownership depend on image load events or pointer geometry.
 */
export function synchronizeDiscardCardTypes(
  match: MatchState | null,
  root: ParentNode,
) {
  const cards = cardsInMatch(match);
  const byId = new Map(cards.map((card) => [card.id, card]));
  const elements = root.querySelectorAll<HTMLElement>(
    '[data-zone-kind="discard-pile"], [data-zone-kind="discard-browser"] figure[data-card-id]',
  );
  for (const element of elements) {
    const cardId = element.dataset.topCardId || element.dataset.cardId || "";
    const card = byId.get(cardId);
    if (!card) {
      delete element.dataset.cardType;
      delete element.dataset.cardCatalogId;
      continue;
    }
    element.dataset.cardType = card.type;
    element.dataset.cardCatalogId = card.catalogId;
  }
}

export function decodePreviewArtwork(source: string): Promise<boolean> {
  if (!source || MISSING_ART_PATTERN.test(source)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      resolve(loaded);
    };
    image.decoding = "async";
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = () => finish(false);
    image.src = fingerprintedAsset(source);
    if (image.complete) queueMicrotask(() => finish(image.naturalWidth > 0));
  });
}
