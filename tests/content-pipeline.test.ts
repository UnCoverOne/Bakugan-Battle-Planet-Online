import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import lockJson from "../content/card-content.lock.json";
import { cardArtSource } from "../lib/content/card-art";
import { CONTROLLED_CATALOGUE, CONTENT_MANIFEST, cardSetCode, textFingerprint, validateControlledCatalogue } from "../lib/content/catalogue";
import { allRuleDefinitions, ruleDefinitionForCard, validateCardAgainstRules } from "../lib/rules/catalogue";
import { RULES_SOURCES, validateDefinitionProvenance } from "../lib/rules/provenance";

const legacyLock = lockJson as {
  cards: Array<{ cardId: string; textFingerprint: string; implementationFingerprint: string; provenanceSources: string[]; goldenTestId: string }>;
};

test("every set uses the same canonical source and the runtime is lossless", () => {
  const metadata = JSON.parse(readFileSync(join(process.cwd(), "content", "sets.json"), "utf8")) as { catalogueOrder: string[] };
  const source = metadata.catalogueOrder.flatMap(set => JSON.parse(readFileSync(join(process.cwd(), "content", "cards", set.toLowerCase() + ".json"), "utf8")) as Record<string, unknown>[]);
  const runtime = CONTROLLED_CATALOGUE.map(card => {
    const record = { ...card } as Record<string, unknown>;
    delete record.constructionIdentity;
    return record;
  });
  assert.deepEqual(runtime, source);
  assert.equal(new Set(source.map(card => card.id)).size, source.length);
});

const newlyProvidedCardArt = [
  "bb-26", "bb-32", "bb-207", "bb-215", "bb-228", "bb-302", "bb-346", "bb-366", "bb-368", "bb-374",
  "br-14", "br-15", "br-16", "br-17", "br-18", "br-19", "br-138", "br-139", "br-171", "br-172",
  "br-173", "br-177", "br-179", "br-180", "br-205", "br-206", "br-210", "br-211", "br-214", "br-215",
  "br-216", "br-217", "br-218", "br-219", "br-220", "br-221-pyravian-ultra", "br-223", "br-224",
  "br-226", "br-227", "br-230", "br-231", "br-232", "br-233", "br-235", "br-236", "br-238",
  "aa-52", "aa-54", "aa-55", "aa-70", "aa-71", "aa-72",
] as const;

test("the schema-controlled catalogue is complete and unique", () => {
  assert.deepEqual(validateControlledCatalogue(), []);
  assert.equal(CONTROLLED_CATALOGUE.length, 1734);
  assert.equal(new Set(CONTROLLED_CATALOGUE.map((card) => card.id)).size, 1734);
  assert.deepEqual(CONTENT_MANIFEST.sets, { BB: 374, BR: 249, AA: 220, EX: 2, AV: 272, FF: 276, DI: 4, PS1: 21, SV: 310, CP: 6, SG: 0 });
  assert.deepEqual(
    Object.fromEntries(["BB", "BR", "AA", "EX", "AV", "FF", "DI", "PS1", "SV", "CP", "SG"].map((set) => [set, CONTROLLED_CATALOGUE.filter((card) => cardSetCode(card) === set).length])),
    CONTENT_MANIFEST.sets,
  );
});


test("EX cards retain their supplied definitions and dedicated artwork", () => {
  const titan = CONTROLLED_CATALOGUE.find((card) => card.id === "ex-1");
  const maximus = CONTROLLED_CATALOGUE.find((card) => card.id === "ex-2");
  assert.ok(titan && maximus);
  assert.deepEqual(
    { type: titan.type, power: titan.bPower, damage: titan.damage, cores: titan.coreTypes },
    { type: "Character", power: 700, damage: 3, cores: ["Shield", "Fist"] },
  );
  assert.deepEqual(
    { type: maximus.type, cost: maximus.cost, power: maximus.bPower, damage: maximus.damage, evolvesFrom: maximus.evolvesFrom },
    { type: "Evo", cost: 10, power: 2500, damage: 10, evolvesFrom: "Titan Dragonoid" },
  );
  for (const card of [titan, maximus]) {
    const full = cardArtSource(card);
    const thumbnail = cardArtSource(card, "thumbnail");
    assert.match(full, /^\/assets\/cards\/sets\/ex\/full\/ex-[12]\.webp$/);
    assert.match(thumbnail, /^\/assets\/cards\/sets\/ex\/thumb\/ex-[12]\.webp$/);
    assert.equal(existsSync(join(process.cwd(), "public", full)), true);
    assert.equal(existsSync(join(process.cwd(), "public", thumbnail)), true);
  }
});

