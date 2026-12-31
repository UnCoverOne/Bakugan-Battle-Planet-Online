import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const ROLLOUT_FILE = "rollout.json";
export const MANIFEST_FILE = "bbp-rollout-manifest.json";
export const SILENT_STYLESHEET = "silent-ui.css";
const SHA = /^[a-f0-9]{40}$/i;
const ID = /^[a-z0-9._-]{1,48}$/i;
const git = (args, root) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const readJson = path => JSON.parse(readFileSync(path, "utf8"));

// A narrow opt-in: no shared runtime, engine, API, catalogue, dependency,
// migration, service-worker or configuration changes can be silent.
export function isSilentPath(path) {
  return path === ROLLOUT_FILE || path === `public/${SILENT_STYLESHEET}`
    || /^(?:docs\/[^\n]+\.md|tests\/[^\n]+\.test\.(?:ts|mjs))$/.test(path)
    || /^(?:app\/\(workspace\)\/updates\/[^\n]+|components\/routes\/(?:WebsiteUpdatesStrip|ContentsNavigation)[^/]*|components\/application\/SiteNavigation[^/]*)\.module\.css$/.test(path);
}

export function validateSilentPaths(paths) {
  const blocked = paths.filter(path => !isSilentPath(path));
  if (blocked.length) throw Error(`Silent rollout blocked: incompatible or unreviewed paths: ${blocked.join(", ")}`);
}

export function resolveRollout(root = process.cwd(), env = process.env, allowSilent = true) {
  let head;
  try { head = git(["rev-parse", "HEAD"], root); } catch { /* local preview */ }
  const buildId = String(env.CF_PAGES_COMMIT_SHA ?? env.GITHUB_SHA ?? env.BUILD_ID ?? head ?? "development").slice(0, 24);
  const standard = { mode: "standard", buildId, compatibilityId: buildId, baseBuildId: null };
  if (!allowSilent) return standard;
  const configPath = join(root, ROLLOUT_FILE);
  if (!existsSync(configPath)) return standard;
  const config = readJson(configPath);
  if (config.mode === "standard") return standard;
  if (config.mode !== "silent" || !SHA.test(config.baseCommit ?? "") || !ID.test(config.compatibilityId ?? "") || config.compatibilityId === "development") {
    throw Error("Invalid silent rollout declaration");
  }
  if (!head || !SHA.test(head)) throw Error("Silent rollout requires a Git checkout");
  if (buildId !== head.slice(0,24)) throw Error("Silent rollout requires the exact Git HEAD build identity");
  // The declaration applies to precisely one direct child of the reviewed base.
  // An inherited declaration is a standard rollout, not an implicit opt-in.
  let previous;
  try { previous = git(["rev-parse", "HEAD^"], root); }
  catch { throw Error("Silent rollout requires the parent commit; fetch sufficient Git history"); }
  if (previous !== config.baseCommit) {
    let previousConfig;
    try { previousConfig = JSON.parse(git(["show", `HEAD^:${ROLLOUT_FILE}`], root)); } catch { /* missing declaration */ }
    if (JSON.stringify(previousConfig) === JSON.stringify(config)) return standard;
    throw Error("Silent rollout baseCommit must equal the immediate parent of HEAD");
  }
  if (git(["rev-list", "--parents", "-n", "1", "HEAD"], root).split(" ").length !== 2) throw Error("Silent rollout must be a single-parent commit");
  if (git(["status", "--porcelain", "--untracked-files=no"], root)) throw Error("Silent rollout requires a clean tracked working tree");
  // Disable rename detection so both sides of any rename are checked.
  const changed = git(["diff", "--no-renames", "--name-only", "HEAD^", "HEAD"], root).split("\n").filter(Boolean);
  if (!changed.includes(ROLLOUT_FILE)) return standard;
  validateSilentPaths(changed);
  return { mode: "silent", buildId, compatibilityId: config.compatibilityId, baseBuildId: previous.slice(0,24) };
}

// Hash the actual browser artifact, including lazy chunks, CSS, fonts and
// framework manifests. Only the deliberately stable cosmetic stylesheet and
// this deployment-only metadata are excluded, plus non-runtime source maps.
// Public media are source-guarded above; avoid rehashing their large payloads.
export function clientAssetDigest(root) {
  const hash = createHash("sha256");
  function walk(dir, prefix = "") {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) { walk(join(dir, entry.name), `${path}/`); continue; }
      if (!entry.isFile()) throw Error(`Unexpected client artifact entry: ${path}`);
      if (path === MANIFEST_FILE || path === SILENT_STYLESHEET || path.endsWith(".map")) continue;
      hash.update(path).update("\0");
      if (!/^(?:assets|updates)\/.*\.(?:webp|png|jpe?g|gif|avif|mp3|ogg|wav|mp4)$/i.test(path)) {
        hash.update(createHash("sha256").update(readFileSync(join(dir, entry.name))).digest());
      }
      hash.update("\0");
    }
  }
  walk(root);
  return hash.digest("hex");
}

export function assertSilentBaseline(candidate, liveVersion, liveManifest) {
  if (candidate.mode !== "silent") return;
  if (liveVersion?.buildId !== candidate.baseBuildId || liveManifest?.buildId !== candidate.baseBuildId) {
    throw Error("Silent rollout blocked: production no longer matches the declared base build");
  }
  if (liveVersion.compatibilityId !== candidate.compatibilityId || liveManifest.compatibilityId !== candidate.compatibilityId) {
    throw Error("Silent rollout blocked: client compatibility ID differs from production");
  }
  if (!/^[a-f0-9]{64}$/.test(candidate.assetDigest ?? "") || candidate.assetDigest !== liveManifest.assetDigest) {
    throw Error("Silent rollout blocked: the browser runtime asset set changed; use a standard deployment");
  }
}
