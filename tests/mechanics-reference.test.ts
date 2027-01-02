import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { COMPENDIUM_SECTIONS, compendiumLocation, compendiumNavigationLayout, compendiumNavigationSlots, compendiumSectionHref } from "../lib/compendium-navigation";
import { MECHANICS_CHAPTERS, selectMechanics } from "../lib/mechanics-reference";
import { BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE as profile } from "../lib/rules/physical-simulation";

test("Mechanics is a first-class Compendium section and preserves shared search", () => {
  assert.equal(compendiumLocation("/compendium/mechanics", ["rules"]).section, "mechanics");
  assert.equal(compendiumLocation(null, ["mechanics"]).section, "mechanics");
  assert.equal(compendiumSectionHref("mechanics", "Double Core"), "/compendium/mechanics?q=Double+Core");
});

test("Progressive overflow keeps six, five or four responsive slots and never changes collection navigation", () => {
  for (const [width, slots] of [[700, 6], [480, 6], [479, 5], [350, 5], [349, 4], [280, 4]]) {
    assert.equal(compendiumNavigationSlots(width), slots);
    const { direct, overflow } = compendiumNavigationLayout(slots);
    assert.deepEqual([...direct, ...overflow], [...COMPENDIUM_SECTIONS]);
    assert.equal(direct.length + Number(overflow.length > 0), slots);
    assert.ok(direct.includes("cards") && direct.includes("cores"));
  }
  assert.deepEqual(compendiumNavigationLayout(2, true), { direct: ["cards", "cores"], overflow: [] });
  assert.deepEqual(compendiumNavigationLayout(5).overflow, ["rulings", "mechanics"]);
  assert.deepEqual(compendiumNavigationLayout(4).overflow, ["rules", "rulings", "mechanics"]);
});

test("Mechanics reference search includes body text, probability table, diagram descriptions and anchor targets", () => {
  const topics = MECHANICS_CHAPTERS.flatMap(chapter => chapter.topics);
  assert.equal(new Set(topics.map(topic => topic.id)).size, topics.length);
  assert.equal(selectMechanics("magnet rotation")[0].id, "mechanics-rolling");
  const deviations = selectMechanics("12.5%").flatMap(chapter => chapter.topics);
  assert.ok(deviations.some(topic => topic.id === "mechanics-roll-deviation"));
  assert.equal(selectMechanics("unmatched query").length, 0);
  assert.equal(selectMechanics("unmatched query", "mechanics-drop-accuracy")[0].topics[0].id, "mechanics-drop-accuracy");
  assert.deepEqual(selectMechanics("").map(chapter => chapter.id), ["mechanics-rolling", "mechanics-geogan"]);
});

test("Mechanics numerical documentation derives from the physical profile and approved images remain aligned", () => {
  const topics = MECHANICS_CHAPTERS.flatMap(chapter => chapter.topics);
  const deviations = topics.find(topic => topic.id === "mechanics-roll-deviation")!;
  assert.deepEqual(deviations.table?.map(row => row.weight), Object.values(profile.missWeights));
  // These approved raster diagrams contain embedded numeric labels; update them if the profile changes.
  assert.equal(profile.rotation.openPeriodCoreLengths, 3);
  assert.deepEqual([profile.doubleCore.beforeWeight, profile.doubleCore.afterWeight, profile.doubleCore.sideWeight], [40, 40, 20]);
  for (const illustration of topics.flatMap(topic => topic.illustrations ?? [])) {
    const bytes = readFileSync(new URL("../public/assets/compendium/mechanics/" + illustration.file, import.meta.url));
    assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    assert.equal(bytes.readUInt32BE(16), illustration.width);
    assert.equal(bytes.readUInt32BE(20), illustration.height);
  }
});

test("Contested BakuCores remains a text-only reference topic", () => {
  const topic = MECHANICS_CHAPTERS.flatMap(chapter => chapter.topics)
    .find(topic => topic.id === "mechanics-contested-bakucores");
  assert.ok(topic && topic.paragraphs.length > 0);
  assert.equal(topic.illustrations, undefined);
  assert.equal(topic.schematic, undefined);
});
