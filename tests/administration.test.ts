import { deckRouteSource } from "./route-source";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { addDefaultDeckCopies } from "../lib/default-decks";
import {
  BAKUGAN,
  CARDS,
  STARTER_DECKS,
  applyBakuganRollingOverrides,
  defaultBakuganRollingProperties,
  makePlayer,
} from "../lib/data";
import { normalizeBakuganRollingEdit } from "../lib/administration-server";
import { createMatch } from "../lib/game";
import { captureReplayGenesis, expandReplayGenesis } from "../lib/engine/replay-codec";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("administrator identity and authorization are server owned", async () => {
  const [accounts, auth, adminApi, page] = await Promise.all([
    read("lib/account-server.ts"),
    read("app/api/auth/route.ts"),
    read("app/api/admin/route.ts"),
    read("app/(workspace)/admin/page.tsx"),
  ]);
  assert.match(accounts, /BOOTSTRAP_ADMIN_USER_ID/);
  assert.doesNotMatch(accounts, /BOOTSTRAP_ADMIN_EMAIL|uncover250@gmail\.com/);
  assert.match(accounts, /user\.id === bootstrapAdministratorId/);
  assert.match(accounts, /requireAdministrator/);
  assert.match(accounts, /account_roles/);
  assert.match(accounts, /account_bans/);
  assert.match(auth, /This account has been banned/);
  assert.match(adminApi, /await requireAdministrator\(request\)/);
  assert.match(page, /roles\.includes\("administrator"\)/);
  assert.match(page, /redirect\("\/"\)/);
});

test("profile menu exposes Administrator only for administrator roles", async () => {
  const [shell, provider] = await Promise.all([
    read("components/application/ProfileMenu.tsx"),
    read("components/application/AppProvider.tsx"),
  ]);
  assert.match(shell, /authUser\?\.roles\?\.includes\("administrator"\)/);
  assert.match(shell, /href="\/admin"/);
  assert.match(shell, /administrator&&<MenuLink href="\/admin" label="Administration"/);
  assert.match(provider, /first === "admin"/);
  assert.match(provider, /if \(first === "admin"\) return "admin"/);
});

test("administrator navigation exposes the seven Control Center destinations",async()=>{
 const screen=await read("components/routes/AdminScreen.tsx");
 const directory=await read("components/routes/AdminScreen.module.css");
 for(const label of ["Inbox","Decks","Ranked","Brawlers","Music","Testing","Audit"])assert.ok(screen.includes('label:"'+label+'"'));
 assert.match(screen,/Manage Account/);
 assert.match(directory,/repeat\(7,minmax\(0,1fr\)\)/);
});

test("managed Training draws from enabled legal administrator decks", async () => {
  const preparation = await read("lib/lobby-preparation-server.ts");
  assert.match(preparation, /listAiDecks\(database\)/);
  assert.match(preparation, /enabled&&!deckProblem\(deck,configuration,ruleset\)/);
  assert.match(preparation, /preferredAiDeckCandidates\(remaining,configuration.meta\)/);
});

test("Training selection filters disabled and illegal decks before choosing", async () => {
  const server = await read("lib/administration-server.ts");
  const selection = server.slice(server.indexOf("function selectEnabledLegalAiDeck"),server.indexOf("function addAiDeck"));
  assert.match(selection, /enabled/);
  assert.match(selection, /validateDeck/);
  assert.match(selection, /return null/);
});

