import assert from "node:assert/strict";
import test from "node:test";
import { cardTypeMatches, getCardTypes } from "../lib/card-types";
import type { CardType } from "../lib/game";

test("functional card types preserve printed identity and hybrid membership", () => {
  const types: CardType[] = ["Action", "Flip", "Flip Hero", "Hero", "Baku-Gear", "Evo", "Character"];
  for (const actual of types) for (const required of types) {
    assert.equal(cardTypeMatches(actual, required), actual === required || (actual === "Flip Hero" && (required === "Flip" || required === "Hero")), actual + " / " + required);
  }
  assert.deepEqual(getCardTypes("Flip Hero"), ["Flip", "Hero"]);
  assert.equal(cardTypeMatches(undefined, "Hero"), false);
});

test("hybrid cards match either type without duplicating a play or selection", () => {
  const history: CardType[] = ["Flip Hero", "Action", "Hero"];
  assert.equal(history.filter(type => cardTypeMatches(type, "Hero")).length, 2);
  assert.equal(history.filter(type => cardTypeMatches(type, "Flip")).length, 1);
  assert.equal(history.filter(type => (["Hero", "Flip"] as CardType[]).some(required => cardTypeMatches(type, required))).length, 2);
});
