import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { OFFICIAL_RULEBOOK } from "../lib/official-rulebook";
import { SYMBOL_ENTRIES } from "../lib/reference";
import {
  filterGlossary, GLOSSARY_TERMS, GLOSSARY_SECTIONS, glossaryRuleHref, PRINTED_ICON_RULES,
} from "../lib/glossary";

const read = (path: string) => readFileSync(path, "utf8");

function ruleExists(id: string): boolean {
  let node = OFFICIAL_RULEBOOK[Number(id.split(".")[0]) - 1];
  if (!node) return false;
  for (const part of id.split(".").slice(1)) {
    node = node.children[Number(part) - 1];
    if (!node) return false;
  }
  return true;
}

test("official Battle Planet rulebook retains all nine numbered chapters", () => {
  assert.equal(OFFICIAL_RULEBOOK.length, 9);
  assert.deepEqual(OFFICIAL_RULEBOOK.map(chapter => chapter.text), [
    "Game Concepts", "Parts of a Card", "Card Types", "Zones", "Turn Structure",
    "Playing Cards, Abilities, and Effects", "Additional Rules", "Multiplayer Rules", "Cardless Rules (basic game)",
  ]);
  assert.equal(OFFICIAL_RULEBOOK[4].children[11].text, "Team Attack");
});

test("all 94 Glossary entries have definitions and working Rules anchors", () => {
  assert.equal(GLOSSARY_TERMS.length, 94);
  assert.equal(GLOSSARY_SECTIONS.length, 9);
  const keys = new Set<string>();
  for (const term of GLOSSARY_TERMS) {
    assert.ok(term.description.trim(), "Missing definition: " + term.title);
    assert.ok(ruleExists(term.rule), "Broken Rules link: " + term.title + " (" + term.rule + ")");
    assert.ok(!keys.has(term.key), "Duplicate Glossary anchor: " + term.key);
    keys.add(term.key);
    assert.match(glossaryRuleHref(term.rule), /^\/compendium\/rules#(?:section|rule)-\d+(?:\.\d+)+$/);
  }
  assert.ok(GLOSSARY_SECTIONS.includes("Fundamentals"));
  assert.ok(GLOSSARY_SECTIONS.includes("Keywords & Tag-Words"));
});

test("all 26 Printed Icons retain original artwork and Rules destinations", () => {
  assert.equal(SYMBOL_ENTRIES.length, 26);
  assert.equal(Object.keys(PRINTED_ICON_RULES).length, SYMBOL_ENTRIES.length);
  for (const symbol of SYMBOL_ENTRIES) {
    assert.ok(symbol.description.trim(), "Missing icon definition: " + symbol.name);
    assert.ok(symbol.asset.startsWith("/assets/symbols/"));
    assert.ok(existsSync("public" + symbol.asset), "Missing artwork: " + symbol.asset);
    assert.ok(ruleExists(PRINTED_ICON_RULES[symbol.token]), "Broken symbol Rules link: " + symbol.token);
  }
  assert.equal(glossaryRuleHref("7.3.1"), "/compendium/rules#rule-7.3.1");
  assert.equal(glossaryRuleHref("2.9"), "/compendium/rules#section-2.9");
});

test("global Glossary search filters symbols and terms while retaining categories", () => {
  const all = filterGlossary("");
  assert.equal(all.icons.length, SYMBOL_ENTRIES.length);
  assert.equal(all.groups.reduce((sum, group) => sum + group.items.length, 0), GLOSSARY_TERMS.length);
  const filtered = filterGlossary(" froststrike ");
  assert.ok(filtered.icons.some(icon => icon.name === "FrostStrike"));
  assert.ok(filtered.groups.flatMap(group => group.items).some(term => term.title === "FrostStrike"));
  assert.ok(filtered.groups.every(group => group.items.length > 0));
  const none = filterGlossary("glossary_nonexistent_token_987");
  assert.equal(none.icons.length, 0);
  assert.equal(none.groups.length, 0);
});

test("Glossary uses the shared Contents panel, frameless entries, and direct Rules links", () => {
  const view = read("components/routes/GlossaryScreen.tsx");
  const css = read("components/routes/GlossaryScreen.module.css");
  const parentCss = read("components/routes/CompendiumScreen.module.css");
  const parent = read("components/routes/CompendiumScreen.tsx");
  const toolbar = read("components/routes/CompendiumToolbar.tsx");
  assert.match(view, /<ContentsNavigation onNavigate=\{sidebarOpen \? onSidebarClose : undefined\} items=/);
  assert.match(view, /id: "glossary-icons", label: "Printed Icons"/);
  assert.match(view, /groups\.map\(\(\{ name, items \}\)/);
  assert.match(view, /<RuleLink title=\{symbol\.name\}/);
  assert.match(view, /<RuleLink rule=\{item\.rule\}/);
  assert.match(view, /<OriginalImage className=\{styles\.iconArtwork\}/);
  assert.match(parent, /<GlossaryScreen query=\{deferredSearchQuery\}/);
  assert.match(toolbar, /glossary: "Search terms…"/);
  assert.doesNotMatch(view, /role="dialog"|Details|Copy link|type="search"/);
  assert.doesNotMatch(css, /\.modal\b|\.backdrop\b|\.iconCard\b|clip-path|linear-gradient/);
  assert.doesNotMatch(parentCss, /data-rulebook-icons/);
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,165px\),1fr\)\)/);
  assert.match(css, /@media\(max-width:700px\)/);
  assert.match(css, /grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,104px\),1fr\)\)/);
  assert.match(css, /\.iconHeading h3 \{ font-size:\.79rem/);
  assert.match(css, /\.iconArtwork \{ width:28px; height:28px; \}/);
  assert.match(css, /border-bottom:1px solid var\(--bb-border\)/);
});

