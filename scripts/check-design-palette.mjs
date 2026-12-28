/**
 * Guard the design system against hard-coded hex colours reappearing in
 * shared homepage components. Artwork, faction illustrations and special
 * gameplay effects are intentionally outside this UI palette check.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = path => readFileSync(join(root, path), "utf8");
const source = read("app/design-system.css") + "\n" + read("app/site-motion.css");
const definitions = new Set(
  [...source.matchAll(/(--bb-[a-z0-9-]+)\s*:/gi)].map(match => match[1]),
);
const targets = [
  "components/routes/HomeScreen.module.css",
  "components/routes/CollectionScreen.module.css",
  "components/routes/CollectionCounters.module.css",
  "components/routes/ProfileScreen.module.css",
  "components/routes/LeaderboardScreen.module.css",
  "components/routes/ManagedSeriesResult.module.css",
  "components/routes/AdministratorCardManagement.module.css",
  "components/card-editor/RuleFields.module.css",
  "components/routes/MusicAdmin.module.css",
  "components/routes/CompendiumScreen.module.css",
  "components/testing/TestDiagnosticsPanel.module.css",
  "components/testing/TestingLauncher.module.css",
  "components/testing/ScenarioEditor.module.css",
  "components/testing/TestExecution.module.css",
  "components/testing/TestStateEditor.module.css",
  "components/testing/TestingWorkspace.module.css",
  "components/profile/PlayerPreview.module.css",
  "components/routes/AchievementsScreen.module.css",
  "components/routes/MatchRecordsScreen.module.css",
  "components/replay/ReplayTheatre.module.css",
  "components/routes/MatchCreationScreen.module.css",
  "components/application/SiteNavigation.module.css",
  "components/routes/DeckGalleryCard.module.css",
  "components/routes/ManagedLobby.module.css",
  "components/application/LobbyChatPanel.module.css",
  "components/routes/BattleActivityPanel.module.css",
  "components/social/SocialProvider.module.css",
  "components/social/PresenceIndicator.module.css",
  "components/application/ProfileMenu.module.css",
  "components/application/SettingsMenu.module.css",
  "components/application/FeedbackReportsDialog.module.css",
  "components/application/AccountAccessModal.module.css",
  "components/application/StateLayout.module.css",
  "components/application/LoadingIndicator.module.css",
  "components/application/SystemState.module.css",
  "components/application/ConfirmationDialog.module.css",
  "components/gameplay/GameMenuHud.module.css",
  "components/gameplay/CardZoneBrowser.module.css",
  "components/gameplay/MatchEndWindow.module.css",
  "components/gameplay/BrawlScoreboard.module.css",
  "components/gameplay/BatchPresentation.module.css",
  "components/social/MatchResultSocial.module.css",
];
const errors = [];
const primitives = read("components/design-system/primitives.tsx");
if (primitives.includes("primitives.module.css") || !primitives.includes('"bb-button"') || !primitives.includes('"bb-form-field"') || !primitives.includes('"bb-status"')) errors.push("Shared React primitives must use the canonical redesign controls.");
for (const target of targets) {
  const css = read(target);
  const literals = [...css.matchAll(/#[0-9a-f]{3,8}\b/gi)];
  if (literals.length) errors.push(`${target}: ${literals.length} hard-coded hex colours`);
  for (const [, token] of css.matchAll(/var\((--bb-[a-z0-9-]+)/gi)) {
    if (!definitions.has(token)) errors.push(`${target}: undefined ${token}`);
  }
}
if (!read("app/layout.tsx").includes('import "./design-system.css"')) {
  errors.push("app/layout.tsx does not import the shared design system");
}
if (errors.length) {
  console.error("Palette regression check failed:\n" + errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Palette check passed: ${targets.length} UI stylesheets use defined shared tokens.`);
}
