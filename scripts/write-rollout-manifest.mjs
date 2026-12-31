import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { clientAssetDigest, MANIFEST_FILE, resolveRollout } from "./rollout.mjs";

const client = "dist/client";
const rollout = resolveRollout();
const manifest = { ...rollout, assetDigest: clientAssetDigest(client) };
writeFileSync(join(client, MANIFEST_FILE), JSON.stringify(manifest) + "\n");
console.log(`Rollout artifact: ${manifest.mode}, build ${manifest.buildId}, compatibility ${manifest.compatibilityId}`);