test("Rules view retains the anchors that Glossary links target", () => {
  const reader = read("components/routes/OfficialRulebook.tsx");
  assert.ok(reader.includes("section-"));
  assert.ok(reader.includes("rule-"));
  assert.ok(reader.includes("<ContentsNavigation onNavigate="));
  assert.ok(!reader.includes("SYMBOL_ENTRIES"));
});


test("Rules retain source anchors, searchable clauses and visible errata", () => {
  const rules = read("components/routes/OfficialRulebook.tsx");
  const parent = read("components/routes/CompendiumScreen.tsx");
  assert.match(parent, /<OfficialRulebook query=/);
  for (const feature of ["rule-", "section-", "chapter-", "Card errata", "inlineReferences"]) {
    assert.ok(rules.includes(feature), "Missing rulebook feature: " + feature);
  }
  assert.ok(rules.indexOf('id="rulebook-errata"') > rules.indexOf('id={"chapter-" + chapter.id}'));
  assert.ok(!rules.includes('id="rulebook-introduction"'));
});

test("existing Compendium toolbar remains the sole search input for reference tabs", () => {
  const parent = read("components/routes/CompendiumScreen.tsx");
  const toolbar = read("components/routes/CompendiumToolbar.tsx");
  const pages = [
    read("components/routes/GlossaryScreen.tsx"),
    read("components/routes/OfficialRulebook.tsx"),
    read("components/routes/RulingsReference.tsx"),
  ];
  assert.match(toolbar, /type="search"/);
  assert.match(parent, /<CompendiumToolbar section=/);
  for (const page of pages) assert.ok(!page.includes('type="search"'));
  for (const name of ["OfficialRulebook", "GlossaryScreen", "RulingsReference"]) {
    assert.ok(parent.includes("<" + name + " query={deferredSearchQuery}"), "Missing shared search: " + name);
  }
});

test("player-facing glossary retains gameplay keywords and all extended tag words", () => {
  const names = new Set(GLOSSARY_TERMS.map(term => term.title));
  for (const title of [
    "DoubleStrike", "ShadowStrike", "FrostStrike", "Flip (game action)",
    "Victor (game action)", "Aurelus Power", "Battle Mastery", "Boost",
    "Domination", "Empower", "Flex", "Flow", "Fury", "Inspire", "InstaBrawl",
    "Rally", "Rapid Fire", "Sacrifice", "Scrounge", "Stoke", "Sync",
    "Trifecta", "Turbo", "Underdog", "Victor",
  ]) {
    assert.ok(names.has(title), "Missing glossary term: " + title);
  }
});

test("Glossary's fixed categories and shared sidebar do not create secondary navigation", () => {
  const view = read("components/routes/GlossaryScreen.tsx");
  const sidebar = read("components/routes/ContentsNavigation.tsx");
  const frame = read("components/routes/CompendiumScreen.module.css");
  assert.ok(sidebar.includes("scrollIntoView"));
  assert.ok(sidebar.includes("history.pushState"));
  assert.ok(sidebar.includes("aria-current"));
  assert.ok(view.includes("groups.map(({ name })"));
  assert.ok(view.includes('id="glossary-icons"'));
  assert.ok(frame.includes('[id^="glossary-"]'));
  assert.ok(!view.includes("setCategory("));
  assert.ok(!view.includes("All terms"));
});


