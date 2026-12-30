import { deckRouteSource } from "./route-source";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { STARTER_DECKS, deckLeadCard } from "../lib/data";
import { achievementsFor } from "../lib/achievements";

const source = (path: string) => readFileSync(path, "utf8");

test("the primary shell uses the approved four destinations and profile menu", () => {
  const shell=source("components/application/AppShell.tsx");
  const nav=source("components/application/SiteNavigation.tsx");
  const menu=source("components/application/ProfileMenu.tsx");
  const destinations=nav.slice(nav.indexOf("export const PRIMARY_DESTINATIONS"),nav.indexOf("export function navigationDestination"));
  assert.deepEqual([...destinations.matchAll(/label: "([A-Z]+)"/g)].map(match=>match[1]),["HOME","PLAY","DECKS","COMPENDIUM"]);
  assert.match(nav, /<Destinations mobile/);
  assert.match(nav, /aria-current=\{active === href \? "page" : undefined\}/);
  assert.match(nav, /aria-label="Open profile menu"/);
  assert.match(nav, /aria-controls="site-profile-menu"/);
  assert.match(nav, /<ProfileMenu open=/);
  for(const label of ["View Profile","Achievements","Match Records","Settings","Collection","Sign Out","Feedback & Reports"]) assert.ok(menu.includes(label));
  assert.match(menu,/id="site-profile-menu"/);
  assert.match(menu,/dialog\.showModal\(\)/);
  assert.match(shell,/<SiteNavigation onLogout=/);
  assert.doesNotMatch(shell+nav,/sync-dot|sync-icon|syncIndicator|deriveSyncIndicator/);
  assert.match(source("components/profile/BrawlerProfileView.tsx"),/href="\/leaderboard"/);
});

test("history is routed through profile and public deck browsing has dedicated routes", () => {
  assert.equal(existsSync("app/(workspace)/profile/[[...segments]]/page.tsx"), true);
  assert.equal(existsSync("app/(workspace)/decks/public/page.tsx"), true);
  assert.equal(existsSync("app/(workspace)/decks/public/[id]/page.tsx"), true);
  assert.equal(existsSync("app/(workspace)/history/[[...segments]]/page.tsx"), false);
});

test("every starter template resolves a lead card contained in the deck", () => {
  for (const deck of STARTER_DECKS) {
    const lead = deckLeadCard(deck);
    assert.ok(lead, `${deck.name} should resolve a Lead card`);
    assert.ok(deck.cardIds.includes(lead!.catalogId), `${deck.name}'s Lead card should be in its Main Deck`);
  }
});

test("raw Training history does not bypass per-achievement Training credit rules", () => {
  const achievements = achievementsFor(STARTER_DECKS, [
    { result: "Victor", mode: "training" },
    { result: "Defeat", mode: "online" },
  ]);
  assert.ok(achievements.some((achievement) => achievement.id === "first-win" && !achievement.unlocked));
  assert.equal(achievements.some((achievement) => achievement.id === "training-day"), false);
  assert.ok(achievements.some((achievement) => achievement.id === "online" && achievement.unlocked));
});

