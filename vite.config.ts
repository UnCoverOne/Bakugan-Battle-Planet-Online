import vinext from "vinext";
import { defineConfig } from "vite";
import { assetRevisions } from "./scripts/asset-revisions.mjs";
import { resolveRollout } from "./scripts/rollout.mjs";
import { fileURLToPath } from "node:url";

const r2: string | null = null;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  // vinext already enables `nodejs_compat` for the RSC worker. Repeating it
  // here makes recent Miniflare releases reject the local worker before Vite
  // can start ("Compatibility flag specified multiple times").
  // D1 is declared once in wrangler.jsonc. Duplicating DB here causes
  // wrangler preview to reject the generated dist/server/wrangler.json.
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command }) => {
  const { buildId, compatibilityId } = resolveRollout(process.cwd(), process.env, command === "build");
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    define: {
      __BBP_BUILD_ID__: JSON.stringify(buildId),
      __BBP_COMPATIBILITY_ID__: JSON.stringify(compatibilityId),
      __BBP_ASSET_REVISIONS__: JSON.stringify(assetRevisions(fileURLToPath(new URL("./public/assets", import.meta.url)))),
    },
    worker: { format: "es" as const },
    server: {
      host: "0.0.0.0",
      allowedHosts: ["terminal.local"],
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});

