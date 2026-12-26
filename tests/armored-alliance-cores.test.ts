import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CARDS, CORE_COMPENDIUM, CORES, STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch } from "../lib/game";
import { cardCostBreakdown } from "../lib/rules/costs";
import { evaluateBakuganCharacteristics } from "../lib/rules/modifiers";

const aaCores = CORES.filter((core) => core.set === "Armored Alliance");

test("only the 28 unique Armored Alliance BakuCores are playable", () => {
  assert.deepEqual(aaCores.map((core) => core.number), [
    ...Array.from({ length: 17 }, (_, index) => index + 1),
    69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79,
  ]);
  assert.equal(new Set(aaCores.map((core) => core.catalogId)).size, aaCores.length);
  assert.ok(aaCores.every((core) => !core.printings));
  assert.equal(aaCores.find((core) => core.number === 1)?.bakuGearCostReduction, 2);
  assert.equal(aaCores.find((core) => core.number === 69)?.frostStrike, 1);
  assert.equal(aaCores.find((core) => core.number === 78)?.fusionFrostStrike, 2);
  assert.equal(aaCores.find((core) => core.number === 79)?.fusionBonus, 500);
  assert.equal(aaCores.find((core) => core.number === 1)?.art, "/assets/bakucores/sets/aa/full/aa-01.webp");
});

test("AA artwork references stay attached to canonical gameplay cores", () => {
  const printings = CORE_COMPENDIUM.flatMap((core) => core.printings ?? []);
  assert.deepEqual(printings.map((printing) => printing.number), Array.from({ length: 51 }, (_, index) => index + 18));
  assert.equal(printings.length, 51);
  assert.equal(CORES.length, 80);
  assert.equal(CORE_COMPENDIUM.length, 80);
  assert.equal(CORE_COMPENDIUM.some((core) => core.id.startsWith("aa-reprint-")), false);
  assert.equal(CORE_COMPENDIUM.find((core) => core.number === 12)?.printings?.find((printing) => printing.number === 29)?.set, "Armored Alliance");
  assert.equal(CORE_COMPENDIUM.find((core) => core.number === 13)?.printings?.find((printing) => printing.number === 30)?.art, "/assets/bakucores/sets/aa/full/aa-30.webp");
  assert.ok(printings.every((printing) => printing.set === "Armored Alliance" && printing.art.endsWith(".webp")));
});

test("AA Core art uses the nearest available same-type front", () => {
  const available = new Set([...Array.from({ length: 33 }, (_, i) => i + 1), 35, 36, 38, 41, 43, 47, 48, 54, 55, 56, 57, 58, 59, 60, 62, 63, 64, 73, 75, 76, 78, 79]);
  const entries = CORES.flatMap((core) => [
    ...(core.set === "Armored Alliance" ? [{ number: core.number, type: core.type, art: core.art }] : []),
    ...(core.printings ?? []).map((printing) => ({ number: printing.number, type: core.type, art: printing.art })),
  ]);
  assert.equal(entries.length, 79);
  for (const entry of entries) {
    const closest = entries.filter((other) => other.type === entry.type && available.has(other.number))
      .sort((a, b) => Math.abs(a.number - entry.number) - Math.abs(b.number - entry.number) || a.number - b.number)[0];
    assert.ok(closest);
    assert.equal(entry.art, `/assets/bakucores/sets/aa/full/aa-${String(closest.number).padStart(2, "0")}.webp`);
    const asset = fileURLToPath(new URL(`../public${entry.art}`, import.meta.url));
    assert.equal(existsSync(asset), true, `missing AA art for Core ${entry.number}`);
  }
});

test("AA Baku-Gear reductions and Fusion bonuses affect runtime calculations", () => {
  const state = createMatch("AA-CORE-TEST", "bo1", [
    makePlayer("a", "Alpha", STARTER_DECKS[0]),
    makePlayer("b", "Beta", STARTER_DECKS[1]),
  ]);
  const owner = state.players[0];
  const bakugan = owner.bakugan.find((candidate) => candidate.fusionCharacter) ?? owner.bakugan[0];
  const otherBakugan = owner.bakugan.find((candidate) => candidate.id !== bakugan.id)!;
  const gear = CARDS.find((card) => card.type === "Baku-Gear" && typeof card.cost === "number")!;
  const baseline = cardCostBreakdown(state, owner.id, gear, { targetBakuganId: bakugan.id });
  const gearCore = { ...aaCores.find((core) => core.number === 1)!, id: "aa-1-held" };
  state.placements.push({ playerId: owner.id, core: gearCore, cell: "aa-1-cell", order: 1, attachedTo: bakugan.id });
  bakugan.heldCoreCells = ["aa-1-cell"];
  const reduced = cardCostBreakdown(state, owner.id, gear, { targetBakuganId: bakugan.id });
  const unrelatedTarget = cardCostBreakdown(state, owner.id, gear, { targetBakuganId: otherBakugan.id });
  const undeclaredTarget = cardCostBreakdown(state, owner.id, gear);
  assert.equal(reduced.reductions - baseline.reductions, 2);
  assert.equal(unrelatedTarget.reductions, baseline.reductions);
  assert.equal(undeclaredTarget.reductions, baseline.reductions);

  bakugan.fused = true;
  const beforeFusion = evaluateBakuganCharacteristics(state, bakugan, owner);
  const fusionCore = { ...aaCores.find((core) => core.number === 70)!, id: "aa-70-held" };
  state.placements.push({ playerId: owner.id, core: fusionCore, cell: "aa-70-cell", order: 2, attachedTo: bakugan.id });
  bakugan.heldCoreCells.push("aa-70-cell");
  const afterFusion = evaluateBakuganCharacteristics(state, bakugan, owner);
  assert.equal(afterFusion.damage - beforeFusion.damage, 5);
});
