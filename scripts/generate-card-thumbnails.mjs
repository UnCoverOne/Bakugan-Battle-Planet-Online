import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("../", import.meta.url));
const version = 1;
const imageName = /\.(webp|svg)$/;
const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="224"><rect width="160" height="224" rx="7" fill="white"/></svg>');

// Match Git's blob IDs so the initial manifest can use the existing pairs
// without decoding or rewriting the entire card collection.
function fingerprint(bytes) {
  return createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
}

async function readOptional(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function atomicWrite(path, bytes) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, bytes);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function generate(name, bytes) {
  if (name.endsWith(".svg")) return bytes;
  return sharp(bytes)
    .rotate()
    .resize(160, 224, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: "lanczos3",
    })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .webp({ quality: 84, alphaQuality: 100, effort: 4 })
    .toBuffer();
}

function serialize(entries) {
  const lines = Object.keys(entries).sort().map(key =>
    "    " + JSON.stringify(key) + ": " + JSON.stringify(entries[key]));
  return '{\n  "version": ' + version + ',\n  "entries": {\n' +
    lines.join(",\n") + '\n  }\n}\n';
}

export async function regenerateCardThumbnails({
  assetsRoot = join(root, "public/assets/cards/sets"),
  manifestPath = join(root, "scripts/card-thumbnail-sources.json"),
  force = false,
} = {}) {
  const saved = await readOptional(manifestPath);
  const old = saved ? JSON.parse(saved.toString("utf8")) : null;
  const previous = !force && old?.version === version ? old.entries ?? {} : {};
  const entries = Object.create(null);
  const stats = { generated: 0, unchanged: 0, removed: 0 };
  for (const set of (await readdir(assetsRoot, { withFileTypes: true })).filter(item => item.isDirectory())) {
    const fullDir = join(assetsRoot, set.name, "full");
    const thumbDir = join(assetsRoot, set.name, "thumb");
    // A missing full directory is unexpected; never silently wipe its thumbs.
    const sources = (await readdir(fullDir, { withFileTypes: true }))
      .filter(item => item.isFile() && imageName.test(item.name))
      .map(item => item.name).sort();
    const names = new Set(sources);
    await mkdir(thumbDir, { recursive: true });
    // Limit simultaneous image decoding and file reads on small CI machines.
    for (let offset = 0; offset < sources.length; offset += 6) {
      await Promise.all(sources.slice(offset, offset + 6).map(async name => {
        const key = set.name + "/" + name;
        const path = join(thumbDir, name);
        const [full, thumb] = await Promise.all([
          readFile(join(fullDir, name)), readOptional(path),
        ]);
        const fullHash = fingerprint(full);
        const thumbHash = thumb ? fingerprint(thumb) : null;
        const before = previous[key];
        if (thumbHash && before?.[0] === fullHash && before?.[1] === thumbHash) {
          entries[key] = [fullHash, thumbHash];
          stats.unchanged++;
          return;
        }
        const output = await generate(name, full);
        const outputHash = fingerprint(output);
        if (thumbHash !== outputHash) await atomicWrite(path, output);
        entries[key] = [fullHash, outputHash];
        stats.generated++;
      }));
    }
    for (const item of await readdir(thumbDir, { withFileTypes: true })) {
      if (item.isFile() && imageName.test(item.name) && !names.has(item.name)) {
        await rm(join(thumbDir, item.name));
        stats.removed++;
      }
    }
  }
  const next = serialize(entries);
  if (!saved || saved.toString("utf8") !== next) {
    await mkdir(dirname(manifestPath), { recursive: true });
    await atomicWrite(manifestPath, next);
  }
  return stats;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await regenerateCardThumbnails({ force: process.argv.includes("--force") });
  console.log("Card thumbnails:", result);
}
