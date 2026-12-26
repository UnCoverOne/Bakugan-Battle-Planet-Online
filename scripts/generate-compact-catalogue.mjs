import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = file => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const meta = read("content/sets.json");
const schema = read("content/card-catalogue.schema.json");
const check = process.argv.includes("--check");
function fail(message) { throw new Error(message); }
function emit(file, value) {
  const target = path.join(root, file);
  if (check) {
    if (readFileSync(target, "utf8") !== value) fail(file + " is stale. Run npm run catalogue:compact.");
  } else writeFileSync(target, value);
}
function validateValue(value, spec, label) {
  if (spec.oneOf) {
    let successes = 0;
    for (const variant of spec.oneOf) {
      try { validateValue(value, variant, label); successes++; } catch { /* try the next variant */ }
    }
    if (successes !== 1) fail(label + ": invalid value");
    return;
  }
  if (spec.const !== undefined && value !== spec.const) fail(label + ": invalid constant");
  if (spec.enum && !spec.enum.includes(value)) fail(label + ": invalid enum");
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const types = Array.isArray(spec.type) ? spec.type : [spec.type];
  if (spec.type && !types.includes(actual) && !(types.includes("integer") && Number.isInteger(value))) fail(label + ": invalid type");
  if (actual === "string" && ((spec.minLength && value.length < spec.minLength) || (spec.pattern && !new RegExp(spec.pattern).test(value)))) fail(label + ": invalid string");
  if (actual === "number" && (spec.minimum !== undefined && value < spec.minimum)) fail(label + ": out of range");
  if (actual === "array") {
    if (spec.minItems !== undefined && value.length < spec.minItems) fail(label + ": too few items");
    if (spec.uniqueItems && new Set(value).size !== value.length) fail(label + ": duplicate items");
    if (spec.items) value.forEach((item, i) => validateValue(item, spec.items, label + "[" + i + "]"));
  }
  if (actual === "object") {
    for (const key of spec.required ?? []) if (!Object.hasOwn(value, key)) fail(label + ": missing " + key);
    for (const key of Object.keys(value)) {
      if (spec.properties?.[key]) validateValue(value[key], spec.properties[key], label + "." + key);
      else if (spec.additionalProperties === false) fail(label + ": unknown field " + key);
    }
  }
}

const setKeys = Object.keys(meta.sets);
for (const order of [meta.catalogueOrder, meta.displayOrder]) {
  if (order.length !== setKeys.length || new Set(order).size !== setKeys.length || order.some(code => !meta.sets[code])) fail("Set ordering must contain every registered set exactly once.");
}
const ids = new Set();
const counts = {};
const records = meta.catalogueOrder.flatMap(code => {
  const set = meta.sets[code];
  if (!/^[A-Z0-9]+$/.test(code) || !set.name || !Number.isInteger(set.collectorTotal) || set.collectorTotal < 1) fail("Invalid set metadata: " + code);
  const cards = read("content/cards/" + code.toLowerCase() + ".json");
  validateValue(cards, schema, code);
  if (cards.length !== set.recordCount) fail(code + ": unexpected record count");
  for (const card of cards) {
    if (!card.id.startsWith(code.toLowerCase() + "-") || ids.has(card.id) || card.number > set.collectorTotal) fail("Invalid or duplicate printing: " + card.id);
    ids.add(card.id);
    counts[card.type] = (counts[card.type] ?? 0) + 1;
  }
  return cards;
});
for (const type of new Set([...Object.keys(counts), ...Object.keys(meta.typeCounts)])) {
  if (counts[type] !== meta.typeCounts[type]) fail("Unexpected " + type + " count");
}

// Every optional-field layout is preserved. Dictionary entries compress frequent
// strings without changing their type; literal strings beginning with ~ escape it.
const frequencies = new Map();
function count(value) {
  if (Array.isArray(value)) value.forEach(count);
  else if (typeof value === "string") frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
}
for (const card of records) Object.values(card).forEach(count);
const strings = [...frequencies].filter(([value, n]) => n >= 3 && value.length >= 5)
  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([value]) => value);
const dictionary = new Map(strings.map((value, i) => [value, i]));
function encode(value) {
  if (Array.isArray(value)) return value.map(encode);
  if (typeof value !== "string") return value;
  const index = dictionary.get(value);
  return index !== undefined ? "~" + index : value.startsWith("~") ? "~" + value : value;
}
function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (typeof value !== "string" || !value.startsWith("~")) return value;
  return value.startsWith("~~") ? value.slice(1) : strings[Number(value.slice(1))];
}
const layouts = [];
const layoutIds = new Map();
const rows = records.map(card => {
  const keys = Object.keys(card);
  const signature = JSON.stringify(keys);
  if (!layoutIds.has(signature)) {
    layoutIds.set(signature, layouts.length);
    layouts.push(keys);
  }
  return [layoutIds.get(signature), ...keys.map(key => {
    if (key === "art") {
      const prefix = "/assets/cards/sets/" + card.id.split("-")[0] + "/full/" + card.id;
      if (card.art === prefix + ".webp") return "~aw";
      if (card.art === prefix + ".svg") return "~as";
    }
    return encode(card[key]);
  })];
});
const restored = rows.map(([layout, ...values]) => {
  const keys = layouts[layout];
  const id = decode(values[keys.indexOf("id")]);
  return Object.fromEntries(keys.map((key, i) => {
    const value = values[i];
    if (key === "art" && (value === "~aw" || value === "~as")) return [key, "/assets/cards/sets/" + id.split("-")[0] + "/full/" + id + (value === "~aw" ? ".webp" : ".svg")];
    return [key, decode(value)];
  }));
});
if (JSON.stringify(restored) !== JSON.stringify(records)) fail("Compact catalogue roundtrip changed card data.");
emit("lib/catalog.compact.generated.json", JSON.stringify({ strings, layouts, rows }) + "\n");

const declaration = "// Generated by npm run catalogue:compact from content/sets.json. Do not edit.\n";
const info = meta.displayOrder.map(code => "  " + code + ": Object.freeze(" + JSON.stringify({code, name:meta.sets[code].name,collectorTotal:meta.sets[code].collectorTotal}) + " as const),").join("\n");
emit("lib/content/card-sets.generated.ts", declaration +
  "export const CARD_SET_CODES = Object.freeze(" + JSON.stringify(meta.displayOrder) + " as const);\n" +
  "export type CardSetCode = (typeof CARD_SET_CODES)[number];\n" +
  "export const CARD_SET_INFO = Object.freeze({\n" + info + "\n});\n" +
  "export const CARD_SET_POLICY = " + JSON.stringify(meta.sets, null, 2) + " as const;\n" +
  "export const EXPECTED_TYPE_COUNTS = " + JSON.stringify(meta.typeCounts, null, 2) + " as const;\n" +
  "export const CATALOGUE_SET_ORDER = " + JSON.stringify(meta.catalogueOrder) + " as const;\n");
console.log((check ? "Validated " : "Generated ") + records.length + " card records across " + setKeys.length + " sets.");
