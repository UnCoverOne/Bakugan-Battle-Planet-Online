import compactCatalogue from "../catalog.compact.generated.json";
import { CARD_SET_CODES, CARD_SET_INFO, CARD_SET_POLICY, EXPECTED_TYPE_COUNTS, CATALOGUE_SET_ORDER, type CardSetCode } from "./card-sets.generated";
export { CARD_SET_CODES, CARD_SET_INFO, type CardSetCode } from "./card-sets.generated";
import type { GameCard } from "../game";
import { constructionIdentityForCard } from "./construction-identity";
import {
  CARD_CATALOGUE_VERSION,
  CONTENT_SCHEMA_VERSION,
} from "./versions";

export type ControlledCardRecord = Omit<GameCard, "id" | "catalogId" | "testingDraft" | "publication"> & {
  id: string;
  constructionIdentity: string;
  source?: string;
  hasProvidedScan?: boolean;
  slug?: string;
};

export function cardSetCode(card: Pick<GameCard, "catalogId"> | Pick<ControlledCardRecord, "id">): CardSetCode {
  const id = "catalogId" in card ? card.catalogId : card.id;
  const prefix = id.split("-", 1)[0].toUpperCase();
  return CARD_SET_CODES.find(code => code === prefix) ?? "BB";
}

/** Physical printing designations are suffixes of the collector number, not rarities. */
export function cardPrintingDesignation(card: Pick<GameCard, "collectorNumber">): "Elemental" | "Promo" | undefined {
  const suffix = card.collectorNumber?.match(/\s+(EL|PROMO)$/i)?.[1].toUpperCase();
  return suffix === "EL" ? "Elemental" : suffix === "PROMO" ? "Promo" : undefined;
}

export function cardCollectorLabel(card: Pick<GameCard, "catalogId" | "number" | "collectorNumber">) {
  const info = CARD_SET_INFO[cardSetCode(card)];
  const number = card.collectorNumber ?? String(card.number);
  const variant = number.match(/^(\d+)\s+(EL|PROMO)$/i);
  return variant ? `${variant[1]}/${info.collectorTotal} ${info.code} ${variant[2].toUpperCase()}` : `${number}/${info.collectorTotal} ${info.code}`;
}

const CARD_SET_ORDER = new Map(CARD_SET_CODES.map((code, index) => [code, index]));

export function compareCardCollectorOrder(
  left: Pick<GameCard, "catalogId" | "number">,
  right: Pick<GameCard, "catalogId" | "number">,
) {
  return (CARD_SET_ORDER.get(cardSetCode(left)) ?? Number.MAX_SAFE_INTEGER)
    - (CARD_SET_ORDER.get(cardSetCode(right)) ?? Number.MAX_SAFE_INTEGER)
    || left.number - right.number
    || left.catalogId.localeCompare(right.catalogId);
}

const compact = compactCatalogue as unknown as { strings: string[]; layouts: string[][]; rows: [number, ...unknown[]][] };
function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (typeof value !== "string" || !value.startsWith("~")) return value;
  return value.startsWith("~~") ? value.slice(1) : compact.strings[Number(value.slice(1))];
}

export const CONTROLLED_CATALOGUE = Object.freeze(compact.rows.map(([layout, ...values]) => {
  const keys = compact.layouts[layout];
  const id = decode(values[keys.indexOf("id")]) as string;
  const record = Object.fromEntries(keys.map((key, index) => {
    const value = values[index];
    if (key === "art" && (value === "~aw" || value === "~as")) return [key, "/assets/cards/sets/" + id.split("-")[0] + "/full/" + id + (value === "~aw" ? ".webp" : ".svg")];
    return [key, decode(value)];
  })) as Omit<ControlledCardRecord, "constructionIdentity">;
  return Object.freeze({ ...record, constructionIdentity: constructionIdentityForCard(record) });
}));

