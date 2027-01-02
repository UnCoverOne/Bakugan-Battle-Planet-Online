import assert from "node:assert/strict";
import test from "node:test";
import { createBuilderCardControls } from "../lib/builder-card-selection";
import { rankedCopyLimit, rankedMeta } from "../lib/ranked";
import {
  validateDeckConstruction,
  cardFactionEligible,
  type ValidationCard,
  type DeckValidationCatalogue,
  type ValidatableDeck,
} from "../lib/deck-validation";

const cards = new Map([
  ["pyrus-1", { catalogId: "pyrus-1", name: "Pyrus One", effect: "Do one thing.", faction: "Pyrus", factions: ["Pyrus"] }],
  ["pyrus-2", { catalogId: "pyrus-2", name: "Pyrus Two", effect: "Do two things.", faction: "Pyrus", factions: ["Pyrus"] }],
  ["aquos-1", { catalogId: "aquos-1", name: "Aquos One", effect: "Flow.", faction: "Aquos", factions: ["Aquos"] }],
]);
const characters = new Map([
  ["char-1", { id: "char-1", faction: "Pyrus", character: { coreTypes: ["Fist", "Shield"] } }],
  ["char-2", { id: "char-2", faction: "Pyrus", character: { coreTypes: ["Fist", "Helix"] } }],
  ["char-3", { id: "char-3", faction: "Pyrus", character: { coreTypes: ["Magic Shield", "Flaming Fist"] } }],
]);
const cores = new Map([
  ["core-1", { id: "core-1", type: "Fist" }],
  ["core-2", { id: "core-2", type: "Shield" }],
  ["core-3", { id: "core-3", type: "Fist" }],
  ["core-4", { id: "core-4", type: "Helix" }],
  ["core-5", { id: "core-5", type: "Magic Shield" }],
  ["core-6", { id: "core-6", type: "Flaming Fist" }],
]);
const catalogue: DeckValidationCatalogue = { cards, characters, cores };

function legalDeck(): ValidatableDeck {
  return {
    name: "Legal Pyrus",
    format: "standard",
    bakuganIds: ["char-1", "char-2", "char-3"],
    coreIds: ["core-1", "core-2", "core-3", "core-4", "core-5", "core-6"],
    cardIds: Array.from({ length: 40 }, (_, index) => index % 2 ? "pyrus-1" : "pyrus-2"),
  };
}

test("returns a structured legal result for a complete deck", () => {
  const deck = legalDeck();
  deck.cardIds = Array.from({ length: 40 }, (_, index) => `pyrus-${(index % 14) + 1}`);
  const expandedCards = new Map(cards);
  for (let index = 3; index <= 14; index += 1) {
    expandedCards.set(`pyrus-${index}`, {
      catalogId: `pyrus-${index}`,
      name: `Pyrus ${index}`,
      effect: `Effect ${index}`,
      faction: "Pyrus",
      factions: ["Pyrus"],
    });
  }
  const result = validateDeckConstruction(deck, { ...catalogue, cards: expandedCards });
  assert.equal(result.isLegal, true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.counts, { cards: 40, characters: 3, cores: 6 });
});

test("uses stable codes, sections, paths, and counts for incomplete decks", () => {
  const result = validateDeckConstruction({
    name: "",
    bakuganIds: [],
    coreIds: [],
    cardIds: [],
  }, catalogue);
  assert.equal(result.isLegal, false);
  assert.deepEqual(result.issues.map((issue) => issue.code), [
    "identity.name_required",
    "team.exactly_three",
    "cores.exactly_six",
    "main_deck.exactly_forty",
  ]);
  assert.equal(result.bySection.team[0].path, "bakuganIds");
  assert.deepEqual(result.counts, { cards: 0, characters: 0, cores: 0 });
});

test("enforces faction compatibility, copy limits, and matching BakuCore indicators", () => {
  const deck = legalDeck();
  deck.cardIds = Array(40).fill("aquos-1");
  deck.coreIds = ["core-1", "core-1", "core-1", "core-1", "core-1", "core-1"];
  const result = validateDeckConstruction(deck, catalogue);
  const codes = result.issues.map((issue) => issue.code);
  assert.ok(codes.includes("main_deck.faction_mismatch"));
  assert.ok(codes.includes("main_deck.copy_limit"));
  assert.ok(codes.includes("cores.indicators_mismatch"));
});

test("rejects duplicate and unknown Character, card, and BakuCore IDs", () => {
  const deck = legalDeck();
  deck.bakuganIds = ["char-1", "char-1", "missing-character"];
  deck.coreIds = ["core-1", "core-2", "core-3", "core-4", "core-5", "missing-core"];
  deck.cardIds = [...deck.cardIds.slice(0, 39), "missing-card"];
  const codes = validateDeckConstruction(deck, catalogue).issues.map((issue) => issue.code);
  assert.ok(codes.includes("team.distinct"));
  assert.ok(codes.includes("team.unknown_character"));
  assert.ok(codes.includes("cores.unknown_core"));
  assert.ok(codes.includes("main_deck.unknown_card"));
});

