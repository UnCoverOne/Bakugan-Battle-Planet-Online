import { deckRouteSource } from "./route-source";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { summarizeGuestData } from "../lib/guest-data";
import { generateRecoveryCode } from "../lib/recovery-code";
import { achievementsFor } from "../lib/achievements";
import { normalizeStoredDecks, normalizeStoredHistory, normalizeStoredMatch, normalizeStoredProfile } from "../lib/local-storage-normalization";
import type { UserSnapshot } from "../lib/persistence";

const source = (path: string) => readFileSync(path, "utf8");
const guestSnapshot = (overrides: Partial<UserSnapshot> = {}) => ({
  profile: { name: "Guest Brawler", faction: "Pyrus", signedIn: false },
  decks: [],
  history: [],
  settings: {
    reducedMotion: false,
    highContrast: false,
    gameSoundsEnabled: true,
    cardScale: 100,
    logDetail: "Cards",
    challenges: "Everyone",
    replayLinks: true,
  },
  builderDeck: null,
  match: null,
  ...overrides,
}) as Pick<UserSnapshot, "profile" | "decks" | "history" | "settings" | "builderDeck" | "match">;

test("the root route is guest-first Home with no authentication landing page", () => {
  const root = source("app/page.tsx");
  const shell = source("components/application/AppShell.tsx");
  assert.match(root, /HomeScreen/);
  assert.doesNotMatch(root, /EntryScreen/);
  assert.equal(existsSync("components/routes/EntryScreen.tsx"), false);
  assert.match(source("components/application/SiteNavigation.tsx"), /\{ href: "\/", label: "HOME"/);
  assert.doesNotMatch(shell, /const publicEntry/);
  assert.equal(existsSync("app/(workspace)/dashboard/page.tsx"), false);
});

test("guest identity remains generic and the profile menu exposes guest account actions and utilities", () => {
  const controller = source("components/application/GuestExperienceController.tsx");
  const menu = source("components/application/ProfileMenu.tsx");
  assert.match(controller, /GUEST_BRAWLER_NAME = "Guest Brawler"/);
  assert.match(controller, /setProfile\(\{ \.\.\.profile, name: GUEST_BRAWLER_NAME/);
  assert.match(menu, /access\("login"\)/);
  assert.match(menu, /access\("signup"\)/);
  assert.match(menu, /label="Settings"/);
  assert.match(menu, /Feedback & Reports/);
  assert.match(menu, /authUser\?<nav aria-label="Personal features"/);
});

test("guest shell consumes storage health from the application context", () => {
  const shell = source("components/application/AppShell.tsx");
  const appContext = shell.match(/const \{([\s\S]*?)\} = useAppFields\(\[[^\]]+\]\);/);
  assert.ok(appContext);
  assert.match(appContext[1], /\bstorageHealth\b/);
  assert.match(shell, /!authUser && storageHealth\.status === "error"/);
});

test("production CSP permits the configured Google font stylesheet and font hosts", () => {
  const headers = source("lib/security-headers.ts");
  assert.match(headers, /font-src 'self' data: https:\/\/fonts\.gstatic\.com/);
  assert.match(headers, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
});

test("guest storage sanitizes malformed legacy records before application code sees them", () => {
  const profile = normalizeStoredProfile({ name: null, faction: "Unknown", signedIn: "yes" });
  const decks = normalizeStoredDecks([null, "old-deck", { id: "broken", name: "Broken", bakuganIds: null, coreIds: [], cardIds: [] }]);
  const history = normalizeStoredHistory([
    null,
    "old-match",
    { id: "match-1", result: "Victor", opponent: "Rival", score: "1-0", reason: null, at: "invalid-date", log: [null, { message: 42 }] },
  ]);

  assert.equal(profile.name, "DanBrawler");
  assert.equal(profile.faction, "Pyrus");
  assert.deepEqual(decks, []);
  assert.equal(history.length, 1);
  assert.equal(history[0].at, "1970-01-01T00:00:00.000Z");
  assert.ok(history[0].log);
  assert.equal(history[0].log.length, 1);
  assert.equal(history[0].log[0].message, "");
  assert.equal(normalizeStoredMatch({ phase: "lobby", players: [] }), null);
  assert.doesNotThrow(() => achievementsFor(decks, history));
});

test("guest boot normalizes legacy local shell data before rendering", () => {
  const provider = source("components/application/AppProvider.tsx");
  assert.match(provider, /normalizeStoredProfile/);
  assert.match(provider, /normalizeStoredDecks/);
  assert.match(provider, /normalizeStoredHistory/);
  assert.match(provider, /resetIdentityRuntime/);
  assert.match(provider, /normalizeStoredSettings/);
  assert.match(source("components/application/useStoredState.ts"), /const normalized = normalize\(JSON\.parse\(saved\)\)/);
  assert.match(provider, /bbp-profile[\s\S]*normalize: normalizeStoredProfile/);
  assert.match(provider, /bbp-decks-complete-set-v4[\s\S]*normalize: normalizeStoredDecks/);
  assert.match(provider, /bbp-history[\s\S]*normalize: normalizeStoredHistory/);
  assert.doesNotMatch(provider, /useStoredState\("bbp-active-match-v1"/);
  assert.match(provider, /useMatchSelector\(state=>state\.match,Object\.is\)/);
  assert.match(provider, /bbp-settings[\s\S]*normalize: normalizeStoredSettings/);
});

test("guest-data detection ignores a fresh profile and identifies meaningful progress", () => {
  const empty = summarizeGuestData(guestSnapshot());
  assert.equal(empty.hasMeaningfulData, false);
  assert.deepEqual(empty.labels, []);

  const populated = summarizeGuestData(guestSnapshot({
    decks: [{ id: "deck-1" }] as UserSnapshot["decks"],
    history: [{ id: "match-1" }] as UserSnapshot["history"],
    profile: { name: "Emma", faction: "Aquos", signedIn: false },
  }));
  assert.equal(populated.hasMeaningfulData, true);
  assert.equal(populated.deckCount, 1);
  assert.equal(populated.matchCount, 1);
  assert.match(populated.labels.join(" · "), /saved deck/);
  assert.match(populated.labels.join(" · "), /match record/);
  assert.match(populated.labels.join(" · "), /custom Brawler profile/);
  const collectionOnly = summarizeGuestData({...guestSnapshot(),collection:{"bb-1":{standard:1,foil:0,wishlist:0}}});
  assert.equal(collectionOnly.hasMeaningfulData,true);
  assert.ok(collectionOnly.labels.includes("saved collection"));
});

test("registration uses one streamlined form with local import selected by default", () => {
  const modal = source("components/application/AccountAccessModal.tsx");
  assert.match(modal, /bringLocalData,setBringLocalData\]=useState\(true\)/);
  assert.match(modal, /Bring my local progress/);
  assert.match(modal, /importLocalData:bringLocalData&&labels.length>0/);
  assert.doesNotMatch(modal, /setStep\("transfer"\)/);
  assert.doesNotMatch(modal, /Start with an empty account/);
  assert.match(modal, /Your guest copy remains unchanged/);
  assert.match(modal, /intent\?\.returnTo/);
});

test("Home keeps guest navigation consistent and avoids duplicate account actions", () => {
  const home = source("components/routes/HomeScreen.tsx");
  assert.match(home, /href="\/decks"/);
  assert.match(home, /RETURN TO LOBBY/);
  assert.doesNotMatch(home, /START TRAINING|BUILD A DECK/);
});

test("personal routes render one account boundary without redirecting guests", () => {
  const controller=source("components/application/GuestExperienceController.tsx");
  const profile=source("components/routes/ProfileScreen.tsx");
  const collection=source("components/routes/CollectionScreen.tsx");
  const gateway=source("components/application/AccountRequired.tsx");
  assert.doesNotMatch(controller,/router\.replace\(.*account/);
  assert.match(profile,/if\(!authUser\)return <AccountRequired feature=\{profileAccountFeature\(segments\)\}/);
  assert.match(collection,/if\(!authUser\)return <AccountRequired feature="collection"/);
  assert.match(gateway,/window\.location\.pathname\+window\.location\.search\+window\.location\.hash/);
  assert.equal(existsSync("components/routes/GuestAccountScreen.tsx"),false);
  assert.equal(existsSync("app/guest-experience.css"),false);
});

test("guest Public deck saves are converted to Private and resumed after registration", () => {
  const controller = source("components/application/GuestExperienceController.tsx");
  const prompt = source("components/application/AccountAccessModal.tsx");
  assert.match(controller, /deck\.visibility === "Public"/);
  assert.match(controller, /visibility: "Private" as const/);
  assert.match(controller, /promptAccount\("publish-deck"\)/);
  assert.match(controller, /intent\.reason !== "publish-deck"/);
  assert.match(controller, /visibility: "Public" as const/);
  assert.match(prompt, /Account required to publish/);
});

test("deck saves and completed matches trigger contextual dismissible account prompts", () => {
  const decks = deckRouteSource();
  const provider = source("components/application/AppProvider.tsx");
  const prompt = source("components/application/AccountAccessModal.tsx");
  assert.match(decks, /promptAccount\("deck-saved"\)/);
  assert.match(provider, /setAccountPrompt\("match-complete"\)/);
  assert.match(prompt, /publish-deck/);
  assert.match(prompt, /Dismiss account prompt/);
  assert.match(prompt, /Deck saved on this device/);
  assert.match(prompt, /Match complete/);
});

test("legacy password recovery remains available for accounts without verified email", () => {
  const modal = source("components/application/AccountAccessModal.tsx");
  const route = source("app/api/auth/route.ts");
  const schema = source("db/schema.ts");
  assert.match(modal, /Forgot password\?/);
  assert.match(modal, /generateRecoveryCode/);
  assert.match(modal, /recover-password/);
  assert.match(route, /recovery_code_hash/);
  assert.match(route, /createPasswordRecord\(recoveryCode\)/);
  assert.match(route, /recoveryCodeMatches/);
  assert.match(route, /DELETE FROM sessions WHERE user_id/);
  assert.match(schema, /recoveryCodeHash/);
  assert.equal(existsSync("drizzle/0004_account_recovery.sql"), true);
});

test("ordinary login does not alter recovery codes and legacy replacement remains available", () => {
  const modal = source("components/application/AccountAccessModal.tsx");
  const controller = source("components/application/GuestExperienceController.tsx");
  const route = source("app/api/auth/route.ts");
  const settings = source("components/application/SettingsAccount.tsx");
  const loginHandler = route.split('if (action === "login")')[1].split('if (action === "request-password-reset")')[0];

  assert.ok(loginHandler);
  assert.doesNotMatch(loginHandler, /recovery_code_hash|body\.recoveryCode/);
  assert.doesNotMatch(modal, /view==="signup"\?generateRecoveryCode\(\):""/);
  assert.match(modal, /EmailRecoveryPanel/);
  assert.match(route, /issueEmailChallenge\(db, id, email, "verify-email"\)/);
  assert.match(controller, /readPendingRecoveryCode/);
  assert.match(settings, /action: "replace-recovery-code"/);
  assert.match(settings, /currentPassword: recoveryPassword/);
  assert.match(settings, /Save your new recovery code/);
  assert.match(route, /if \(action === "replace-recovery-code"\)/);
  const replaceHandler = route.split('if (action === "replace-recovery-code")')[1].split('if (action === "change-password")')[0];
  assert.match(replaceHandler, /verifyPassword\(currentPassword, row\)/);
  assert.match(replaceHandler, /UPDATE users SET recovery_code_hash/);
  assert.doesNotMatch(replaceHandler, /password_hash =/);
});

test("recovery codes use 20 cryptographically random base32 characters", () => {
  const codes = Array.from({ length: 8 }, () => generateRecoveryCode());
  for (const code of codes) {
    assert.match(code, /^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){4}$/);
  }
  assert.equal(new Set(codes).size, codes.length);
});

test("signed-in routes block instead of falling back to guest data", () => {
  const shell = source("components/application/AppShell.tsx");
  assert.match(shell, /authUser && !accountDataReady/);
  assert.match(shell, /Account data unavailable/);
  assert.match(shell, /Your guest data remains separate/);
  assert.match(shell, /retryCloudLoad/);
});