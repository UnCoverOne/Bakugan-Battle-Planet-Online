import compactBattleBrawlersJson from "../catalog.compact.generated.json";

// Decode the generated, lossless positional BB catalogue. The full source JSON
// remains the canonical input for edits, content locks and parity tests.
const battleBrawlersJson = compactBattleBrawlersJson.rows.map((row) =>
  Object.fromEntries(compactBattleBrawlersJson.keys.map((key, index) => [key, row[index]]))
);
import type { GameCard } from "../game";
import { recordsFromRows } from "./card-set-extensions";
import { AA_CARD_ROWS, AV_CARD_ROWS, BR_CARD_ROWS, CP_CARD_ROWS, DI_CARD_ROWS, EX_CARD_ROWS, FF_CARD_ROWS, PS1_CARD_ROWS, SV_CARD_ROWS } from "./card-set-rows";
import { constructionIdentityForCard } from "./construction-identity";
import {
  CARD_CATALOGUE_VERSION,
  CONTENT_SCHEMA_VERSION,
} from "./versions";

export const CARD_SET_CODES = Object.freeze(["BB", "BR", "AA", "AV", "FF", "DI", "PS1", "SV", "CP", "EX"] as const);
export type CardSetCode = (typeof CARD_SET_CODES)[number];

export type ControlledCardRecord = Omit<GameCard, "id" | "catalogId" | "testingDraft" | "publication"> & {
  id: string;
  constructionIdentity: string;
  source?: string;
  hasProvidedScan?: boolean;
  slug?: string;
};

export const CARD_SET_INFO = Object.freeze({
  BB: Object.freeze({ code: "BB" as const, name: "Battle Brawlers", collectorTotal: 374 }),
  BR: Object.freeze({ code: "BR" as const, name: "Bakugan Resurgence", collectorTotal: 248 }),
  AA: Object.freeze({ code: "AA" as const, name: "Age of Aurelus", collectorTotal: 220 }),
  AV: Object.freeze({ code: "AV" as const, name: "Armored Elite", collectorTotal: 271 }),
  FF: Object.freeze({ code: "FF" as const, name: "Fusion Force", collectorTotal: 241 }),
  DI: Object.freeze({ code: "DI" as const, name: "Dragonoid Infinity", collectorTotal: 5 }),
  PS1: Object.freeze({ code: "PS1" as const, name: "Blind Box 1 Exclusives", collectorTotal: 21 }),
  SV: Object.freeze({ code: "SV" as const, name: "Shields of Vestroia", collectorTotal: 261 }),
  CP: Object.freeze({ code: "CP" as const, name: "Cubbo Promo", collectorTotal: 6 }),
  EX: Object.freeze({ code: "EX" as const, name: "EX", collectorTotal: 2 }),
});

export function cardSetCode(card: Pick<GameCard, "catalogId"> | Pick<ControlledCardRecord, "id">): CardSetCode {
  const id = "catalogId" in card ? card.catalogId : card.id;
  if (id.startsWith("br-")) return "BR";
  if (id.startsWith("aa-")) return "AA";
  if (id.startsWith("av-")) return "AV";
  if (id.startsWith("ff-")) return "FF";
  if (id.startsWith("di-")) return "DI";
  if (id.startsWith("ps1-")) return "PS1";
  if (id.startsWith("sv-")) return "SV";
  if (id.startsWith("cp-")) return "CP";
  if (id.startsWith("ex-")) return "EX";
  return "BB";
}