test("Printed Icon headings stay on one line and every entry has equal four-line definition space", () => {
  const view = read("components/routes/GlossaryScreen.tsx");
  const css = read("components/routes/GlossaryScreen.module.css");
  assert.ok(view.includes('symbol.name === "Damage Rating" ? "Damage" : symbol.name'));
  assert.ok(view.includes('<h3 title={symbol.name} aria-label={symbol.name}>'));
  assert.ok(view.includes('<p title={symbol.description}>'));
  assert.match(css, /\.iconHeading h3 \{[^}]*white-space:nowrap;[^}]*text-overflow:ellipsis;/);
  assert.match(css, /\.iconEntry p \{[^}]*-webkit-line-clamp:4;/);
  assert.match(css, /height:6em; max-height:6em;/);
  assert.match(css, /height:5\.6em; max-height:5\.6em;/);
  assert.match(css, /grid-auto-rows:1fr; align-items:stretch;/);
  assert.match(css, /\.iconEntry \{ height:100%; box-sizing:border-box; \}/);
  assert.match(css, /border-bottom:1px solid var\(--bb-border\)/);
});

test("mobile Contents selection closes the panel before section scrolling on every reference page", () => {
  const navigation = read("components/routes/ContentsNavigation.tsx");
  const sidebar = read("components/routes/CompendiumSidebar.tsx");
  const views = [
    read("components/routes/GlossaryScreen.tsx"),
    read("components/routes/OfficialRulebook.tsx"),
    read("components/routes/RulingsReference.tsx"),
  ];
  for (const view of views) {
    assert.match(view, /<ContentsNavigation onNavigate=\{sidebarOpen \? onSidebarClose : undefined\}/);
  }
  assert.match(navigation, /onNavigate\?\.\(\)/);
  assert.match(navigation, /if \(onNavigate\) requestAnimationFrame\(scroll\)/);
  assert.match(navigation, /data-contents-link/);
  assert.match(sidebar, /a\[href\]:not\(\[data-contents-link\]\)/);
});


test("continuous Rules reader preserves source anchors, all paragraphs, and contextual search", async () => {
  const { RULEBOOK_IDS, RULEBOOK_ERRATA, ruleAnchor, selectRulebook } = await import("../lib/rulebook-reader");
  const entire = selectRulebook("");
  assert.equal(entire.chapters.length, 9);
  assert.equal(entire.chapters.reduce((n, chapter) => n + chapter.sections.length, 0), 95);
  type TreeNode = { children: TreeNode[] };
  const descendants = (rules: TreeNode[]): number =>
    rules.reduce((sum, rule) => sum + 1 + descendants(rule.children), 0);
  assert.equal(entire.chapters.reduce((sum, chapter) => sum +
    chapter.sections.reduce((total, section) => total + descendants(section.rules), 0), 0), 333);
  assert.equal(RULEBOOK_IDS.size, 437);
  assert.equal(entire.errata.length, RULEBOOK_ERRATA.length);
  assert.equal(entire.hasResults, true);
  assert.ok(RULEBOOK_IDS.has("1.2.1.1"));
  assert.equal(ruleAnchor("1"), "#chapter-1");
  assert.equal(ruleAnchor("1.2"), "#section-1.2");
  assert.equal(ruleAnchor("1.2.1.1"), "#rule-1.2.1.1");

  const chapter = selectRulebook("Game Concepts");
  assert.equal(chapter.chapters.length, 1);
  assert.equal(chapter.chapters[0].sections.length, OFFICIAL_RULEBOOK[0].children.length);
  const section = selectRulebook("Deck Construction");
  assert.equal(section.chapters.length, 1);
  assert.deepEqual(section.chapters[0].sections.map(item => item.id), ["1.2"]);
  assert.equal(section.chapters[0].sections[0].rules.length, OFFICIAL_RULEBOOK[0].children[1].children.length);
  assert.deepEqual(selectRulebook("1.2").chapters[0].sections.map(item => item.id), ["1.2"]);

  const clause = selectRulebook("same ability text");
  assert.deepEqual(clause.chapters[0].sections.map(item => item.id), ["1.2"]);
  assert.equal(clause.chapters[0].sections[0].rules[0].id, "1.2.1");
  assert.equal(clause.chapters[0].sections[0].rules[0].children[0].id, "1.2.1.1");
  const exact = selectRulebook("1.2.1.1");
  assert.equal(exact.chapters[0].sections[0].rules[0].children[0].id, "1.2.1.1");
  const pinned = selectRulebook("nonmatching_9876", "rule-1.2.1.1");
  assert.equal(pinned.chapters[0].sections[0].rules[0].children[0].id, "1.2.1.1");

  const errata = selectRulebook("Errata");
  assert.equal(errata.chapters.length, 0);
  assert.equal(errata.errata.length, RULEBOOK_ERRATA.length);
  const none = selectRulebook("nonmatching_9876");
  assert.equal(none.hasResults, false);
  assert.deepEqual(none.chapters, []);
  assert.deepEqual(none.errata, []);
});