test("card edits are persisted as overrides and applied to client and authoritative matches", async () => {
  const [server, data, facade, publicApi, provider, game] = await Promise.all([
    read("lib/administration-server.ts"),
    read("lib/data-runtime.ts"),
    read("lib/data.ts"),
    read("app/api/card-overrides/route.ts"),
    read("components/application/AppProvider.tsx"),
    read("lib/lobby-prepared-start.ts"),
  ]);
  assert.match(server, /normalizeCardEdit/);
  assert.match(server, /upsertResource\(db, "card"/);
  assert.match(facade, /export \* from ["']\.\/data-runtime["']/);
  assert.match(data, /applyCardOverrides/);
  assert.match(data, /for \(const card of published\)/);
  assert.match(data, /card\.publication/);
  assert.match(data, /safeLiveCardPatch\(override\.card\)/);
  assert.match(publicApi, /loadCardOverrides/);
  assert.match(provider, /bbp-card-overrides-updated/);
  assert.match(game, /applyDatabaseCardOverrides/);
});

test("user management supports roles, entity-backed scoped resets, bans, and deletion", async () => {
  const [api, accountData] = await Promise.all([
    read("app/api/admin/route.ts"),
    read("lib/account-data-server.ts"),
  ]);
  for (const action of [
    "set-role",
    "reset-user-data",
    "ban-user",
    "unban-user",
    "delete-user",
  ]) assert.match(api, new RegExp(`action === "${action}"`));
  for (const scope of ["decks", "history", "settings", "profile", "achievements", "all"]) {
    assert.match(api, new RegExp(`"${scope}"`));
  }
  assert.match(api, /bootstrap administrator account is protected/i);
  assert.match(api, /await resetAccountData/);
  assert.match(api, /await deleteAccountData/);
  assert.match(accountData, /DELETE FROM user_data_entities/);
  assert.match(accountData, /DELETE FROM user_match_history/);
  assert.match(api, /DELETE FROM sessions WHERE user_id/);
});

test("achievement resets are scoped to profile evidence and retain account data", async () => {
  const [screen, api, accountData] = await Promise.all([
    read("components/routes/AdminScreen.tsx"),
    read("app/api/admin/route.ts"),
    read("lib/account-data-server.ts"),
  ]);
  assert.match(screen, /<option value="achievements">Achievements<\/option>/);
  assert.match(api, /"achievements"\]\.includes\(scope\)/);
  const start = accountData.indexOf('if (scope === "achievements")');
  const end = accountData.indexOf('const type: UserDataEntityType', start);
  const reset = accountData.slice(start, end);
  for (const field of ["achievementCompletions", "achievementProgress", "achievementResetAt", "showcaseAchievementIds"]) {
    assert.ok(reset.includes(field));
  }
  assert.ok(reset.includes("...previous"));
  assert.ok(reset.includes("bumpResetVersion"));
  assert.ok(!reset.includes("DELETE FROM user_match_history"));
  assert.ok(!reset.includes("DELETE FROM user_data_entities"));
});

test("protected administrator account can reset data without losing its role or account protections", async () => {
  const [screen, api, data, syncApi, provider] = await Promise.all([
    read("components/routes/AdminScreen.tsx"),
    read("app/api/admin/route.ts"),
    read("lib/account-data-server.ts"),
    read("app/api/user-data/route.ts"),
    read("components/application/AppProvider.tsx"),
  ]);
  const reset = api.slice(api.indexOf('if (action === "reset-user-data")'), api.indexOf('if (action === "ban-user")'));
  assert.ok(reset.includes("await userById(db, userId)"));
  assert.ok(!reset.includes("assertMutableUser"));
  assert.ok(api.includes("protected:protectedAccount"));
  assert.ok(reset.includes("Only the bootstrap administrator can reset its own data."));
  for (const action of ["set-role", "ban-user", "unban-user", "delete-user"]) {
    const beginning = api.indexOf(`if (action === "${action}")`);
    assert.ok(beginning >= 0 && api.slice(beginning, beginning + 350).includes("assertMutableUser"));
  }
  assert.ok(screen.includes("selected.protected"));
  assert.ok(!screen.includes('defaultValue="" disabled={protectedUser}'));
  assert.ok(screen.includes("selected.protected&&selected.id!==authUser?.id"));
  assert.ok(screen.includes("removeAccountCache(localStorage, authUser.id)"));
  assert.ok(screen.includes("markAccountResetReload(localStorage, authUser.id"));
  assert.ok(screen.includes("completedMatchKey(savedMatch)"));
  assert.ok(screen.includes("window.location.reload()"));
  assert.ok(data.includes("account_data_reset_versions"));
  assert.ok(data.includes("bumpResetVersion"));
  assert.ok(data.includes("resetMismatch: true"));
  assert.ok(syncApi.includes("if (result.resetMismatch)"));
  assert.ok(provider.includes("if (saved.resetMismatch)"));
  const historyApi = await read("app/api/user-data/history/route.ts");
  const historySync = await read("components/application/AccountHistorySync.tsx");
  assert.ok(historyApi.includes("getAccountResetVersion"));
  assert.ok(historyApi.includes("input.resetVersion !== resetVersion"));
  assert.ok(historySync.includes("resetVersion: resetVersion.current"));
});

test("administrators can edit and delete any public deck from its View screen", async () => {
  const [decks, publicApi, server, builderPage] = await Promise.all([
    deckRouteSource(),
    read("app/api/public-decks/route.ts"),
    read("lib/administration-server.ts"),
    read("app/(workspace)/builder/[id]/page.tsx"),
  ]);
  assert.match(decks, /Edit as Administrator/);
  assert.match(decks, /Remove Public Listing/);
  assert.match(decks, /admin-public:/);
  assert.match(decks, /action: adminPublicId \? "public-update"/);
  assert.match(publicApi, /listManagedPublicDecks/);
  assert.match(server, /deletePublicDeck/);
  assert.match(server, /updatePublicDeck/);
  assert.match(server, /FROM user_data_entities/);
  assert.match(server, /entity_type = 'deck'/);
  assert.doesNotMatch(server, /FROM user_data\b/);
  assert.match(server, /UPDATE user_data_entities SET revision = revision \+ 1/);
  assert.doesNotMatch(decks, /return \[\.\.\.remote, \.\.\.fallback\]/);
  assert.match(decks, /status: "online"/);
  assert.match(decks, /decks: result\.decks/);
  assert.match(decks, /status: "offline"/);
  assert.doesNotMatch(decks, /BUNDLED_OFFLINE_PUBLIC_DECKS/);
  assert.doesNotMatch(decks, /\}, \[fallback\]\);/);
  assert.match(builderPage, /decodedId\.startsWith\("admin-"\)/);
});