export function cardCollectorLabel(card: Pick<GameCard, "catalogId" | "number" | "collectorNumber">) {
  const info = CARD_SET_INFO[cardSetCode(card)];
  return `${card.collectorNumber ?? card.number}/${info.collectorTotal} ${info.code}`;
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

const VERIFIED_CARD_CORRECTIONS: Partial<Record<string, Partial<ControlledCardRecord>>> = {
  "bb-330": { damage: 2 },
  "bb-373": { coreTypes: ["Shield", "Helix"] },
};

const battleBrawlers = (battleBrawlersJson as unknown as Array<
  Omit<ControlledCardRecord, "constructionIdentity"> & { constructionIdentity?: string }
>).map((record) => ({
  ...record,
  ...VERIFIED_CARD_CORRECTIONS[record.id],
  id: record.id,
  constructionIdentity: VERIFIED_CARD_CORRECTIONS[record.id]?.constructionIdentity
    ?? record.constructionIdentity
    ?? constructionIdentityForCard(record),
}));

// The printed Energize keyword is not interchangeable with Energy cards,
// Energy costs, or the [Energy] icon. The original BB import conflates them,
// while later set imports can omit Energize from their inferred mechanics.
const ENERGIZE_WORD = /\benergiz(?:e|es|ed|ing)\b/i;

function accurateEnergizeMechanics(effect: string, mechanics: readonly string[]) {
  return [
    ...mechanics.filter((mechanic) => mechanic !== "Energize"),
    ...(ENERGIZE_WORD.test(effect) ? ["Energize"] : []),
  ];
}

export const CONTROLLED_CATALOGUE = Object.freeze(
  [
    ...battleBrawlers,
    ...recordsFromRows("BR", BR_CARD_ROWS),
    ...recordsFromRows("AA", AA_CARD_ROWS),
    ...recordsFromRows("EX", EX_CARD_ROWS),
    ...recordsFromRows("AV", AV_CARD_ROWS),
    ...recordsFromRows("FF", FF_CARD_ROWS),
    ...recordsFromRows("DI", DI_CARD_ROWS),
    ...recordsFromRows("PS1", PS1_CARD_ROWS),
    ...recordsFromRows("SV", SV_CARD_ROWS),
    ...recordsFromRows("CP", CP_CARD_ROWS),
  ].map((record) => Object.freeze({
    ...record,
    mechanics: accurateEnergizeMechanics(record.effect, record.mechanics),
  })),
);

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
  sets: Object.freeze({
    BB: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "BB").length,
    BR: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "BR").length,
    AA: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "AA").length,
    EX: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "EX").length,
    AV: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "AV").length,
    FF: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "FF").length,
    DI: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "DI").length,
    PS1: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "PS1").length,
    SV: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "SV").length,
    CP: CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === "CP").length,
  }),
  textFingerprint: textFingerprint(
    CONTROLLED_CATALOGUE.map((card) => `${card.id}\u001f${card.effect}`).join("\u001e"),
  ),
});

const EXPECTED_TYPE_COUNTS = Object.freeze({
  Action: 448,
  Character: 644,
  Evo: 336,
  Flip: 128,
  Hero: 83,
  "Flip Hero": 5,
  "Baku-Gear": 90,
});

const EXPECTED_SET_COUNTS = Object.freeze({ BB: 374, BR: 249, AA: 220, EX: 2, AV: 272, FF: 276, DI: 4, PS1: 21, SV: 310, CP: 6 });

export function validateControlledCatalogue(
  records: readonly ControlledCardRecord[] = CONTROLLED_CATALOGUE,
) {
  const errors: string[] = [];
  if (records.length !== 1734) errors.push(`Expected 1734 cards, found ${records.length}.`);
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const typeCounts = new Map<string, number>();
  const setCounts = new Map<CardSetCode, number>();
  const setNumbers = new Map<CardSetCode, Map<number, number>>();
  for (const card of records) {
    const set = cardSetCode(card);
    if (!/^(?:bb|br|aa|ex|av|ff|di|ps1|sv|cp)-\d+[ab]?(?:-[a-z0-9-]+)?$/.test(card.id)) errors.push(`${card.id || "<missing>"}: invalid canonical ID.`);
    if (ids.has(card.id)) errors.push(`${card.id}: duplicate canonical ID.`);
    ids.add(card.id);
    if (!Number.isInteger(card.number) || card.number < 1 || card.number > CARD_SET_INFO[set].collectorTotal) errors.push(`${card.id}: invalid collector number.`);
    const numbers = setNumbers.get(set) ?? new Map<number, number>();
    numbers.set(card.number, (numbers.get(card.number) ?? 0) + 1);
    setNumbers.set(set, numbers);
    if (set === "BB" && card.id !== `bb-${card.number}`) errors.push(`${card.id}: Battle Brawlers ID does not match card number ${card.number}.`);
    if (!["AV", "FF", "SV"].includes(set) && (set !== "BR" || card.number !== 221)) {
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
  for (const [set, expected] of Object.entries(EXPECTED_SET_COUNTS) as Array<[CardSetCode, number]>) {
    if ((setCounts.get(set) ?? 0) !== expected) errors.push(`${set}: expected ${expected}, found ${setCounts.get(set) ?? 0}.`);
  }
  for (let number = 1; number <= 374; number += 1) if (!(setNumbers.get("BB")?.has(number))) errors.push(`Missing BB card number ${number}.`);
  for (let number = 1; number <= 248; number += 1) if (!(setNumbers.get("BR")?.has(number))) errors.push(`Missing BR card number ${number}.`);
  for (let number = 1; number <= 220; number += 1) if (!(setNumbers.get("AA")?.has(number))) errors.push(`Missing AA card number ${number}.`);
  for (let number = 1; number <= 2; number += 1) if (!(setNumbers.get("EX")?.has(number))) errors.push(`Missing EX card number ${number}.`);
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
