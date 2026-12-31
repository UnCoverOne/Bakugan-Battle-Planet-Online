import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { hasClientVersionMismatch, hasClientCompatibilityMismatch } from "../lib/client-status";

const source = (path: string) => readFileSync(path, "utf8");

test("Profile and Settings own their presentation through current shared components", () => {
  const profile = source("components/routes/ProfileScreen.tsx");
  const shared = source("components/profile/BrawlerProfileView.tsx");
  const settings = source("components/application/SettingsMenu.tsx");
  assert.match(profile, /import styles from "\.\/ProfileScreen\.module\.css"/);
  assert.match(profile, /<BrawlerProfileView/);
  assert.match(shared, /<ProfileAvatar/);
  assert.match(settings, /import styles from "\.\/SettingsMenu\.module\.css"/);
  assert.match(settings, /<SettingsAccount/);
  assert.match(settings, /role="tablist"/);
  assert.doesNotMatch(profile + settings, /className=["']panel/);
  assert.equal(existsSync("components/routes/SettingsScreen.tsx"), false);
});

test("Profile presents customizable identity, reliable statistics, and selected showcases", () => {
  const owner = source("components/routes/ProfileScreen.tsx");
  const shared = source("components/profile/BrawlerProfileView.tsx");
  const publicProfile = source("lib/public-profile.ts");
  for (const category of ["Profile Picture","Banner","Title","Faction"]) assert.ok(owner.includes(category));
  assert.match(owner, /playerMatchSummary\(/);
  assert.match(owner, /<EditProfileMenu/);
  for (const label of ["Edit Profile","Win Rate","Victories","Showcased Achievements","Showcased Deck"]) assert.ok(shared.includes(label));
  assert.match(owner, /profile\.showcaseAchievementIds/);
  assert.match(owner, /showcaseDeckIds/);
  assert.match(owner, /<DeckCatalogue/);
  assert.match(source("components/routes/DeckLibraryScreen.tsx"), /selectionMode \? decks\.filter\(.*deck\.visibility === "Public"/);
  assert.match(shared, /<DeckPreview/);
  assert.match(publicProfile, /showcaseDecks/);
});

test("Settings applies preferences immediately and isolates destructive actions", () => {
  const settings = source("components/application/SettingsMenu.tsx");
  const account = source("components/application/SettingsAccount.tsx");
  for (const category of ["Account","Gameplay","Display","Audio"]) assert.ok(settings.includes(category));
  assert.match(settings, /setSettings\(\(current:AppSettings\)=>patchPreferences\(current,values\)\)/);
  assert.match(settings, /restorePreferenceCategory\(current,selected\)/);
  for (const label of ["Preview Scale","Text Scale","Reduced Motion","Game Sounds","UI Sounds","Music","Master Volume"]) assert.ok(settings.includes(label));
  assert.match(account, /Export Data/);
  assert.match(account, /URL\.createObjectURL\(/);
  assert.match(account, /disabled=\{locked\|\|Boolean\(authUser\)\}/);
  assert.match(account, /confirmation!=="DELETE"/);
  assert.match(account, /run\(scheduleGuestReset\)/);
  assert.match(account, /await deleteAccount\(/);
  assert.doesNotMatch(account + settings, /SyncConflictPanel|window\.confirm|localStorage\.clear/);
});

test("system states cover route and distributed-data failures", () => {
  const states = source("components/application/SystemState.tsx");
  const loading = source("components/application/LoadingScreen.tsx");
  for (const tone of ["offline","error","empty","version","notFound","denied"]) assert.match(states, new RegExp(tone+":"));
  assert.match(states, /data-ui="system-state"/);
  assert.match(states, /<StateLayout/);
  assert.match(loading, /<StateLayout data-ui="loading-screen"/);
  assert.match(loading, /role="status" aria-busy="true"/);
  assert.doesNotMatch(states, /data-ui="sync-conflict"|Choose which account data to keep/);
  assert.match(source("components/AssetFreshness.tsx"), /VERSION_MISMATCH_EVENT/);
  assert.match(source("components/application/AppShell.tsx"), /VersionMismatchScreen/);
});

test("workspace boundaries use the shared system-state composition", () => {
  assert.match(source("app/(workspace)/loading.tsx"), /<LoadingScreen/);
  assert.match(source("app/(workspace)/error.tsx"), /RouteErrorState/);
  const error = source("components/application/RouteErrorState.tsx");
  assert.match(error, /<SystemState/);
  assert.match(error, /Try Again/);
  const notFound = source("app/(workspace)/not-found.tsx");
  assert.match(notFound, /<SystemState/);
  assert.match(notFound, /Go Back/);
  assert.match(notFound, /Return to Home/);
});

test("cloud conflicts preserve pending local entities while merging remote and local history", () => {
  const provider = source("components/application/AppProvider.tsx");
  const sync = source("lib/account-sync.ts");
  const settings = source("components/application/SettingsAccount.tsx");
  assert.match(provider, /resolveEntityConflicts/);
  assert.doesNotMatch(provider, /syncConflict|resolveSyncConflict/);
  assert.match(sync, /export function resolveEntityConflicts\(/);
  assert.match(sync, /reconcileRemoteAccountState\(local, remote, conflicts, baseline\)/);
  assert.match(sync, /const keys = new Set\(localEntityKeys\)/);
  assert.match(sync, /if \(keys\.has\("profile:main"\)\)/);
  assert.match(sync, /const history = new Map\(remote\.history\.map/);
  assert.match(sync, /resolved\.updatedAt = Math\.max\(local\.updatedAt, remote\.updatedAt\)/);
  assert.doesNotMatch(settings, /SyncConflictPanel/);
});

test("client freshness compares authoritative compatibility identities without duplicate registration", () => {
  assert.equal(hasClientVersionMismatch("build-a", "build-a"), false);
  assert.equal(hasClientVersionMismatch("development", "build-b"), false);
  assert.equal(hasClientVersionMismatch("build-a", "build-b"), true);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "build-b", compatibilityId: "epoch-a" }), false);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "build-b", compatibilityId: "epoch-b" }), true);

  const freshness = source("components/AssetFreshness.tsx");
  const layout = source("app/layout.tsx");
  const versionApi = source("app/api/version/route.ts");

  assert.match(freshness, /fetch\(\s*`\/api\/version\?client=/);
  assert.match(freshness, /\.register\(`\/sw\.js\?compatibility=\$\{encodeURIComponent\(COMPATIBILITY_ID\)\}`/);
  assert.match(freshness, /clearOldApplicationCaches\(\)/);
  assert.match(source("public/sw.js"), /CACHE_NAME = `\$\{CACHE_PREFIX\}\$\{COMPATIBILITY_ID\}`/);
  assert.match(freshness, /hasClientCompatibilityMismatch\(COMPATIBILITY_ID, result\)/);
  assert.doesNotMatch(freshness, /existingBrowserData|notifyAfterClaim/);
  assert.doesNotMatch(layout, /ServiceWorkerRegistration/);
  assert.equal(existsSync("components/ServiceWorkerRegistration.tsx"), false);
  assert.match(versionApi, /BUILD_ID/);
  assert.match(versionApi, /compatibilityId: COMPATIBILITY_ID/);
  assert.match(versionApi, /no-store, no-cache, must-revalidate/);
});

test("the site header intentionally omits synchronization status", () => {
  const shell = source("components/application/AppShell.tsx");
  const css = source("app/foundation.css");
  const status = source("lib/client-status.ts");
  assert.doesNotMatch(shell, /sync-dot|syncIndicator|deriveSyncIndicator/);
  assert.doesNotMatch(css, /\.sync-dot/);
  assert.doesNotMatch(status, /deriveSyncIndicator/);
});
