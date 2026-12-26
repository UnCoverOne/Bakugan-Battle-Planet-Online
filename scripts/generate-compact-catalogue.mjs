import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const source = path.resolve("lib/catalog.generated.json");
const target = path.resolve("lib/catalog.compact.generated.json");
const records = JSON.parse(readFileSync(source, "utf8"));
if (!Array.isArray(records) || !records.length) throw Error("Expected source card records.");
const keys = Object.keys(records[0]);
if (records.some((record) => !record || JSON.stringify(Object.keys(record)) !== JSON.stringify(keys))) {
  throw Error("Source cards have inconsistent object layouts.");
}
const rows = records.map((record) => keys.map((key) => record[key]));
const output = JSON.stringify({ keys, rows }) + "\n";
const restored = rows.map((row) => Object.fromEntries(keys.map((key, index) => [key, row[index]])));
if (JSON.stringify(restored) !== JSON.stringify(records)) throw Error("Catalogue roundtrip changed card data.");
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== output) throw Error("Compact catalogue is stale. Run npm run catalogue:compact.");
  console.log("Compact catalogue is current and lossless.");
} else {
  writeFileSync(target, output);
  console.log("Generated " + rows.length + " compact Battle Brawlers records.");
}