test("default deck templates are separate from the public catalogue",async()=>{
 const [server,api,defaults,screen]=await Promise.all([read("lib/administration-server.ts"),read("app/api/public-decks/route.ts"),read("app/api/default-decks/route.ts"),read("components/routes/AdminDeckLibrary.tsx")]);
 assert.match(server,/listDefaultDecks/);assert.match(defaults,/availableDefaultDecks/);
 assert.doesNotMatch(api,/offlineFallbackDecks|listDefaultDecks/);assert.match(screen,/Default Decks/);assert.match(screen,/AI Decks/);
});
test("onboarding makes independent private default deck copies and avoids duplicate templates",()=>{
 const source={...STARTER_DECKS[0],id:"template"};
 const copies=addDefaultDeckCopies([], [source], ()=>"copy-id","2026-12-01T00:00:00.000Z");
 assert.equal(copies.length,1);assert.equal(copies[0].id,"copy-id");assert.equal(copies[0].sourceDeckId,"template");assert.equal(copies[0].visibility,"Private");
 assert.notEqual(copies[0].cardIds,source.cardIds);assert.deepEqual(copies[0].cardIds,source.cardIds);
 assert.equal(addDefaultDeckCopies(copies,[source]).length,1);
});

test("Bakugan rolling overrides validate Character identity and integer percentages", () => {
  const catalogId = BAKUGAN[0].id;
  const valid = { catalogId, rollAccuracy: 76, doubleCoreChance: 21 };
  assert.deepEqual(normalizeBakuganRollingEdit(valid), valid);
  assert.deepEqual(normalizeBakuganRollingEdit({ ...valid, rollAccuracy: 0, doubleCoreChance: 100 }), {
    ...valid, rollAccuracy: 0, doubleCoreChance: 100,
  });
  const actionCard = CARDS.find((card) => card.type === "Action");
  assert.ok(actionCard);
  assert.throws(() => normalizeBakuganRollingEdit({ ...valid, catalogId: actionCard.catalogId }), /playable Bakugan/i);
  for (const badValue of [-1, 101, 33.5, "85", null, Number.NaN]) {
    assert.throws(() => normalizeBakuganRollingEdit({ ...valid, rollAccuracy: badValue }), /rollAccuracy/);
    assert.throws(() => normalizeBakuganRollingEdit({ ...valid, doubleCoreChance: badValue }), /doubleCoreChance/);
  }
});

