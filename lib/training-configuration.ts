import {
  applyBakuganRollingOverrides, applyCardOverrides, STARTER_DECKS, validateDeck,
  type BakuganRollingOverride, type CardOverrideRecord, type DeckRecord,
} from "./data";
import { selectAiDeckForMeta } from "./ai-meta-selection";
import { DEFAULT_META, deckAllowedInMeta } from "./meta-formats";
import { requireTrainingAiDeckSelection } from "./training-ai-deck-selection";

export const TRAINING_CONFIGURATION_CACHE_KEY = "bbp-legacy-training-configuration-v1";
const REQUEST_TIMEOUT_MS = 3_000;

type Catalogue = { overrides: CardOverrideRecord[]; rollingOverrides: BakuganRollingOverride[] };
type ConfigurationSource = "live" | "cached" | "bundled";
type Configuration = Catalogue & {
  deck: DeckRecord;
  availableDecks: DeckRecord[];
  resourceId: string;
  configurationRevision: number;
  source: ConfigurationSource;
};
type Cache = Pick<Storage, "getItem" | "setItem">;
type Options = {
  fetcher?: typeof fetch;
  storage?: Cache | null;
  applyCatalogue?: (catalogue: Catalogue) => void;
};

function browserStorage(): Cache | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function catalogueFrom(value: unknown): Catalogue {
  if (!record(value) || !Array.isArray(value.overrides) || !Array.isArray(value.rollingOverrides)
    || !value.overrides.every((item) => record(item) && typeof item.catalogId === "string" && record(item.card))
    || !value.rollingOverrides.every((item) => record(item) && typeof item.catalogId === "string"
      && typeof item.rollAccuracy === "number" && Number.isInteger(item.rollAccuracy) && item.rollAccuracy >= 0 && item.rollAccuracy <= 100
      && typeof item.doubleCoreChance === "number" && Number.isInteger(item.doubleCoreChance) && item.doubleCoreChance >= 0 && item.doubleCoreChance <= 100)) {
    throw new Error("Bakugan configuration is unavailable.");
  }
  return { overrides: value.overrides, rollingOverrides: value.rollingOverrides };
}

function isLegalStandardDeck(value: unknown): value is DeckRecord {
  if (!record(value) || typeof value.id !== "string" || !value.id || typeof value.name !== "string"
    || (value.format !== undefined && value.format !== "standard")
    || !["factions", "bakuganIds", "coreIds", "cardIds"].every((key) => Array.isArray(value[key])
      && (value[key] as unknown[]).every((item) => typeof item === "string"))) return false;
  try { return validateDeck(value as DeckRecord).isLegal; } catch { return false; }
}

function applyDefaultCatalogue(catalogue: Catalogue) {
  applyCardOverrides(catalogue.overrides);
  applyBakuganRollingOverrides(catalogue.rollingOverrides);
}

function selectionFrom(value: unknown) {
  const selected = requireTrainingAiDeckSelection<DeckRecord>(value, isLegalStandardDeck);
  if (!deckAllowedInMeta(DEFAULT_META, selected.deck)) throw new Error("Training AI deck is not legal in the default meta.");
  const pool = record(value) && Array.isArray(value.availableDecks) ? value.availableDecks : [];
  const availableDecks = Array.from(new Map([selected.deck, ...pool.filter(isLegalStandardDeck)].map((deck) => [deck.id, deck])).values());
  return { ...selected, availableDecks };
}

async function fetchConfigurationJson(fetcher: typeof fetch, url: string): Promise<unknown> {
  const response = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error("Training configuration is unavailable.");
  return response.json();
}

/** Training only: keep the deck pool and catalogue together so offline matches use a coherent configuration. */
export async function resolveTrainingConfiguration(options: Options = {}): Promise<Configuration> {
  const fetcher = options.fetcher ?? fetch;
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const applyCatalogue = options.applyCatalogue ?? applyDefaultCatalogue;
  try {
    const [rawCatalogue, rawSelection] = await Promise.all([
      fetchConfigurationJson(fetcher, "/api/card-overrides"),
      fetchConfigurationJson(fetcher, "/api/ai-decks"),
    ]);
    const catalogue = catalogueFrom(rawCatalogue);
    applyCatalogue(catalogue);
    const selection = selectionFrom(rawSelection);
    try { storage?.setItem(TRAINING_CONFIGURATION_CACHE_KEY, JSON.stringify({ catalogue, selection })); } catch {}
    return { ...catalogue, ...selection, source: "live" };
  } catch {
    // Network errors, missing bindings and invalid responses must not prevent local Training.
  }
  try {
    const cached: unknown = JSON.parse(storage?.getItem(TRAINING_CONFIGURATION_CACHE_KEY) ?? "null");
    if (record(cached)) {
      const catalogue = catalogueFrom(cached.catalogue);
      applyCatalogue(catalogue);
      return { ...catalogue, ...selectionFrom(cached.selection), source: "cached" };
    }
  } catch {
    // A corrupt or outdated cache is not a reason to block Training.
  }
  const catalogue: Catalogue = { overrides: [], rollingOverrides: [] };
  applyCatalogue(catalogue);
  const availableDecks = STARTER_DECKS.filter(isLegalStandardDeck);
  const deck = selectAiDeckForMeta(availableDecks, DEFAULT_META);
  if (!deck) throw new Error("No legal bundled Training AI deck is available.");
  return {
    ...catalogue, deck, availableDecks,
    resourceId: `bundled:${deck.id}`, configurationRevision: 0, source: "bundled",
  };
}
