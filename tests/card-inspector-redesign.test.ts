import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gameSymbolForToken, gameTextForToken, GAME_TEXT_TOKEN_PATTERN } from "../lib/reference";
import { CARDS, CORE_COMPENDIUM } from "../lib/data";
import { CARD_INSPECTOR_TABS, compendiumSearchParams, coreCompendiumSearchParams,
  parseCompendiumState, parseCoreCompendiumState, parseInspectorTab } from "../lib/compendium";
import { RULEBOOK_IDS } from "../lib/rulebook-reader";
import { cardCollectionIds, collectionEntry, updateCollection } from "../lib/collection";
import { inspectorCardPrintings, inspectorDeveloperRulings, inspectorEvolutionBases,
  inspectorEvolutionChildren, inspectorFusionFace, inspectorOfficialRules } from "../lib/card-inspector-data";

const file = (name: string) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const sample = (id: string) => {
  const result = CARDS.find(card => card.catalogId === id);
  assert.ok(result, "Expected card " + id);
  return result;
};

test("Inspector has exactly three tabs and maps old deep links to their replacements", () => {
  assert.deepEqual(CARD_INSPECTOR_TABS, ["overview", "references", "collection"]);
  assert.equal(parseInspectorTab("rules"), "references");
  assert.equal(parseInspectorTab("rulings"), "references");
  assert.equal(parseInspectorTab("related"), "overview");
  assert.equal(parseInspectorTab("unknown", "collection"), "collection");
  assert.equal(parseCompendiumState("card=bb-270&tab=rulings").tab, "references");
  assert.equal(parseCoreCompendiumState("core=core-1&tab=rules").tab, "references");
});

test("Selected printing survives URL round-trips without changing the playable card", () => {
  const card = parseCompendiumState("card=bb-270&printing=br-99&tab=references&faction=Pyrus&page=2");
  assert.equal(card.card, "bb-270");
  assert.equal(card.printing, "br-99");
  assert.deepEqual(parseCompendiumState(compendiumSearchParams(card)), card);
  const core = parseCoreCompendiumState("core=core-1&printing=aa-core-1&tab=collection&coreSet=Armored+Alliance");
  assert.equal(core.core, "core-1");
  assert.equal(core.printing, "aa-core-1");
  assert.deepEqual(parseCoreCompendiumState(coreCompendiumSearchParams(core)), core);
  assert.equal(compendiumSearchParams(parseCompendiumState("printing=orphan")).has("printing"), false);
  assert.equal(coreCompendiumSearchParams(parseCoreCompendiumState("printing=orphan")).has("printing"), false);
});

test("Card printing carousel groups reviewed canonical printings, not cards sharing a name", () => {
  const original = sample("bb-270");
  const identical = {...original, id:"br-999", catalogId:"br-999", number:999};
  const differentStats = {...identical,id:"br-998",catalogId:"br-998",constructionIdentity:"identity:br-998",bPower:1500};
  const differentFaction = {...identical,id:"br-997",catalogId:"br-997",constructionIdentity:"identity:br-997",faction:"Darkus" as const,factions:["Darkus" as const]};
  const differentText = {...identical,id:"br-996",catalogId:"br-996",constructionIdentity:"identity:br-996",effect:"Different effect"};
  assert.deepEqual(inspectorCardPrintings(original,[original,identical,differentStats,differentFaction,differentText]).map(card=>card.catalogId),["bb-270","br-999"]);
  assert.deepEqual(inspectorCardPrintings(differentStats,[original,identical,differentStats]).map(card=>card.catalogId),["br-998"]);
  const base=sample("br-6");
  const stagedPrinting={...base,id:"sg-1",catalogId:"sg-1",number:1,collectorNumber:"1"};
  assert.deepEqual(inspectorCardPrintings(base,[base,stagedPrinting]).map(card=>card.catalogId),["br-6","sg-1"]);
});

