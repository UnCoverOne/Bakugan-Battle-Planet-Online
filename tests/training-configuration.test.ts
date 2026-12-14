import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { STARTER_DECKS, validateDeck } from "../lib/data";
import { DEFAULT_META, deckAllowedInMeta } from "../lib/meta-formats";
import { createTrainingLobbyState, selectTrainingPlayerDeck, trainingPlayerDeckForLobby } from "../lib/training-lobby";
import { setLobbyReady, lobbyCanStart } from "../lib/lobby";
import { resolveTrainingConfiguration, TRAINING_CONFIGURATION_CACHE_KEY } from "../lib/training-configuration";

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}
const bundled = STARTER_DECKS.find((deck) => validateDeck(deck).isLegal && deckAllowedInMeta(DEFAULT_META, deck))!;
const liveDeck = { ...bundled, id: "admin-training", name: "Administrator Training" };
const liveFetch: typeof fetch = async (input) => Response.json(String(input).endsWith("card-overrides")
  ? { overrides: [], rollingOverrides: [] }
  : { deck: liveDeck, availableDecks: [liveDeck], resourceId: "admin-resource", configurationRevision: 42 });
const missingBindings: typeof fetch = async () => Response.json({ error: "DB binding unavailable" }, { status: 503 });
const disconnected: typeof fetch = async () => { throw new TypeError("Failed to fetch"); };

test("live Training uses the enabled administrator deck and caches a coherent configuration", async () => {
  const storage = memoryStorage();
  const result = await resolveTrainingConfiguration({ fetcher: liveFetch, storage });
  assert.equal(result.source, "live");
  assert.equal(result.deck.id, liveDeck.id);
  assert.equal(result.resourceId, "admin-resource");
  assert.equal(result.configurationRevision, 42);
  assert.ok(storage.getItem(TRAINING_CONFIGURATION_CACHE_KEY));
  const recovered = await resolveTrainingConfiguration({ fetcher: missingBindings, storage });
  assert.equal(recovered.source, "cached");
  assert.equal(recovered.deck.id, liveDeck.id);
  assert.deepEqual(recovered.availableDecks, [liveDeck]);
});

test("first-time Training with missing bindings creates legal BO1 and BO3 lobbies", async () => {
  const result = await resolveTrainingConfiguration({ fetcher: missingBindings, storage: memoryStorage() });
  assert.equal(result.source, "bundled");
  assert.equal(validateDeck(result.deck).isLegal, true);
  assert.ok(deckAllowedInMeta(DEFAULT_META, result.deck));
  for (const structure of ["bo1", "bo3"] as const) {
    const state = createTrainingLobbyState("LOCAL1", structure, "human", "Player", bundled, result.deck, result.availableDecks);
    assert.equal(state.phase, "lobby");
    assert.equal(state.players.length, 2);
    assert.equal(state.players.find((player) => player.id === "training-bot")?.ready, true);
  }
});

test("network rejection, malformed cache and unavailable storage still use bundled Training", async () => {
  const storage = memoryStorage();
  storage.setItem(TRAINING_CONFIGURATION_CACHE_KEY, JSON.stringify({ catalogue: { overrides: [], rollingOverrides: [] }, selection: { deck: { id: "bad" } } }));
  assert.equal((await resolveTrainingConfiguration({ fetcher: disconnected, storage })).source, "bundled");
  storage.setItem(TRAINING_CONFIGURATION_CACHE_KEY, "{bad json");
  assert.equal((await resolveTrainingConfiguration({ fetcher: disconnected, storage })).source, "bundled");
  const unavailableStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal((await resolveTrainingConfiguration({ fetcher: disconnected, storage: unavailableStorage })).source, "bundled");
});

test("partial or malformed live configuration cannot replace a known-good cached pair", async () => {
  const storage = memoryStorage();
  await resolveTrainingConfiguration({ fetcher: liveFetch, storage });
  const partial: typeof fetch = async (input) => String(input).endsWith("ai-decks")
    ? Response.json({ deck: { id: "bad" } })
    : Response.json({ overrides: [], rollingOverrides: [] });
  assert.equal((await resolveTrainingConfiguration({ fetcher: partial, storage })).source, "cached");
});

test("both Training entry points use the shared fallback and keep replay initialization", async () => {
  const provider = await readFile(new URL("../components/application/AppProvider.jsx", import.meta.url), "utf8");
  const screen = await readFile(new URL("../components/routes/MatchCreationScreen.tsx", import.meta.url), "utf8");
  assert.match(provider, /const aiSelection = await loadTrainingConfiguration\(\)/);
  assert.match(provider, /replayJournal\.initializeLocalReplayJournal\(state/);
  assert.match(screen, /const result = await loadTrainingConfiguration\(\)/);
  assert.match(screen, /initializeLocalReplayJournal\(state/);
  assert.match(screen, /router\.push\("\/play\/lobby"\)/);
});

test("a guest with no saved decks can create and ready a Training lobby without bindings", async () => {
  const result = await resolveTrainingConfiguration({ fetcher: missingBindings, storage: memoryStorage() });
  const saved: typeof STARTER_DECKS = [];
  const practice = selectTrainingPlayerDeck(null, saved, result.deck);
  assert.equal(saved.length, 0);
  assert.match(practice.id, /^training-practice:/);
  assert.equal(validateDeck(practice).isLegal, true);
  assert.ok(deckAllowedInMeta(DEFAULT_META, practice));
  for (const structure of ["bo1", "bo3"] as const) {
    const state = createTrainingLobbyState("LOCAL2", structure, "human", "Guest", practice, result.deck, result.availableDecks);
    assert.deepEqual(trainingPlayerDeckForLobby(structuredClone(state))?.cardIds, practice.cardIds);
    assert.equal(lobbyCanStart(setLobbyReady(state, "human", true)), true);
  }
  assert.equal(selectTrainingPlayerDeck(bundled, [bundled], result.deck).id, bundled.id);
});

test("Training launch is not disabled just because the saved deck list is empty", async () => {
  const screen = await readFile(new URL("../components/routes/MatchCreationScreen.tsx", import.meta.url), "utf8");
  const lobby = await readFile(new URL("../components/routes/StreamlinedLobbyRoomScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /mode === "casual" && !preferredDeck/);
  assert.match(screen, /launchDeck = selectTrainingPlayerDeck\(/);
  assert.match(lobby, /trainingPlayerDeckForLobby\(match\)/);
});
