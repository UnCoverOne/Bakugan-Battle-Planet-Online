import { createMatch } from "../lib/game";
import { makePlayer, STARTER_DECKS } from "../lib/data";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createRegistrationSnapshot,
  DEFAULT_APP_SETTINGS,
  mergeSnapshots,
  recoverableTrainingMatch,
  selectSnapshot,
  toCloudSnapshot,
  type UserSnapshot,
} from "../lib/persistence";
import { readJsonResponse } from "../lib/json-response";
import { completedMatchKey } from "../lib/match-result-navigation";
import { normalizeStoredSettings } from "../lib/local-storage-normalization";

const source = (path: string) => readFileSync(path, "utf8");

const deck = (id: string, name: string, updatedAt: string) => ({
  id,
  name,
  factions: ["Pyrus"],
  bakuganIds: ["bakugan-1", "bakugan-2", "bakugan-3"],
  coreIds: ["core-1", "core-2", "core-3", "core-4", "core-5", "core-6"],
  cardIds: Array.from({ length: 40 }, (_, index) => `card-${index + 1}`),
  updatedAt,
  visibility: "Private" as const,
  format: "standard" as const,
  revision: 1,
  favourite: false,
  tags: [],
  notes: "",
});

const snapshot = (overrides: Partial<UserSnapshot> = {}): UserSnapshot => ({
  schemaVersion: 1,
  updatedAt: 100,
  profile: { name: "Local Brawler", faction: "Pyrus", signedIn: true },
  decks: [deck("local-deck", "Local Deck", "2026-01-01T00:00:00.000Z")],
  deletedDecks: [],
  history: [],
  settings: { ...DEFAULT_APP_SETTINGS },
  route: "match",
  selectedDeckId: "local-deck",
  builderDeck: null,
  deckQuery: "dragonoid",
  compendiumQuery: "fury",
  compendiumTab: "rulings",
  format: "bo1",
  matchMode: "solo",
  joinCode: "ABC123",
  match: { id: "local-match", version: 7 } as UserSnapshot["match"],
  online: true,
  selectedCore: "core-1",
  logFilter: "gameplay",
  replay: { id: "replay-1", result: "Victor", opponent: "Mira", score: "1–0", reason: "Cards", at: "2026-01-01T00:00:00.000Z", log: [] },
  replayIndex: 12,
  playerId: "device-player",
  ...overrides,
});

test("legacy audio settings migrate into the split audio channels", () => {
  const settings = normalizeStoredSettings({
    reducedMotion: true,
    highContrast: false,
    sound: true,
    soundEnabled: false,
    soundVolume: 0.42,
    cardScale: 125,
    challenges: "Everyone",
  });

  assert.equal(settings.gameSoundsEnabled, false);
  assert.equal(settings.gameSoundVolume, 42);
  assert.equal(settings.soundEnabled, false);
  assert.equal(settings.soundVolume, 0.42);
  assert.equal(settings.masterVolume, 100);
  assert.equal(settings.uiSoundsEnabled, true);
  assert.equal(settings.textScale, 100);
  assert.equal(settings.cardScale, 125);
});

test("cloud snapshots contain durable account data but no device session state", () => {
  const local = snapshot();
  const cloud = toCloudSnapshot(local);

  assert.equal(cloud.profile.name, local.profile.name);
  assert.equal(cloud.profile.signedIn, false);
  assert.deepEqual(cloud.decks, local.decks);
  assert.equal(cloud.selectedDeckId, local.selectedDeckId);
  assert.equal(cloud.route, "dashboard");
  assert.equal(cloud.deckQuery, "");
  assert.equal(cloud.compendiumQuery, "");
  assert.equal(cloud.joinCode, "");
  assert.equal(cloud.match, null);
  assert.equal(cloud.online, false);
  assert.equal(cloud.replay, null);
  assert.equal(cloud.replayIndex, 0);
  assert.equal(cloud.playerId, "");
});