test("published Competitive copy limit applies across equivalent printings without changing Standard or Singleton", () => {
  const deck = {...legalDeck(), format: "competitive" as const, cardIds: ["pyrus-1", "pyrus-1", "pyrus-1-alt", "pyrus-1-alt"]};
  const expandedCards = new Map(cards);
  expandedCards.set("pyrus-1-alt", {...cards.get("pyrus-1")!, catalogId: "pyrus-1-alt"});
  const catalog = {...catalogue, cards: expandedCards};
  const options = {competitiveDeckSize: 4, competitiveCopyLimit: 4};
  assert.equal(validateDeckConstruction(deck, catalog, options).isLegal, true);
  assert.ok(validateDeckConstruction(deck, catalog, {...options, competitiveCopyLimit: 2}).issues.some(issue => issue.code === "main_deck.copy_limit" && issue.expected === 2));
  assert.ok(validateDeckConstruction(deck, catalog, {...options, restrictions: [{constructionIdentity: "Pyrus One|Do one thing.", limit: 3}]}).issues.some(issue => issue.code === "main_deck.ranked_restriction"));
  assert.ok(validateDeckConstruction({...deck, format: "standard"}, catalog, options).issues.some(issue => issue.code === "main_deck.copy_limit" && issue.expected === 3));
  assert.ok(validateDeckConstruction({...deck, format: "singleton"}, catalog, options).issues.some(issue => issue.code === "main_deck.copy_limit" && issue.expected === 1));
});


test("builder uses the same published default and individual restriction as validation", () => {
  const ids = ["pyrus-1", "pyrus-1", "pyrus-1"];
  assert.equal(createBuilderCardControls(ids, catalogue.cards, "competitive", [], 40, true, 4).canAdd("pyrus-1"), true);
  assert.equal(createBuilderCardControls(ids, catalogue.cards, "competitive", [{constructionIdentity:"Pyrus One|Do one thing.",limit:3}], 40, true, 4).canAdd("pyrus-1"), false);
  assert.equal(createBuilderCardControls(ids, catalogue.cards, "standard", [], 40, true, 4).canAdd("pyrus-1"), false);
  assert.equal(createBuilderCardControls(ids, catalogue.cards, "competitive", [], 40, false, 4).canAdd("pyrus-1"), false);
});
test("existing Ranked rulesets retain default settings until republished", () => {
  assert.equal(rankedMeta({}), "competitive");
  assert.equal(rankedCopyLimit({}), 3);
  assert.equal(rankedCopyLimit({copyLimit:0}), 3);
  assert.equal(rankedCopyLimit({copyLimit:4}), 4);
});

test("Fusion Evo faction eligibility requires either faction, while other dual-Faction cards require both", () => {
  const fusionEvo: ValidationCard = {catalogId: "fusion-evo", type: "Evo", faction: "Aquos", factions: ["Aquos", "Ventus"]};
  const action: ValidationCard = {...fusionEvo, catalogId: "dual-action", type: "Action"};
  const singleEvo: ValidationCard = {...fusionEvo, catalogId: "single-evo", factions: ["Aquos"]};
  for (const [team, evoEligible, actionEligible] of [
    [["Aquos"], true, false],
    [["Ventus"], true, false],
    [["Aquos", "Ventus"], true, true],
    [["Pyrus"], false, false],
    [[], false, false],
  ] as const) {
    assert.equal(cardFactionEligible(fusionEvo, team), evoEligible);
    assert.equal(cardFactionEligible(action, team), actionEligible);
  }
  assert.equal(cardFactionEligible(singleEvo, ["Aquos"]), true);
  assert.equal(cardFactionEligible(singleEvo, ["Ventus"]), false);
  assert.equal(cardFactionEligible({...singleEvo, factions: []}, ["Aquos"]), true);
});

test("construction applies the Fusion Evo exception in every format using catalogue team factions", () => {
  const fusionEvo: ValidationCard = {catalogId: "fusion-evo", type: "Evo", name: "Fusion Evo", faction: "Pyrus", factions: ["Pyrus", "Ventus"]};
  const dualAction: ValidationCard = {...fusionEvo, catalogId: "dual-action", name: "Dual Action", type: "Action"};
  const expandedCards = new Map<string, ValidationCard>(cards);
  expandedCards.set(fusionEvo.catalogId, fusionEvo);
  expandedCards.set(dualAction.catalogId, dualAction);
  const expandedCatalogue = {...catalogue, cards: expandedCards};
  for (const format of ["standard", "singleton", "competitive"] as const) {
    const mismatch = (id: string) => validateDeckConstruction({...legalDeck(), format, cardIds: [id]}, expandedCatalogue)
      .issues.find(issue => issue.code === "main_deck.faction_mismatch");
    assert.equal(mismatch(fusionEvo.catalogId), undefined, format);
    assert.equal(mismatch(dualAction.catalogId)?.cardId, dualAction.catalogId, format);
    assert.equal(mismatch("aquos-1")?.cardId, "aquos-1", format);
  }
});