test("newly supplied card scans resolve to full and thumbnail assets", () => {
  assert.equal(newlyProvidedCardArt.length, 53);
  for (const id of newlyProvidedCardArt) {
    const card = CONTROLLED_CATALOGUE.find((candidate) => candidate.id === id);
    assert.ok(card, `${id} must remain in the controlled catalogue.`);
    assert.equal(card.hasProvidedScan, true, `${id} must be marked as having supplied artwork.`);
    const full = cardArtSource({ art: card.art, hasProvidedScan: card.hasProvidedScan });
    const thumbnail = cardArtSource({ art: card.art, hasProvidedScan: card.hasProvidedScan }, "thumbnail");
    assert.notEqual(full, thumbnail, `${id} must expose a dedicated thumbnail.`);
    assert.equal(existsSync(join(process.cwd(), "public", full)), true, `${id} full artwork must exist.`);
    assert.equal(existsSync(join(process.cwd(), "public", thumbnail)), true, `${id} thumbnail artwork must exist.`);
  }
});

test("every printing has fingerprinted text and an executable typed definition", () => {
  const definitions = allRuleDefinitions();
  assert.equal(definitions.length, 1734);
  assert.equal(new Set(definitions.map((definition) => definition.cardId)).size, 1734);
  for (const card of CONTROLLED_CATALOGUE) {
    const runtimeCard = { ...card, id: card.id, catalogId: card.id };
    assert.equal(validateCardAgainstRules(runtimeCard), true);
    const definition = ruleDefinitionForCard(runtimeCard);
    assert.equal(definition.sourceTextFingerprint, textFingerprint(card.effect));
    assert.equal(definition.goldenTestIds[0], `card-golden:${card.id}`);
    if (cardSetCode(card) === "BB") {
      const locked = legacyLock.cards.find((entry) => entry.cardId === card.id);
      assert.ok(locked, `${card.id} must retain its Battle Brawlers content lock.`);
      assert.equal(locked.textFingerprint, definition.sourceTextFingerprint);
      assert.ok(locked.implementationFingerprint.length >= 8);
    }
  }
});

test("non-obvious rules implementations have machine-readable provenance", () => {
  assert.deepEqual(RULES_SOURCES.map((source) => source.priority), [...RULES_SOURCES].map((source) => source.priority).sort((a, b) => b - a));
  for (const definition of allRuleDefinitions()) {
    assert.deepEqual(validateDefinitionProvenance(definition), []);
    assert.ok(definition.provenance.authorityOrder.length >= 4);
    assert.ok(definition.provenance.citations.some((citation) => citation.sourceId === "bp-card-printing"));
  }
});