test("incomplete Training matches are durable account state and recover on a fresh device", () => {
  const trainingMatch = {
    ...createMatch("TRAINING", "bo1", [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])]),
    id: "training-match",
    version: 7,
    phase: "draw",
    players: [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])],
    trainingAiDeck: { resourceId: "training-default", configurationRevision: 3 },
  } as UserSnapshot["match"];
  const origin = snapshot({
    updatedAt: 200,
    match: trainingMatch,
    online: false,
    playerId: "device-player",
  });
  const cloud = toCloudSnapshot(origin);
  const freshDevice = snapshot({
    updatedAt: 100,
    route: "dashboard",
    match: null,
    online: false,
    playerId: "fresh-device-player",
  });

  assert.equal(recoverableTrainingMatch(trainingMatch, false), trainingMatch);
  assert.equal(cloud.match, trainingMatch);
  assert.equal(cloud.playerId, "device-player");

  const restored = selectSnapshot(freshDevice, cloud, "cloud");
  assert.equal(restored.match?.id, "training-match");
  assert.equal(restored.online, false);
  assert.equal(restored.playerId, "device-player");
  assert.equal(restored.route, "dashboard");
});

test("completed Training matches leave a tombstone that invalidates stale cross-device resumes", () => {
  const activeTrainingMatch = {
    ...createMatch("TRAINING", "bo1", [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])]),
    id: "training-series",
    version: 11,
    gameNumber: 1,
    phase: "draw",
    winner: "",
    format: "bo1",
    series: { "device-player": 0, "training-bot": 0 },
    players: [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])],
    trainingAiDeck: { resourceId: "training-default", configurationRevision: 4 },
  } as UserSnapshot["match"];
  const completedTrainingMatch = {
    ...activeTrainingMatch,
    version: 42,
    phase: "result",
    winner: "device-player",
    series: { "device-player": 1, "training-bot": 0 },
  } as UserSnapshot["match"];

  const mobileCloud = toCloudSnapshot(snapshot({
    updatedAt: 300,
    match: completedTrainingMatch,
    online: false,
    playerId: "device-player",
  }));
  assert.equal(mobileCloud.match, null);
  assert.deepEqual(mobileCloud.completedTrainingMatchIds, ["training-series"]);

  const staleDesktop = snapshot({
    updatedAt: 200,
    route: "dashboard",
    match: activeTrainingMatch,
    online: false,
    playerId: "device-player",
  });
  const restored = selectSnapshot(staleDesktop, mobileCloud, "cloud");
  assert.equal(restored.match, null);
  assert.equal(restored.playerId, "");
  assert.deepEqual(restored.completedTrainingMatchIds, ["training-series"]);
});

test("a cloud snapshot with no Training tombstone does not erase legitimate offline progress", () => {
  const activeTrainingMatch = {
    ...createMatch("TRAINING", "bo1", [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])]),
    id: "offline-training",
    version: 7,
    phase: "draw",
    players: [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])],
    trainingAiDeck: { resourceId: "training-default", configurationRevision: 3 },
  } as UserSnapshot["match"];
  const local = snapshot({
    updatedAt: 200,
    match: activeTrainingMatch,
    online: false,
    playerId: "device-player",
  });
  const cloud = toCloudSnapshot(snapshot({
    updatedAt: 100,
    match: null,
    online: false,
    playerId: "",
  }));

  const restored = selectSnapshot(local, cloud, "cloud");
  assert.equal(restored.match?.id, "offline-training");
  assert.equal(restored.playerId, "device-player");
});

test("Training recovery claims the active server checkpoint", () => {
  const provider = source("components/application/LobbySessionProvider.jsx");
  assert.match(provider, /action:"recover-training",membershipId:current.membership.id,seriesId/);
  assert.match(provider, /installManagedMatch\(\{\.\.\.result,online:!isTraining,isCurrent\}\)/);
});

test("cloud Training recovery replaces a completed stale match on another device", () => {
  const trainingMatch = {
    ...createMatch("TRAINING", "bo1", [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])]),
    id: "training-match",
    version: 9,
    phase: "draw",
    players: [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])],
    trainingAiDeck: { resourceId: "training-default", configurationRevision: 3 },
  } as UserSnapshot["match"];
  const cloud = toCloudSnapshot(snapshot({
    updatedAt: 200,
    match: trainingMatch,
    online: false,
    playerId: "device-player",
  }));
  const staleCompletedMatch = {
    ...createMatch("ONLINE", "bo1", [makePlayer("old-player", "Old Player", STARTER_DECKS[0]), makePlayer("opponent", "Opponent", STARTER_DECKS[1])]),
    id: "old-online-match",
    version: 12,
    phase: "result",
    winner: "old-player",
    format: "bo1",
    series: { "old-player": 1, opponent: 0 },
    players: [makePlayer("old-player", "Old Player", STARTER_DECKS[0]), makePlayer("opponent", "Opponent", STARTER_DECKS[1])],
  } as UserSnapshot["match"];
  const otherDevice = snapshot({
    updatedAt: 300,
    route: "dashboard",
    match: staleCompletedMatch,
    online: true,
    playerId: "old-player",
  });

  const restored = selectSnapshot(otherDevice, cloud, "cloud");

  assert.equal(restored.match?.id, "training-match");
  assert.equal(restored.online, false);
  assert.equal(restored.playerId, "device-player");
  assert.equal(restored.route, "dashboard");
});

