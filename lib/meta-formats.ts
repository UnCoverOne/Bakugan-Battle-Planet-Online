import {livePrintingSets} from "./content/construction-identity";
export type LobbyMeta = "battle-planet" | "battle-brawlers" | "armored-alliance" | "geogan-rising" | "unlimited" | "competitive" | "custom";

/**
 * Expansion codes used by constructed-play metas. GR/GG are intentionally
 * reserved here before their catalogue rows exist so adding those sets later
 * does not require another lobby/meta migration.
 */
export type MetaSetCode = typeof META_SET_CODES[number];

export type MetaDefinition = {
  id: LobbyMeta;
  name: string;
  allowedSets: readonly MetaSetCode[] | "all";
};

export const DEFAULT_META: LobbyMeta = "unlimited";
export const RANKED_META: LobbyMeta = "competitive";
export const META_SET_CODES = ["BB","BR","AA","EX","AV","FF","SV","DI","PS1","SG","GR","GG","CP"] as const;
export const META_SEASONS = [{name:"Battle Planet",sets:["BB","BR","AA","EX"]},{name:"Armored Alliance",sets:["AV","FF","SV","DI","PS1"]},{name:"Geogan Rising",sets:["SG","GR","GG","CP"]}] as const;
export function normalizeMeta(meta: LobbyMeta): LobbyMeta { return meta === "battle-brawlers" ? "battle-planet" : meta; }
export function validMetaSets(value: unknown): value is MetaSetCode[] { return Array.isArray(value) && value.length > 0 && value.every(code => META_SET_CODES.includes(code)) && new Set(value).size === value.length; }
export function orderedMetaSets(value: readonly MetaSetCode[]): MetaSetCode[] { return META_SET_CODES.filter(code => value.includes(code)); }

export const META_DEFINITIONS: Readonly<Record<LobbyMeta, MetaDefinition>> = Object.freeze({
  "battle-planet": Object.freeze({
    id: "battle-planet",
    name: "Battle Planet",
    allowedSets: Object.freeze(["BB", "BR", "AA", "EX"] as const),
  }),
  "armored-alliance": Object.freeze({
    id: "armored-alliance",
    name: "Armored Alliance",
    allowedSets: Object.freeze(["BB", "BR", "AA", "EX", "AV", "FF", "SV", "DI"] as const),
  }),
  "geogan-rising": Object.freeze({
    id: "geogan-rising",
    name: "Geogan Rising",
    allowedSets: Object.freeze(["BB", "BR", "AA", "EX", "AV", "FF", "SV", "DI", "SG", "GR", "GG", "CP"] as const),
  }),
  "battle-brawlers": Object.freeze({id:"battle-planet",name:"Battle Planet",allowedSets:Object.freeze(["BB","BR","AA","EX"] as const)}),
  competitive: Object.freeze({id:"competitive",name:"Competitive",allowedSets:Object.freeze([] as MetaSetCode[])}),
  custom: Object.freeze({id:"custom",name:"Custom",allowedSets:Object.freeze([] as MetaSetCode[])}),
  unlimited: Object.freeze({
    id: "unlimited",
    name: "Unlimited",
    allowedSets: "all" as const,
  }),
});

export const LOBBY_METAS = Object.freeze((["unlimited","geogan-rising","armored-alliance","battle-planet","competitive","custom"] as const).map(meta => META_DEFINITIONS[meta]));

export function isLobbyMeta(value: unknown): value is LobbyMeta {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(META_DEFINITIONS, value);
}

export function metaName(meta: LobbyMeta) {
  return META_DEFINITIONS[meta].name;
}

export function metaSetCodeFromCatalogId(catalogId: string): MetaSetCode | null {
  const match = /^([a-z0-9]+)-/i.exec(catalogId.trim());
  if (!match) return null;
  const code = match[1].toUpperCase();
  return META_SET_CODES
    .find((candidate) => candidate === code) ?? null;
}

/** Only sets represented by the public catalogue are configurable in player
 * lobbies. Preserve the full registry for administrator configuration. */
export function availableMetaSets(catalogIds: Iterable<string>): MetaSetCode[] {
  const available = new Set<MetaSetCode>();
  for (const id of catalogIds) {
    const code = metaSetCodeFromCatalogId(id);
    if (code) available.add(code);
  }
  return orderedMetaSets([...available]);
}

export function metaAllowsSet(meta: LobbyMeta, setCode: MetaSetCode, enabledSets?: readonly MetaSetCode[]) {
  const allowed = meta === "competitive" || meta === "custom" ? enabledSets ?? [] : META_DEFINITIONS[meta].allowedSets;
  return allowed === "all" || allowed.includes(setCode);
}

/** Unknown future catalogue prefixes are accepted only by Unlimited. */
export function metaAllowsCatalogId(meta: LobbyMeta, catalogId: string, enabledSets?: readonly MetaSetCode[]) {
  if (meta === "unlimited") return true;
  const printings=livePrintingSets(catalogId);
  if(printings)return META_SET_CODES.some(code=>printings.has(code)&&metaAllowsSet(meta,code,enabledSets));
  const setCode = metaSetCodeFromCatalogId(catalogId);
  return Boolean(setCode && metaAllowsSet(meta, setCode, enabledSets));
}

export function deckAllowedInMeta(
  meta: LobbyMeta,
  deck: { bakuganIds: readonly string[]; cardIds: readonly string[] },
  enabledSets?: readonly MetaSetCode[],
) {
  return [...deck.bakuganIds, ...deck.cardIds].every((catalogId) => metaAllowsCatalogId(meta, catalogId, enabledSets));
}
