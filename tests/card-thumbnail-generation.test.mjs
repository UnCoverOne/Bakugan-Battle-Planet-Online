import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { regenerateCardThumbnails } from "../scripts/generate-card-thumbnails.mjs";

test("thumbnail synchronization follows the full files and skips unchanged pairs", async () => {
  const root = await mkdtemp(join(tmpdir(), "card-thumbnails-"));
  const assetsRoot = join(root, "sets");
  const full = join(assetsRoot, "bb", "full");
  const thumb = join(assetsRoot, "bb", "thumb");
  const manifestPath = join(root, "manifest.json");
  const run = () => regenerateCardThumbnails({ assetsRoot, manifestPath });
  const image = background => sharp({ create: { width: 400, height: 560, channels: 4, background } }).webp().toBuffer();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="224"><rect width="160" height="224" fill="red"/></svg>';
  try {
    await mkdir(full, { recursive: true });
    await mkdir(thumb, { recursive: true });
    await writeFile(join(full, "bb-1.webp"), await image("red"));
    await writeFile(join(full, "bb-2.svg"), svg);
    await writeFile(join(thumb, "orphan.webp"), await image("green"));
    assert.deepEqual(await run(), { generated: 2, unchanged: 0, removed: 1 });
    const output = join(thumb, "bb-1.webp");
    const first = await readFile(output);
    const metadata = await sharp(first).metadata();
    assert.equal(metadata.width, 160);
    assert.equal(metadata.height, 224);
    assert.equal(metadata.hasAlpha, true);
    assert.equal(await readFile(join(thumb, "bb-2.svg"), "utf8"), svg);
    await assert.rejects(stat(join(thumb, "orphan.webp")), { code: "ENOENT" });
    assert.deepEqual(await run(), { generated: 0, unchanged: 2, removed: 0 });
    await writeFile(join(full, "bb-1.webp"), await image("blue"));
    assert.deepEqual(await run(), { generated: 1, unchanged: 1, removed: 0 });
    assert.notDeepEqual(await readFile(output), first);
    await rm(output);
    assert.deepEqual(await run(), { generated: 1, unchanged: 1, removed: 0 });
    await rm(join(full, "bb-2.svg"));
    assert.deepEqual(await run(), { generated: 0, unchanged: 1, removed: 1 });
    await assert.rejects(stat(join(thumb, "bb-2.svg")), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
