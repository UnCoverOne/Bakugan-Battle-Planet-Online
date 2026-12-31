import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertSilentBaseline, clientAssetDigest, MANIFEST_FILE, resolveRollout } from "./rollout.mjs";

const client = "dist/client";
const manifest = JSON.parse(readFileSync(join(client, MANIFEST_FILE), "utf8"));
const expected = resolveRollout();
if (manifest.buildId === "development") throw Error("Publishing requires an identifiable Git or CI build");
for (const [key, value] of Object.entries(expected)) {
  if (manifest[key] !== value) throw Error(`Rollout artifact is stale: ${key}; rebuild before deploying`);
}
if (manifest.mode === "silent") {
  if (manifest.assetDigest !== clientAssetDigest(client)) throw Error("Rollout artifact changed after build");
  const origin = "https://battleplanet.eu";
  async function get(path) {
    const response = await fetch(`${origin}${path}?rollout=${encodeURIComponent(manifest.buildId)}`, {
      cache: "no-store", headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(15_000), redirect: "error",
    });
    if (!response.ok) throw Error(`Silent rollout blocked: unable to verify production ${path} (${response.status})`);
    return response.json();
  }
  const [version, baseline] = await Promise.all([get("/api/version"), get(`/${MANIFEST_FILE}`)]);
  assertSilentBaseline(manifest, version, baseline);
}
console.log(`Rollout verification passed (${manifest.mode})`);