test("Bakugan rolling overrides apply to new match copies and reset without changing old copies", () => {
  const catalogId = STARTER_DECKS[0].bakuganIds[0];
  const defaults = defaultBakuganRollingProperties(catalogId);
  assert.ok(defaults);
  try {
    applyBakuganRollingOverrides([{ catalogId, rollAccuracy: 63, doubleCoreChance: 27 }]);
    assert.equal(BAKUGAN.find((bakugan) => bakugan.id === catalogId)?.rollAccuracy, 63);
    const existing = makePlayer("rolling-test", "Rolling tester", STARTER_DECKS[0]);
    const instance = existing.bakugan.find((bakugan) => bakugan.character.catalogId === catalogId);
    assert.ok(instance);
    assert.equal(instance.rollAccuracy, 63);
    assert.equal(instance.doubleCoreChance, 27);
    applyBakuganRollingOverrides([]);
    assert.equal(BAKUGAN.find((bakugan) => bakugan.id === catalogId)?.rollAccuracy, defaults.rollAccuracy);
    assert.equal(BAKUGAN.find((bakugan) => bakugan.id === catalogId)?.doubleCoreChance, defaults.doubleCoreChance);
    assert.equal(instance.rollAccuracy, 63);
    assert.equal(instance.doubleCoreChance, 27);
  } finally {
    applyBakuganRollingOverrides([]);
  }
});

test("Administrator rolling editor, APIs, and Training AI share the persisted configuration", async () => {
  const [editor, server, adminApi, publicApi, provider, game] = await Promise.all([
    read("components/routes/AdministratorCardManagement.tsx"),
    read("lib/administration-server.ts"),
    read("app/api/admin/route.ts"),
    read("app/api/card-overrides/route.ts"),
    read("components/application/AppProvider.tsx"),
    read("lib/lobby-prepared-start.ts"),
  ]);
  assert.match(editor, /card\.type === "Character" && rolling/);
  assert.match(editor, /Rolling properties/i);
  assert.match(editor, /Restore rolling defaults/i);
  assert.match(server, /BAKUGAN_ROLL_RESOURCE_TYPE = "bakugan-roll"/);
  assert.match(server, /applyBakuganRollingOverrides\(rolling\)/);
  assert.match(adminApi, /action === "bakugan-roll-save"/);
  assert.match(adminApi, /action === "bakugan-roll-reset"/);
  assert.match(publicApi, /rollingOverrides/);
  assert.match(provider, /applyBakuganRollingOverrides\(rollingOverrides\)/);
  assert.match(game, /applyDatabaseCardOverrides/);
});

