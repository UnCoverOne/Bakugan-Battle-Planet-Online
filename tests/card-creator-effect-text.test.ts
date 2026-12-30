import assert from "node:assert/strict";
import { test } from "node:test";
import { effectDocumentFromRuns, effectRunsFromDocument, effectTextLength, effectTokens, EFFECT_TEXT_LIMIT } from "../lib/card-creator/effect-text";

test("card effect formatting preserves real marks, literal asterisks, symbols and breaks", () => {
  const doc = { type: "doc", content: [
    { type: "paragraph", content: [
      { type: "text", text: "Bold", marks: [{ type: "bold" }] },
      { type: "text", text: " and " },
      { type: "text", text: "both", marks: [{ type: "italic" }, { type: "bold" }] },
      { type: "hardBreak" },
      { type: "text", text: "* literal * ", marks: [{ type: "italic" }] },
      { type: "cardSymbol", attrs: { token: "[Damage Rating]" } },
    ] },
    { type: "paragraph", content: [] },
    { type: "paragraph", content: [{ type: "text", text: "End" }] },
  ] };
  const expected = [
    { text: "Bold", bold: true }, { text: " and " }, { text: "both", bold: true, italic: true },
    { text: "\n" }, { text: "* literal * ", italic: true }, { text: "[Damage Rating]", symbol: true },
    { text: "\n\nEnd" },
  ];
  assert.deepEqual(effectRunsFromDocument(doc), expected);
  assert.deepEqual(effectRunsFromDocument(effectDocumentFromRuns(expected)), expected);
});

test("card effect length counts actual text and complete game tokens, not formatting syntax", () => {
  assert.equal(effectTextLength([{ text: "*", bold: true }, { text: "[FT]", symbol: true }, { text: "\n" }]), 6);
  assert.equal(effectTextLength([{ text: "a".repeat(EFFECT_TEXT_LIMIT), italic: true }]), EFFECT_TEXT_LIMIT);
  assert.deepEqual(effectRunsFromDocument(effectDocumentFromRuns([])), []);
});

test("renderer tokenization preserves literal asterisks and recognizes adjacent game tokens", () => {
  assert.deepEqual(effectTokens("**x**[FT]<fusion>\r\n*"), ["**x**", "[FT]", "<fusion>", "\n", "*"]);
  assert.deepEqual(effectTokens("one two"), ["one", " ", "two"]);
});