test("online sessions never enter account cloud state", () => {
  const trainingMatch = {
    ...createMatch("TRAINING", "bo1", [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])]),
    id: "training-match",
    version: 8,
    phase: "draw",
    players: [makePlayer("device-player", "Device Player", STARTER_DECKS[0]), makePlayer("training-bot", "Training Bot", STARTER_DECKS[1])],
    trainingAiDeck: { resourceId: "training-default", configurationRevision: 3 },
  } as UserSnapshot["match"];
  const online = toCloudSnapshot(snapshot({ match: trainingMatch, online: true }));

  assert.equal(online.match, null);
  assert.equal(online.playerId, "");
});

test("completed matches retain a stable history identity without forcing navigation", () => {
  const result = { id: "match-1", gameNumber: 1, phase: "result", winner: "player-a" };
  assert.equal(completedMatchKey(result), "match-1-1");
  assert.equal(completedMatchKey({ ...result, phase: "brawl" }), "");
  assert.equal(completedMatchKey({ ...result, winner: "" }), "");
  assert.equal(completedMatchKey({ ...result, gameNumber: 2 }), "match-1-2");
});

test("the provider records completed matches without redirecting away from gameplay", () => {
  const provider = source("components/application/AppProvider.jsx");
  assert.match(provider, /const id = completedMatchKey\(match\)/);
  assert.match(provider, /if \(!history\.some\(\(item\) => item\.id === id\)\)/);
  assert.doesNotMatch(provider, /shouldOpenMatchResult|router\.replace\("\/play\/result"\)/);
});

test("cloud restore updates durable data without replacing the current device session", () => {
  const local = snapshot();
  const cloud = snapshot({
    updatedAt: 200,
    profile: { name: "Cloud Brawler", faction: "Aquos", signedIn: false },
    decks: [deck("cloud-deck", "Cloud Deck", "2026-02-01T00:00:00.000Z")],
    selectedDeckId: "cloud-deck",
    settings: { ...local.settings, highContrast: true },
    route: "dashboard",
    deckQuery: "remote-query",
    joinCode: "REMOTE",
    match: null,
    online: false,
    replay: null,
    replayIndex: 0,
    playerId: "remote-player",
  });

  const restored = selectSnapshot(local, cloud, "cloud");

  assert.equal(restored.profile.name, "Cloud Brawler");
  assert.equal(restored.profile.signedIn, true);
  assert.equal(restored.selectedDeckId, "cloud-deck");
  assert.equal(restored.settings.highContrast, true);
  assert.equal(restored.route, local.route);
  assert.equal(restored.deckQuery, local.deckQuery);
  assert.equal(restored.joinCode, local.joinCode);
  assert.equal(restored.match, local.match);
  assert.equal(restored.online, local.online);
  assert.equal(restored.replay, local.replay);
  assert.equal(restored.replayIndex, local.replayIndex);
  assert.equal(restored.playerId, local.playerId);
});

test("automatic merge uses the newer durable snapshot and retains local session state", () => {
  const local = snapshot({ updatedAt: 100 });
  const cloud = snapshot({
    updatedAt: 200,
    profile: { name: "Cloud Brawler", faction: "Ventus", signedIn: false },
    decks: [deck("cloud-deck", "Cloud Deck", "2026-02-01T00:00:00.000Z")],
    selectedDeckId: "cloud-deck",
    route: "settings",
    deckQuery: "cloud search",
    playerId: "cloud-device",
  });

  const merged = mergeSnapshots(local, cloud);

  assert.equal(merged.profile.name, "Cloud Brawler");
  assert.equal(merged.selectedDeckId, "cloud-deck");
  assert.equal(merged.decks.some((candidate) => candidate.id === "cloud-deck"), true);
  assert.equal(merged.decks.some((candidate) => candidate.id === "local-deck"), true);
  assert.equal(merged.route, local.route);
  assert.equal(merged.deckQuery, local.deckQuery);
  assert.equal(merged.playerId, local.playerId);
  assert.equal(merged.match, local.match);
});