export function textFingerprint(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export const CONTENT_MANIFEST = Object.freeze({
  schemaVersion: CONTENT_SCHEMA_VERSION,
  catalogueVersion: CARD_CATALOGUE_VERSION,
  cardCount: CONTROLLED_CATALOGUE.length,
  sets: Object.freeze(Object.fromEntries(CATALOGUE_SET_ORDER.map(set => [set, CONTROLLED_CATALOGUE.filter(card => cardSetCode(card) === set).length])) as Record<CardSetCode, number>),
  textFingerprint: textFingerprint(
    CONTROLLED_CATALOGUE.map((card) => `${card.id}\u001f${card.effect}`).join("\u001e"),
  ),
});

export function validateControlledCatalogue(
  records: readonly ControlledCardRecord[] = CONTROLLED_CATALOGUE,
) {
  const errors: string[] = [];
  const expectedTotal = Object.values(CARD_SET_POLICY).reduce((total, policy) => total + policy.recordCount, 0);
  if (records.length !== expectedTotal) errors.push(`Expected ${expectedTotal} cards, found ${records.length}.`);
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const typeCounts = new Map<string, number>();
  const setCounts = new Map<CardSetCode, number>();
  const setNumbers = new Map<CardSetCode, Map<number, number>>();
  for (const card of records) {
    const set = cardSetCode(card);
    if (!/^[a-z0-9]+-\d+[ab]?(?:-[a-z0-9-]+)?$/.test(card.id) || !card.id.startsWith(set.toLowerCase() + "-")) errors.push(`${card.id || "<missing>"}: invalid canonical ID.`);
    if (ids.has(card.id)) errors.push(`${card.id}: duplicate canonical ID.`);
    ids.add(card.id);
    if (!Number.isInteger(card.number) || card.number < 1 || card.number > CARD_SET_INFO[set].collectorTotal) errors.push(`${card.id}: invalid collector number.`);
    const numbers = setNumbers.get(set) ?? new Map<number, number>();
    numbers.set(card.number, (numbers.get(card.number) ?? 0) + 1);
    setNumbers.set(set, numbers);
    if (set === "BB" && card.id !== `bb-${card.number}`) errors.push(`${card.id}: Battle Brawlers ID does not match card number ${card.number}.`);
    const duplicatePolicy: readonly number[] | "any" = CARD_SET_POLICY[set].duplicateCollectorNumbers;
    if (duplicatePolicy !== "any" && !duplicatePolicy.includes(card.number)) {
      if ((numbers.get(card.number) ?? 0) > 1) errors.push(`${card.id}: duplicate ${set} collector number ${card.number}.`);
    }
    if (!card.name?.trim() || !card.displayName?.trim()) errors.push(`${card.id}: missing display name.`);
    if (!card.constructionIdentity?.trim()) errors.push(`${card.id}: missing construction identity.`);
    if (!Array.isArray(card.factions) || !card.factions.includes(card.faction)) errors.push(`${card.id}: primary faction is not represented in factions.`);
    if (typeof card.effect !== "string") errors.push(`${card.id}: effect text must be a string.`);
    if (!Array.isArray(card.mechanics)) errors.push(`${card.id}: mechanics must be an array.`);
    if (!Array.isArray(card.coreTypes)) errors.push(`${card.id}: coreTypes must be an array.`);
    if (!card.art?.startsWith("/assets/")) errors.push(`${card.id}: art must be a self-hosted repository asset.`);
    if (!card.slug?.trim()) errors.push(`${card.id}: missing stable slug.`);
    else if (slugs.has(card.slug)) errors.push(`${card.id}: duplicate slug ${card.slug}.`);
    else slugs.add(card.slug);
    typeCounts.set(card.type, (typeCounts.get(card.type) ?? 0) + 1);
    setCounts.set(set, (setCounts.get(set) ?? 0) + 1);
  }
  for (const set of CARD_SET_CODES) {
    const policy = CARD_SET_POLICY[set];
    if ((setCounts.get(set) ?? 0) !== policy.recordCount) errors.push(`${set}: expected ${policy.recordCount}, found ${setCounts.get(set) ?? 0}.`);
    if (policy.completeCollectorRange) for (let number = 1; number <= policy.collectorTotal; number++) {
      if (!setNumbers.get(set)?.has(number)) errors.push(`Missing ${set} card number ${number}.`);
    }
  }
  if ((setNumbers.get("BR")?.get(221) ?? 0) !== 2) errors.push("BR collector number 221 must contain both known printings.");
  if (records.find((card) => card.id === "bb-330")?.damage !== 2) errors.push("bb-330: Haos Gorthion Ultra must have 2 base Damage.");
  const ventusTroxUltra = records.find((card) => card.id === "bb-373");
  if (
    ventusTroxUltra?.coreTypes.length !== 2
    || ventusTroxUltra.coreTypes[0] !== "Shield"
    || ventusTroxUltra.coreTypes[1] !== "Helix"
  ) errors.push("bb-373: Ventus Trox Ultra must require Shield and Helix BakuCores.");
  for (const [type, expected] of Object.entries(EXPECTED_TYPE_COUNTS)) {
    if ((typeCounts.get(type) ?? 0) !== expected) errors.push(`${type}: expected ${expected}, found ${typeCounts.get(type) ?? 0}.`);
  }
  return errors;
}