test("Actual Evo base relationships resolve by exact Character name and faction", () => {
  const evo = sample("bb-270");
  const bases = inspectorEvolutionBases(evo, CARDS);
  assert.ok(bases.some(card => card.catalogId === "bb-343"));
  assert.ok(bases.every(card => card.type === "Character" && card.factions.includes("Pyrus")));
  assert.ok(!bases.some(card => card.displayName.includes("Ultra")));
  const children = inspectorEvolutionChildren(sample("bb-343"), CARDS);
  assert.ok(children.some(card => card.catalogId === "bb-270"));
  assert.ok(children.every(card => card.type === "Evo" && card.factions.includes("Pyrus")));
});

test("Fusion faces remain separate from printing groups", () => {
  const fusionBack = CARDS.find(card => card.fusionFace === "b" && card.fusionPairId &&
    CARDS.some(other => other.fusionPairId === card.fusionPairId && other.fusionFace === "a"));
  assert.ok(fusionBack);
  const front = CARDS.find(other => other.fusionPairId === fusionBack.fusionPairId &&
    other.fusionFace === "a");
  assert.ok(front);
  assert.equal(inspectorFusionFace(front, CARDS, "b").catalogId, fusionBack.catalogId);
  assert.equal(inspectorFusionFace(front, CARDS, "a").catalogId, front.catalogId);
  assert.ok(!inspectorCardPrintings(front, CARDS).some(card => card.fusionFace === "b"));
});

test("Official references resolve to actual rulebook sections; developer links require exact mentions", () => {
  const evo = sample("bb-270");
  const rules = inspectorOfficialRules(evo);
  assert.ok(rules.some(rule => rule.id === "3.3"));
  assert.ok(rules.every(rule => RULEBOOK_IDS.has(rule.id) &&
    rule.href === "/compendium/rules#section-" + rule.id));
  const rulings = inspectorDeveloperRulings(evo, undefined, CARDS);
  assert.ok(rulings.some(ruling => ruling.number === 40));
  assert.ok(rulings.every(ruling => ruling.mentionedCards.some(name =>
    name.toLowerCase() === evo.name.toLowerCase() ||
    name.toLowerCase() === evo.displayName.toLowerCase())));
  assert.equal(inspectorOfficialRules(sample("bb-270"), undefined).length > 0, true);
  const gear = CARDS.find(card => card.type === "Baku-Gear");
  assert.ok(gear);
  assert.deepEqual(inspectorOfficialRules(gear), []);
  const gearCore = CORE_COMPENDIUM.find(core => core.bakuGearCostReduction);
  assert.ok(gearCore);
  assert.deepEqual(inspectorDeveloperRulings(undefined, gearCore, CARDS).map(ruling => ruling.number), [3, 44]);
});

test("Collection quantity edits remain keyed to each physical printing", () => {
  const original = sample("bb-270");
  const other = { ...original, id: "br-999", catalogId: "br-999", number: 999 };
  const ids = cardCollectionIds(original, [original, other]);
  assert.deepEqual(ids, ["bb-270", "br-999"]);
  const data = updateCollection(updateCollection({}, ids[0], "foil", 1), ids[1], "wishlist", 2);
  assert.deepEqual(collectionEntry(data, ids[0]), { standard: 0, foil: 1, wishlist: 0 });
  assert.deepEqual(collectionEntry(data, ids[1]), { standard: 0, foil: 0, wishlist: 2 });
});