test("same-ID deck edits choose the newest revision without manufacturing conflict copies", () => {
  const local = snapshot({
    updatedAt: 200,
    decks: [deck("shared", "Newest", "2026-03-02T00:00:00.000Z")],
  });
  const cloud = snapshot({
    updatedAt: 100,
    decks: [deck("shared", "Older", "2026-03-01T00:00:00.000Z")],
  });

  const merged = mergeSnapshots(local, cloud);

  assert.deepEqual(merged.decks.map((candidate) => candidate.id), ["shared"]);
  assert.equal(merged.decks[0].name, "Newest");
  assert.equal(merged.decks.some((candidate) => candidate.name.includes("conflict copy")), false);
});

test("a deck deletion tombstone prevents an older device copy from being restored", () => {
  const deletedAt = "2026-03-02T00:00:00.000Z";
  const local = snapshot({
    updatedAt: Date.parse(deletedAt),
    decks: [],
    deletedDecks: [{ id: "shared", deletedAt }],
  });
  const cloud = snapshot({
    updatedAt: 100,
    decks: [deck("shared", "Stale copy", "2026-03-01T00:00:00.000Z")],
  });

  const merged = mergeSnapshots(local, cloud);

  assert.equal(merged.decks.some((candidate) => candidate.id === "shared"), false);
  assert.deepEqual(merged.deletedDecks, [{ id: "shared", deletedAt }]);
});

test("an intentional recreation newer than a deletion removes the tombstone", () => {
  const local = snapshot({
    updatedAt: 300,
    decks: [deck("shared", "Recreated", "2026-03-03T00:00:00.000Z")],
  });
  const cloud = snapshot({
    updatedAt: 200,
    decks: [],
    deletedDecks: [{ id: "shared", deletedAt: "2026-03-02T00:00:00.000Z" }],
  });

  const merged = mergeSnapshots(local, cloud);

  assert.equal(merged.decks[0].name, "Recreated");
  assert.deepEqual(merged.deletedDecks, []);
});

test("cloud selection does not union stale browser decks into a resumed account session", () => {
  const local = snapshot({ decks: [deck("stale-local", "Stale", "2026-03-01T00:00:00.000Z")] });
  const cloud = snapshot({
    updatedAt: 200,
    decks: [deck("cloud-only", "Cloud", "2026-03-02T00:00:00.000Z")],
  });

  const restored = selectSnapshot(local, cloud, "cloud");

  assert.deepEqual(restored.decks.map((candidate) => candidate.id), ["cloud-only"]);
  assert.equal(restored.route, local.route);
  assert.equal(restored.playerId, local.playerId);
});


test("registration is the only boundary that can import guest data", () => {
  const local = snapshot({
    profile: { name: "Guest", faction: "Pyrus", signedIn: false },
    decks: [deck("guest-deck", "Guest Deck", "2026-03-01T00:00:00.000Z")],
    builderDeck: deck("draft", "Draft", "2026-03-01T00:00:00.000Z"),
  });
  const identity = { displayName: "Account Brawler", faction: "Aquos" };

  const imported = createRegistrationSnapshot(local, identity, true, 500);
  const fresh = createRegistrationSnapshot(local, identity, false, 500);

  assert.deepEqual(imported.decks.map((candidate) => candidate.id), ["guest-deck"]);
  assert.equal(imported.builderDeck?.id, "draft");
  assert.equal(imported.profile.name, "Account Brawler");
  assert.equal(imported.profile.faction, "Aquos");
  assert.equal(imported.match, null);
  assert.equal(imported.playerId, "");

  assert.deepEqual(fresh.decks, []);
  assert.deepEqual(fresh.history, []);
  assert.equal(fresh.builderDeck, null);
  assert.equal(fresh.selectedDeckId, "");
  assert.equal(fresh.profile.name, "Account Brawler");
  assert.equal(fresh.profile.faction, "Aquos");
});