test("Rules redesign contains no legacy popups, collapsed clauses, card containers or redundant copy widgets", () => {
  const reader = read("components/routes/OfficialRulebook.tsx");
  const css = read("components/routes/OfficialRulebook.module.css");
  assert.ok(reader.includes("GLOSSARY_TERMS"));
  assert.ok(reader.includes('href={"/compendium/glossary#glossary-" + term.key}'));
  assert.ok(reader.includes("RULEBOOK_IDS.has(match[1])"));
  assert.ok(reader.includes("inlineReferences"));
  assert.ok(reader.includes("onNavigate={sidebarOpen ? onSidebarClose : undefined}"));
  assert.ok(reader.includes("selection.errata.map"));
  assert.ok(reader.includes("selectRulebook(query, anchor)"));
  assert.ok(!reader.includes('role="dialog"'));
  assert.ok(!reader.includes("<details"));
  assert.match(reader, /function CopyAnchor/);
  assert.match(reader, /aria-label={`Copy link to \${kind} \${id}`}/);
  assert.doesNotMatch(reader, /href=\{ruleAnchor\(rule\.id\)\}/);
  assert.doesNotMatch(reader, /href=\{ruleAnchor\(section\.id\)\}/);
  assert.doesNotMatch(reader, /href=\{ruleAnchor\(chapter\.id\)\}/);
  assert.ok(!reader.includes("setTerm("));
  for (const selector of [".overlay", ".dialog", ".nested", ".share", ".close", "clip-path"]) {
    assert.ok(!css.includes(selector), "Obsolete Rules style: " + selector);
  }
  assert.ok(css.includes("var(--bb-border-divider)"));
  assert.ok(css.includes("var(--bb-focus)"));
  assert.ok(css.includes(".rule:target > .ruleLine"));
  assert.ok(css.includes("grid-template-columns: 5.1rem minmax(0, 1fr)"));
  assert.ok(css.includes("data-depth"));
});

test("Rule numbers copy clean deep links without changing the active hash or query", async () => {
  const { ruleLinkUrl } = await import("../lib/rulebook-reader");
  const current = "https://example.com/compendium/rules?search=deck#section-1.2";
  assert.equal(ruleLinkUrl(current, "1"), "https://example.com/compendium/rules#chapter-1");
  assert.equal(ruleLinkUrl(current, "1.2"), "https://example.com/compendium/rules#section-1.2");
  assert.equal(ruleLinkUrl(current, "1.2.1.1"), "https://example.com/compendium/rules#rule-1.2.1.1");
  assert.equal(current, "https://example.com/compendium/rules?search=deck#section-1.2");
  assert.equal(ruleLinkUrl("https://example.com/preview/compendium/rules?x=1", "7.3.1"),
    "https://example.com/preview/compendium/rules#rule-7.3.1");
});

test("Rule-number copy feedback is accessible, and targeted rules retain their alignment", () => {
  const reader = read("components/routes/OfficialRulebook.tsx");
  const css = read("components/routes/OfficialRulebook.module.css");
  assert.match(reader, /copyText\(ruleLinkUrl\(window\.location\.href, id\)\)/);
  assert.match(reader, /CopyAnchor className=\{styles\.number\} id=\{rule\.id\} kind="rule"/);
  assert.match(reader, /CopyAnchor className=\{styles\.sectionNumber\} id=\{section\.id\} kind="section"/);
  assert.match(reader, /CopyAnchor className=\{styles\.chapterLabel\} id=\{chapter\.id\} kind="chapter"/);
  assert.match(reader, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(reader, /2200/);
  assert.match(reader, /href=\{ruleAnchor\(match\[1\]\)\}/);
  assert.match(css, /\.rule:target > \.ruleLine\s*\{[^}]*background: var\(--bb-panel-inset\);[^}]*\}/);
  assert.doesNotMatch(css, /box-shadow:\s*inset|\.number::after|content:\s*"↗"/);
  assert.doesNotMatch(reader, /<svg|styles\.copyIcon/);
  assert.doesNotMatch(css, /\.copyIcon|@media \(hover: none\)/);
  assert.match(css, /\.chapterLabel:hover,[\s\S]*?\.number:hover/);
});