// Scan-reviewed characters that previously had zero/absent characteristics.
test("Shields of Vestroia character faces retain their scan-reviewed characteristics", () => {
  const expected = [
    ["sv-190b", "Hydranoid X Krakelios", 500, 7, ["Shield", "Fist"], ["Pyrus", "Darkus"], ""],
    ["sv-197", "Eenoch Ultra", 400, 6, ["Shield", "Flaming Fist"], ["Pyrus"], ""],
    ["sv-198", "Barbetra", 700, 2, ["Fist", "Fist"], ["Pyrus"], ""],
    ["sv-206a", "Maxotaur & Zentaur", 300, 3, ["Shield", "Helix"], ["Ventus"], "[MS]: <Fusion>"],
    ["sv-206b", "Maxotaur x Zentaur", 600, 6, ["Shield", "Helix"], ["Ventus", "Haos"], ""],
    ["sv-223a", "Hydorous & Trhyno", 600, 3, ["Fist", "Helix"], ["Aquos"], "8 [Energy]: <Fusion>"],
    ["sv-223b", "Hydorous x Trhyno", 1200, 12, ["Fist", "Helix"], ["Aquos", "Aurelus"], "[Victor]: Reveal the top card of your deck. This gets +[FrostStrike] equal to the revealed card's [Energy] cost."],
    ["sv-224a", "Hydorous & Trhyno Ultra", 500, 2, ["Magic Shield", "Fist"], ["Aquos"], "2 [Energy]: <Fusion>"],
    ["sv-224b", "Hydorous x Trhyno Ultra", 700, 4, ["Magic Shield", "Fist"], ["Aquos", "Aurelus"], "When you turn this face up, [Draw] 1."],
    ["sv-228a", "Howlkor & Serpenteze Ultra", 700, 2, ["Shield", "Shield"], ["Darkus"], "5 [Energy]: <Fusion>"],
    ["sv-228b", "Howlkor x Serpenteze Ultra", 1100, 4, ["Shield", "Shield"], ["Darkus", "Aurelus"], "[Victor]: Destroy a Hero."],
    ["sv-229", "Barbetra", 400, 6, ["Magic Shield", "Helix"], ["Haos"], "[Victor]: [Draw] 1 for each Baku-Gear attached to this"],
    ["sv-231a", "Pegatrix & Gillator", 400, 4, ["Magic Shield", "Fist"], ["Haos"], "1 [Energy]: <Fusion>"],
    ["sv-231b", "Pegatrix x Gillator", 600, 6, ["Magic Shield", "Fist"], ["Haos", "Pyrus"], "When you turn this face up, you may Reroll your Bakugan."],
    ["sv-232a", "Pegatrix & Goreene", 500, 4, ["Magic Shield", "Flaming Fist"], ["Haos"], "5 [Energy]: <Fusion>"],
    ["sv-232b", "Pegatrix x Goreene", 1000, 6, ["Magic Shield", "Flaming Fist"], ["Haos", "Aurelus"], "When you turn this face up, you may attach one of your Baku-Gear in play to this."],
    ["sv-233a", "Pegatrix & Goreene Ultra", 700, 3, ["Flaming Fist", "Fist"], ["Haos"], "4 [Energy]: <Fusion>"],
    ["sv-233b", "Pegatrix x Goreene Ultra", 900, 5, ["Flaming Fist", "Fist"], ["Haos", "Aurelus"], "[Victor]: Attach a BakuCore from the Field to this."],
    ["sv-236a", "Dragonoid & Auxillataur Ultra", 800, 1, ["Flaming Fist", "Flaming Fist"], ["Pyrus"], "8 [Energy]: <Fusion>"],
    ["sv-236b", "Dragonoid x Auxillataur Ultra", 2000, 5, ["Flaming Fist", "Flaming Fist"], ["Pyrus", "Aurelus"], "When you turn this face up, reveal the top card of your deck. Make a [Pyrus] attack with [Damage] equal to the revealed card's [Energy] cost."],
    ["sv-240a", "Fangzor & Mantonoid", 700, 1, ["Fist", "Fist"], ["Ventus"], "6 [Energy]: <Fusion>"],
    ["sv-240b", "Fangzor x Mantonoid", 1500, 1, ["Fist", "Fist"], ["Ventus", "Haos"], "This gets +1 [Damage] for each Energy card you have in play."],
    ["sv-241a", "Trox & Nobilious", 300, 3, ["Helix", "Fist"], ["Ventus"], "4 [Energy]: <Fusion>"],
    ["sv-241b", "Trox x Nobilious", 900, 6, ["Helix", "Fist"], ["Ventus", "Aurelus"], "When you turn this face up, the opposing Bakugan must Reroll."],
    ["sv-242a", "Trox & Nobilious Ultra", 500, 3, ["Magic Shield", "Helix"], ["Ventus"], "8 [Energy]: <Fusion>"],
    ["sv-242b", "Trox x Nobilious Ultra", 1600, 8, ["Magic Shield", "Helix"], ["Ventus", "Aurelus"], "[Victor]: Recharge all of your Energy cards."],
    ["sv-247a", "Maxotaur & Zentaur", 600, 2, ["Fist", "Fist"], ["Darkus"], "[Victor], Sync: You may reveal a card in your that costs 2 [Energy] to <Fusion>"],
    ["sv-247b", "Maxotaur x Zentaur", 1000, 4, ["Fist", "Fist"], ["Darkus", "Aquos"], ""],
    ["sv-248a", "Nillious & Eenoch", 300, 4, ["Shield", "Flaming Fist"], ["Darkus"], "4 [Energy]: <Fusion>"],
    ["sv-248b", "Nillious x Eenoch", 900, 7, ["Shield", "Flaming Fist"], ["Darkus", "Darkus"], "When you turn this face up, choose a player to discard a card."],
    ["sv-251a", "Cloptor & Apollyon", 600, 2, ["Flaming Fist", "Fist"], ["Haos"], "[Victor]: If you control three or more Heroes, <Fusion>."],
    ["sv-251b", "Cloptor x Apollyon", 1200, 6, ["Flaming Fist", "Fist"], ["Haos", "Pyrus"], ""],
    ["sv-253", "Gillator Ultra", 300, 6, ["Shield", "Helix"], ["Haos"], "This gets +300 [B] if you have a <Fusion> Bakugan on your team."],
    ["sv-257a", "Hydorous & Trhyno Ultra", 500, 3, ["Fist", "Helix"], ["Ventus"], "2 [Energy]: <Fusion>"],
    ["sv-257b", "Hydorous x Trhyno Ultra", 700, 5, ["Fist", "Helix"], ["Ventus", "Aurelus"], "When you turn this face up, you may attach a [FT] from the Field to an open Bakugan."],
    ["sv-258a", "Dragonoid & Tretorous", 600, 1, ["Shield", "Flaming Fist"], ["Aurelus"], "5 [Energy]: <Fusion>"],
    ["sv-258b", "Dragonoid x Tretorous", 1000, 5, ["Shield", "Flaming Fist"], ["Pyrus", "Aurelus"], "When you turn this face up, reveal the top card of your deck. If its a non-Flip card, you may play it for free."],
    ["sv-259a", "Pegatrix & Goreene Ultra", 600, 5, ["Shield", "Fist"], ["Aurelus"], "7 [Energy]: <Fusion>"],
    ["sv-259b", "Pegatrix x Goreene Ultra", 1200, 9, ["Shield", "Fist"], ["Haos", "Aurelus"], "When you turn this face up, [Draw] 2."],
  ];
  for (const [id, name, power, damage, cores, factions, effect] of expected) {
    const card = CONTROLLED_CATALOGUE.find(candidate => candidate.id === id);
    assert.ok(card, String(id));
    assert.deepEqual([card.displayName, card.bPower, card.damage, card.coreTypes, card.factions, card.effect], [name, power, damage, cores, factions, effect], String(id));
  }
  for (const card of CONTROLLED_CATALOGUE.filter(card => cardSetCode(card) === "SV" && card.type === "Character")) {
    assert.ok(typeof card.bPower === "number" && card.bPower > 0, card.id);
    assert.ok(typeof card.damage === "number" && card.damage >= 0, card.id);
    assert.equal(card.coreTypes.length, 2, card.id);
    if (card.fusionFace === "b") assert.equal(card.factions.length, 2, card.id);
  }
});