test("signed-in persistence never writes guest browser keys", () => {
  const provider = source("components/application/AppProvider.jsx");
  assert.match(provider, /const writeLocal = persistenceScope === "local"/);
  assert.match(provider, /blocked\.current \|\| !writeEnabled/);
  const storedHooks = provider.split("\n").filter(line => / = useStoredState\("bbp-/.test(line));
  assert.ok(storedHooks.length > 0);
  for (const hook of storedHooks) assert.match(hook, /writeEnabled: writeLocal/, hook);
  assert.match(provider, /setPersistenceScope\("cloud"\)/);
  assert.match(provider, /guestSnapshot\.current/);
  assert.match(provider, /applySnapshot\(guestSnapshot\.current, false\)/);
  assert.doesNotMatch(provider, /loadCloud\(action === "signup"/);
});

test("registration creates its initial account snapshot atomically and shared sync owns entity storage", () => {
  const authRoute = source("app/api/auth/route.ts");
  const userDataRoute = source("app/api/user-data/route.ts");
  const accountData = source("lib/account-data-server.ts");
  assert.match(authRoute, /validateUserSnapshot\(body\.initialData\)/);
  assert.match(authRoute, /db\.batch\(\[/);
  assert.match(authRoute, /INSERT INTO user_data/);
  assert.match(authRoute, /revision: 1/);
  assert.match(userDataRoute, /syncAccountData\(db, user\.id, body\)/);
  assert.match(userDataRoute, /loadAccountDataPayload/);
  assert.match(accountData, /validateEntityUpdate\(candidate\)/);
  assert.match(accountData, /user_data_entities/);
  assert.match(accountData, /user_match_history/);
  assert.match(accountData, /ensureAccountDataSchema\(db\)/);
  assert.match(accountData, /CREATE TABLE IF NOT EXISTS user_data_entities/);
  assert.match(userDataRoute, /const json = .*Response\.json/);
});


test("signed-in bootstrap survives auth-triggered dependency rerenders", () => {
  const provider = source("components/application/AppProvider.jsx");
  assert.match(provider, /const loadCloud = useCallback\(async \(strategy = "cloud", user\) =>/);
  assert.match(provider, /activeAccountId\.current = user\.id/);
  assert.doesNotMatch(provider, /user = authUser/);
  assert.match(provider, /AbortSignal\.timeout\(12_000\)/);
  assert.match(provider, /mounted\.current = true/);
  assert.match(provider, /finally \{ if \(mounted\.current&&!sessionInvalidated\.current\) setAuthChecking\(false\); \}/);
  assert.doesNotMatch(provider, /return \(\) => \{ cancelled = true; \}/);
});

test("account sync uses a durable serialized outbox with lifecycle retries", () => {
  const provider = source("components/application/AppProvider.jsx");
  const shell = source("components/application/AppShell.jsx");
  const accountSync = source("lib/account-sync.ts");
  assert.match(provider, /writeAccountCache\(localStorage/);
  assert.match(accountSync, /bbp-account-cache-v2/);
  assert.match(provider, /localVersion\.current > acknowledgedVersion\.current/);
  assert.match(provider, /do \{/);
  assert.match(provider, /syncRequested\.current/);
  assert.match(provider, /retryDelayMs/);
  assert.match(provider, /addEventListener\("online"/);
  assert.match(provider, /document\.addEventListener\("visibilitychange"/);
  assert.match(provider, /addEventListener\("pagehide"/);
  assert.match(provider, /buildChangedAccountSyncRequests/);
  assert.match(provider, /acknowledgedSnapshot\.current/);
  assert.doesNotMatch(provider, /setSyncStatus\("conflict"\)/);
  assert.doesNotMatch(provider, /resolveSyncConflict/);
  assert.doesNotMatch(shell, /Cloud sync paused/);
});

test("session expiry and recovery logout retain unsynced account data", () => {
  const provider = source("components/application/AppProvider.jsx");
  const shell = source("components/application/AppShell.jsx");
  assert.match(provider, /error\.code = "SESSION_EXPIRED"/);
  assert.match(provider, /leaveAccountLocally\(error\.message\)/);
  assert.match(provider, /retainUnsynced/);
  assert.match(provider, /bbp-skipped-account-session-v1/);
  assert.match(shell, /Unsaved account data is retained for recovery where possible/);
});


test("account JSON responses reject empty or malformed bodies with a controlled error", async () => {
  await assert.rejects(
    () => readJsonResponse(new Response(null, { status: 502 }), "Cloud data returned an invalid response."),
    /Cloud data returned an invalid response\. \(HTTP 502\)\./,
  );
  await assert.rejects(
    () => readJsonResponse(new Response("<html>upstream failure</html>", { status: 503 }), "Cloud data returned an invalid response."),
    /Cloud data returned an invalid response\. \(HTTP 503\)\./,
  );
  assert.deepEqual(
    await readJsonResponse(new Response('{"revision":3}', { status: 200 }), "Cloud data returned an invalid response."),
    { revision: 3 },
  );
});