test("Inspector artwork, responsive tabs, printings, zoom and focus controls use the new shell only", () => {
  const view = file("components/cards/CardInspector.tsx");
  const css = file("components/cards/CardInspector.module.css");
  const modal = file("components/cards/InspectorModal.tsx");
  const compendium = file("components/routes/CompendiumScreen.tsx");
  const collection = file("components/routes/CollectionScreen.tsx");
  assert.match(view, /inspectorCardPrintings/);
  assert.match(view, /inspectorEvolutionBases/);
  assert.match(view, /onPrintingChange/);
  assert.match(view, /onTouchStart=\{onImageTouchStart\}/);
  assert.match(view, /onTouchEnd=\{onImageTouchEnd\}/);
  assert.match(view, /aria-label="Previous printing"/);
  assert.match(view, /aria-label="Next printing"/);
  assert.match(view, /Printing \{slideIndex \+ 1\} of \{slides.length\}/);
  assert.match(view, /dataUi="inspector-art-zoom"/);
  assert.match(view, /aria-pressed=\{fusionFace === "b"\}/);
  assert.match(view, /<CardOverview card=\{displayedCard\}/);
  assert.match(view, /<CoreOverview core=\{core\}/);
  assert.match(view, /<footer className=\{styles.collector\}>/);
  assert.match(view, /<CardFactionTag key=\{faction\} faction=\{faction\}/);
  assert.match(view, /galleryStyles\.typeTag/);
  assert.match(view, /<Stat label="Energy">\{card.cost\}<\/Stat>/);
  assert.match(view, /<dt>\{card\.type\s*===\s*"Geogan"\s*\?\s*"Drop Accuracy"\s*:\s*"Roll Accuracy"\}<\/dt>/);
  assert.match(view, /<dt>Double Core Chance<\/dt>/);
  assert.match(view, /role="tablist"/);
  assert.match(view, /onTabsKeyDown/);
  assert.doesNotMatch(view, /matchingReferencesForTerms|relatedCompendiumCards|function CoreRelated|tabsWithCollection|BakuganRollingOverlay/);
  assert.doesNotMatch(css, /clip-path|linear-gradient|\.relatedGrid|\.collectionVariant|\.modal \.overview/);
  assert.match(css, /@media\(max-width: 900px\)/);
  assert.match(css, /overflow-y: auto/);
  assert.match(css, /touch-action: pan-y/);
  assert.match(modal, /stack\[stack.length-1\]!==panel/);
  assert.match(view, /Edit illustration/);
  for (const route of [compendium, collection]) {
    assert.match(route, /onPrintingChange/);
    assert.doesNotMatch(route, /rules=\{ruleReferences\}|rulings=\{PUBLISHED_RULINGS\}/);
  }
});


test("Artwork keyboard navigation and stacked modal scroll lock remain accessible", () => {
  const view = file("components/cards/CardInspector.tsx");
  const modal = file("components/cards/InspectorModal.tsx");
  assert.ok(view.includes("onKeyDown={onArtworkKeyDown}"));
  assert.ok(view.includes('navigatePrinting(event.key === "ArrowRight" ? 1 : -1)'));
  assert.ok(modal.includes("openDialogCount += 1"));
  assert.ok(modal.includes("if (openDialogCount === 0) document.body.style.overflow = originalBodyOverflow"));
  assert.ok(modal.includes("if (!panel.contains(document.activeElement))"));
});


test("Inspector metadata matches the existing gallery tags, without a redundant zoom button", () => {
  const view = file("components/cards/CardInspector.tsx");
  const css = file("components/cards/CardInspector.module.css");
  const gallery = file("components/routes/CardsGallery.tsx");
  assert.ok(view.includes('import { CardFactionTag } from "../routes/CardFactionTag";'));
  assert.ok(view.includes('import galleryStyles from "../routes/CardsGallery.module.css";'));
  assert.ok(gallery.includes("<CardFactionTag key={faction} faction={faction} />"));
  assert.ok(view.includes("<CardFactionTag key={faction} faction={faction} />"));
  assert.ok(view.includes("galleryStyles.typeTag"));
  assert.ok(view.includes("galleryStyles.tag"));
  assert.ok(view.includes('cardSetCode(displayedCard)'));
  assert.ok(view.includes("onClick={onImageClick}"));
  assert.ok(view.includes('aria-label={"Enlarge artwork: " + label}'));
  assert.ok(!view.includes("styles.enlarge"));
  assert.ok(!css.includes(".enlarge"));
  assert.ok(!view.includes("StatusChip"));
});


