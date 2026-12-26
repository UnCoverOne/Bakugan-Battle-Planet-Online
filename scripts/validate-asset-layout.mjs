import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = new URL("../public/assets/", import.meta.url);
const path = (p) => new URL(p, root);
for (const legacy of ["cards/full/", "cards/thumb/", "cores/", "core-backs/", "home/", "logo.png", "card-back.png", "burst.jpg", "playmat.webp", "playmat-pyrus.webp", "aquos.png", "darkus.png", "pyrus.png", "ventus.png"]) {
  assert.ok(!existsSync(path(legacy)), `Legacy asset layout: ${legacy}`);
}
const sets = readdirSync(path("cards/sets/"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
for (const { name } of sets) {
  const setRoot = path(`cards/sets/${name}/`);
  for (const variant of ["full", "thumb"]) {
    const other = variant === "full" ? "thumb" : "full";
    const files = readdirSync(new URL(variant + "/", setRoot));
    for (const file of files) {
      assert.ok(file.startsWith(name + "-"), `Invalid printing asset name: ${name}/${variant}/${file}`);
      assert.ok(existsSync(new URL(join(other, file), setRoot)), `Missing ${other} for ${name}/${file}`);
    }
  }
}
console.log(`Validated ${sets.length} canonical card-set directories and full/thumbnail pairs.`);