test("Replay genesis preserves configured roll values and decodes legacy defaults", () => {
  const catalogId = STARTER_DECKS[0].bakuganIds[0];
  const defaults = defaultBakuganRollingProperties(catalogId);
  assert.ok(defaults);
  try {
    applyBakuganRollingOverrides([{ catalogId, rollAccuracy: 47, doubleCoreChance: 29 }]);
    const match = createMatch("ROLL-REPLAY-TEST", "bo1", [
      makePlayer("replay-a", "Replay A", STARTER_DECKS[0]),
      makePlayer("replay-b", "Replay B", STARTER_DECKS[1]),
    ]);
    const genesis = captureReplayGenesis(match);
    const compact = genesis.players[0].b.find((bakugan) => bakugan.c === catalogId);
    assert.ok(compact);
    assert.equal(compact.ra, 47);
    assert.equal(compact.dc, 29);
    applyBakuganRollingOverrides([{ catalogId, rollAccuracy: 80, doubleCoreChance: 8 }]);
    const restored = expandReplayGenesis(genesis);
    const bakugan = restored.players[0].bakugan.find((item) => item.character.catalogId === catalogId);
    assert.ok(bakugan);
    assert.equal(bakugan.rollAccuracy, 47);
    assert.equal(bakugan.doubleCoreChance, 29);
    const legacy = {
      ...genesis,
      players: genesis.players.map((player) => ({
        ...player,
        b: player.b.map((value) => { const historic = { ...value }; delete historic.ra; delete historic.dc; return historic; }),
      })),
    };
    const historicBakugan = expandReplayGenesis(legacy).players[0].bakugan.find((item) => item.character.catalogId === catalogId);
    assert.ok(historicBakugan);
    assert.equal(historicBakugan.rollAccuracy, defaults.rollAccuracy);
    assert.equal(historicBakugan.doubleCoreChance, defaults.doubleCoreChance);
  } finally {
    applyBakuganRollingOverrides([]);
  }
});


test("card editing is contextual and Ranked reuses the Compendium gallery",async()=>{
 const [compendium,editor,ranked,modal]=await Promise.all([read("components/routes/CompendiumScreen.tsx"),read("components/routes/AdministratorCardManagement.tsx"),read("components/routes/RankedRestrictionGallery.tsx"),read("components/routes/AdminModal.tsx")]);
 assert.match(compendium,/AdminCardEditor/);assert.match(editor,/label:"Properties"/);assert.match(editor,/label:"Effect"/);assert.match(editor,/PrintedTextEditor/);assert.match(editor,/label:"Rules"/);assert.doesNotMatch(editor,/Card record \(JSON\)/);assert.doesNotMatch(editor,/administrator-panel-ranked/);
 assert.match(ranked,/CardsGallery/);assert.match(ranked,/CompendiumPagination/);assert.match(modal,/showModal/);
});

test("Ranked administration uses the shared catalogue inspector and a compact responsive directory",async()=>{
 const [screen,css,gallery]=await Promise.all([
  read("components/routes/AdminScreen.tsx"),
  read("components/routes/AdminScreen.module.css"),
  read("components/routes/RankedRestrictionGallery.tsx"),
 ]);
 for(const tab of ["Ruleset","History","Activity"])assert.ok(screen.includes('"'+tab+'"'));
 for(const label of ["Ranked Meta","Main Deck size","Default card copy limit","Restricted Cards"])assert.ok((screen+gallery).includes(label),label);
 assert.match(screen,/draftMatchesActive/);
 assert.match(screen,/Unsaved changes/);
 assert.match(screen,/Saved draft/);
 assert.match(screen,/rankedHistorySummary/);
 assert.match(screen,/rankedActivityRows/);
 assert.match(screen,/view==="Activity"&&state\.data/);
 assert.doesNotMatch(screen,/tone="warning">REVIEW/);
 assert.match(gallery,/<CardInspector/);
 assert.match(gallery,/onManageRestriction/);
 assert.match(gallery,/<CardsGallery/);
 assert.match(gallery,/<FilterControls/);
 assert.match(gallery,/<CompendiumPagination/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/\.rankedActivityItem/);
 assert.match(css,/\.restrictionStatus\[data-banned="true"\]/);
});