test("Faction tags use the approved brighter palette and sharp white symbols across gallery and Inspector", () => {
  const tag = file("components/routes/CardFactionTag.tsx");
  const galleryCss = file("components/routes/CardsGallery.module.css");
  const inspector = file("components/cards/CardInspector.tsx");
  const palette = {
    Pyrus: "#c52a38",
    Aquos: "#3379bf",
    Ventus: "#1b9352",
    Darkus: "#625f6b",
    Haos: "#148f96",
    Aurelus: "#b87c0c",
  };
  for (const [faction, hex] of Object.entries(palette)) {
    assert.match(tag, new RegExp(faction + ': \\{\\s*background: "' + hex + '"'));
  }
  assert.doesNotMatch(galleryCss, /drop-shadow/);
  assert.ok(galleryCss.includes("color: #f7f9fc"));
  assert.ok(inspector.includes('import { CardFactionTag } from "../routes/CardFactionTag";'));
  assert.ok(inspector.includes('import galleryStyles from "../routes/CardsGallery.module.css";'));
});


test("Inspector uses a shared container-responsive toolbar for players and administrators", () => {
  const view = file("components/cards/CardInspector.tsx");
  const css = file("components/cards/CardInspector.module.css");
  const modal = file("components/cards/InspectorModal.tsx");
  assert.ok(view.includes('aria-label="Inspector controls"'));
  assert.ok(view.includes('aria-label="Administrator actions"'));
  assert.ok(view.includes('aria-expanded={adminMenuOpen}'));
  assert.ok(view.includes('hidden={!adminMenuOpen}'));
  assert.ok(view.includes('onEscape={() =>'));
  assert.ok(modal.includes('if (!onEscapeRef.current?.()) onCloseRef.current?.()'));
  assert.ok(css.includes('container: card-inspector / inline-size'));
  assert.ok(css.includes('@container card-inspector (max-width: 620px)'));
  assert.ok(css.includes('grid-template-areas: "tools" "identity"'));
  assert.doesNotMatch(css, /\.adminHeader|\.adminInspector|height: 2\.46em/);
});

test("Printed Fusion tokens use the existing Fusion symbol in shared card text", () => {
  for (const token of ["<Fusion>", "<fusion>", "[Fusion]"]) {
    assert.equal(gameSymbolForToken(token)?.asset, "/assets/symbols/fusion.png");
    assert.equal(gameSymbolForToken(token)?.name, "Fusion");
  }
  assert.ok(file("components/cards/GameEffectText.tsx").includes('replace(/<Fusion>/gi,"[Fusion]")'));
  assert.ok(sample("sv-4").effect.includes("<Fusion>"));
});

test("Printed symbol aliases and wrapped tokens resolve to existing artwork", () => {
  for (const [alias, canonical] of [
    ["[Dual]", "[DoubleGear]"], ["[Fist]", "[FT]"],
    ["[Flaming Fist]", "[FF]"], ["[Shield]", "[SD]"],
    ["[Magic Shield]", "[MS]"], ["[Helix]", "[HE]"],
    ["[Damage\nRating]", "[Damage Rating]"],
  ]) {
    assert.ok(gameSymbolForToken(canonical), canonical);
    assert.deepEqual(gameSymbolForToken(alias), gameSymbolForToken(canonical), alias);
  }
  assert.equal(gameTextForToken("[Diamond]"), "Diamond");
  assert.equal(gameTextForToken("[Unknown]"), undefined);
  assert.deepEqual("a <Fusion> [Damage\nRating] [Diamond]".split(GAME_TEXT_TOKEN_PATTERN).filter((_, i) => i % 2 === 1), ["<Fusion>", "[Damage\nRating]", "[Diamond]"]);
});

test("Every delimited catalogue effect token has artwork or an intentional text designation", () => {
  const unresolved = new Set<string>();
  for (const card of CARDS) {
    for (const match of card.effect.matchAll(GAME_TEXT_TOKEN_PATTERN)) {
      if (!gameSymbolForToken(match[0]) && !gameTextForToken(match[0])) {
        unresolved.add(card.catalogId + ": " + match[0]);
      }
    }
  }
  assert.deepEqual([...unresolved].sort(), []);
});