test("restored SV effects compile with their printed timing and conditions", () => {
  const definition = (id: string) => {
    const found = allRuleDefinitions().find(candidate => candidate.cardId === id);
    assert.ok(found, id);
    return found;
  };
  const actions = (id: string) => definition(id).abilities.flatMap(ability => ability.instructions.flatMap(instruction => instruction.actions));
  for (const id of ["sv-224b", "sv-231b", "sv-232b", "sv-236b", "sv-241b", "sv-248b", "sv-257b", "sv-258b", "sv-259b"]) {
    assert.ok(definition(id).abilities.some(ability => ability.trigger?.event === "FUSION_COMPLETED" && ability.trigger.source === "self"), id);
  }
  assert.ok(actions("sv-223b").some(action => action.kind === "modify-stat" && action.stat === "frost" && typeof action.amount === "object" && action.amount.kind === "previous-result" && action.amount.property === "card-cost"));
  assert.ok(actions("sv-236b").some(action => action.kind === "attack" && action.faction === "Pyrus" && typeof action.amount === "object" && action.amount.kind === "previous-result" && action.amount.property === "card-cost"));
  assert.ok(actions("sv-232b").some(action => action.kind === "move" && action.verb === "control" && action.object === "baku-gear" && action.playerScope === "controller" && action.targetChoiceId === "sourceBakuganId"));
  const sync = definition("sv-247a").abilities.find(ability => ability.trigger?.event === "VICTOR_DECLARED");
  assert.ok(sync?.instructions.some(instruction => instruction.actions.some(action => action.kind === "fusion") && instruction.choices.some(choice => choice.id === "syncCardId" && choice.minimumCost === 2 && choice.maximumCost === 2)));
  assert.deepEqual(definition("sv-251a").abilities.find(ability => ability.trigger?.event === "VICTOR_DECLARED")?.trigger?.interveningCondition,
    { kind: "expression", expression: { kind: "compare-number", left: { kind: "count", source: "hero", owner: "controller" }, operator: ">=", right: 3 } });
  assert.ok(actions("sv-257b").some(action => action.kind === "move" && action.verb === "attach" && action.object === "bakucore"));
  assert.ok(!actions("sv-257b").some(action => action.kind === "move" && action.object === "baku-gear"));
});