test("Home uses the current Dragonoid hero and shared dashboard", () => {
  const dashboard=source("components/routes/HomeScreen.tsx");
  const css=source("components/routes/HomeScreen.module.css");
  assert.match(dashboard,/aria-labelledby="battle-planet-title"/);
  assert.match(dashboard,/dragonoid-hero-art\.webp/);
  assert.match(dashboard,/Start a New Game/);
  assert.match(dashboard,/Build and Manage Decks/);
  assert.match(dashboard,/id="home-achievements-title"/);
  assert.match(dashboard,/id="home-featured-title"/);
  assert.match(dashboard,/<DeckGalleryBody/);
  assert.match(dashboard,/<BattleActivityPanel/);
  assert.match(dashboard,/<AchievementCategoryIcon/);
  assert.match(dashboard,/achievementsForProfile\(decks, history, lifetimeStats, profile\)/);
  assert.match(css,/grid-template-columns:minmax\(0,42fr\) minmax\(0,58fr\)/);
  assert.match(css,/@media\(max-width:980px\)\{\.dashboard\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.equal(existsSync("public/assets/backgrounds/home/dragonoid-hero-art.webp"),true);
  assert.doesNotMatch(dashboard,/data:image\/avif;base64|loadTextParts|HeroSpeedLines/);
});

test("secondary routes use shared primitives and route-owned CSS Modules", () => {
  const primitives = source("components/design-system/primitives.tsx");
  const layout = source("app/layout.tsx");
  for (const primitive of ["Surface", "ActionButton", "StatusChip", "Tabs", "Field"]) {
    assert.match(primitives, new RegExp(`export function ${primitive}`));
  }
  for (const route of ["DeckRoutes", "MatchCreationScreen", "CompendiumScreen"]) {
    assert.equal(existsSync(`components/routes/${route}.module.css`), true);
    assert.match(route === "DeckRoutes" ? deckRouteSource() : source(`components/routes/${route}.tsx`), new RegExp(`import styles from ["']\\.\\/${route}\\.module\\.css["']`));
  }
  assert.match(layout, /import "\.\/design-system\.css"/);
  assert.match(source("app/design-system.css"), /--bb-font-display:/);
  assert.match(source("app/design-system.css"), /--bb-font-content:/);
  assert.match(source("app/design-system.css"), /--bb-radius: 0px/);
});

test("large secondary-route card scans use lossless full assets", () => {
  const play = source("components/routes/LobbyDeckPicker.tsx");
  const compendium = source("components/routes/CardsGallery.tsx");
  const responsiveCardImage = source("components/cards/ResponsiveCardImage.tsx");
  const gameplayCardImage = source("components/gameplay/ResponsiveCardImage.tsx");
  const originalImage = source("components/media/OriginalImage.tsx");
  assert.match(play, /<DeckPreview deck=\{artwork\}/);
  const preview=source("components/routes/DeckGalleryCard.tsx");
  assert.match(preview, /cardArtSource\(featured, "full"\)/);
  assert.match(preview, /cardArtSource\(preferredCardPrinting\(character\.character, deck\.printingPreferences\), "full"\)/);
  assert.match(compendium, /ResponsiveCardImage/);
  assert.match(responsiveCardImage, /const full = cardArtSource\(card,\s*"full"\)/);
  assert.match(responsiveCardImage, /<CardArt/);
  assert.match(responsiveCardImage, /presentation="readable"/);
  assert.match(responsiveCardImage, /cardArtSource\(card,\s*"thumbnail"\)/);
  assert.doesNotMatch(responsiveCardImage, /srcSet=\{/);
  assert.match(gameplayCardImage, /<CardArt/);
  assert.match(gameplayCardImage, /presentation=\{presentation\}/);
  assert.doesNotMatch(gameplayCardImage, /optimizedCardSource|responsiveCardSourceSet/);
  assert.match(originalImage, /<Image[\s\S]*unoptimized/);
  assert.match(originalImage, /lossless fallback/);
  const detail=source("components/routes/DeckDetailPresentation.tsx");
  assert.match(detail, /<ResponsiveCardImage card=\{displayed\} presentation="tile"/);
  assert.match(detail, /<ResponsiveCardImage card=\{card\} presentation="tile"/);
});

test("shared primitives expose stable visual-regression selectors", () => {
  const primitives = source("components/design-system/primitives.tsx");
  for (const selector of [
    "surface",
    "action-button",
    "status-chip",
    "tabs",
    "field",
  ]) {
    assert.match(primitives, new RegExp(`data-ui="${selector}"`));
  }
  // The actual gallery owns this selector after CardGrid was retired.
  assert.match(source("components/routes/CardsGallery.tsx"), /<OrderedList data-ui="card-grid"/);
});

test("legacy global rules no longer neutralize migrated route primitives", () => {
  const consistency = source("app/design-system.css");
  const legacy = source("app/design-system.css");
  assert.doesNotMatch(consistency, /\.main-stage \.panel/);
  for (const selector of [
    "play-setup-main",
    "play-confirmation",
    "overhaul-toolbar",
    "import-drawer",
    "rules-contents",
    "rule-article",
    "ruling-submission-modal",
    "compendium-filters",
  ]) {
    assert.doesNotMatch(consistency, new RegExp(`\\.${selector}[,\\n)]`));
  }
  assert.doesNotMatch(
    legacy,
    /\.compendium-filters\{[^}]*?(?:clip-path:none|border-radius:[1-9])/,
  );
  for (const selector of [
    String.raw`\.play-setup-main,\.play-confirmation`,
    String.raw`\.overhaul-toolbar`,
    String.raw`\.import-drawer`,
    String.raw`\.overhaul-deck-card`,
    String.raw`\.deck-card-main`,
    String.raw`\.public-deck-card`,
    String.raw`\.public-deck-lead`,
    String.raw`\.deck-detail-lead`,
    String.raw`\.deck-detail-v2 \.panel`,
    String.raw`\.deck-team-strip>div`,
    String.raw`\.overhaul-builder \.deck-validation-summary\.compact`,
    String.raw`\.reference-card\.compact`,
  ]) {
    assert.doesNotMatch(
      legacy,
      new RegExp(`${selector}\\{[^}]*(?:clip-path:none|border-radius:[1-9])`),
    );
  }
});

test("deck names, metadata, and visual coverage retain their stabilization contracts", () => {
  const decks = source("components/routes/DeckGalleryCard.module.css");
  const visualConfig = source("playwright.visual.config.ts");
  const visualSuite = source("tests/visual/foundation.spec.ts");
  assert.match(decks, /\.name\{[^}]*text-overflow:ellipsis;white-space:nowrap/);
  assert.match(decks, /-webkit-line-clamp:3/);
  assert.match(decks, /overflow-wrap:\s*anywhere/);
  assert.match(source("app/design-system.css"), /--bb-font-content:/);
  for (const width of [390, 768, 1440, 1920]) {
    assert.match(visualConfig, new RegExp(`width: ${width}`));
  }
  for (const route of [
    "/decks",
    "/decks/public",
    "/builder/deck-pyrus",
    "/play",
    "/compendium",
    "/compendium/rules",
    "/profile",
    "/profile/records",
  ]) {
    assert.match(visualSuite, new RegExp(route.replaceAll("/", "\\/")));
  }
  assert.match(visualSuite, /metadata must remain at least 12px/);
  assert.match(visualSuite, /full scans must not be enlarged beyond source width/);
  assert.match(source("tests/visual/settings-menu.spec.ts"), /Settings/);
  assert.match(visualSuite, /ready\[route.name\]/);
  assert.match(visualSuite, /expect\(skip\).toBeFocused/);
  assert.match(visualSuite, /toHaveCSS\("outline-style",\s*"solid"\)/);
});
