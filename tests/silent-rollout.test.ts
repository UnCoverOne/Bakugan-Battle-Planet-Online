import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { hasClientCompatibilityMismatch } from "../lib/client-status";
import { assertSilentBaseline, clientAssetDigest, resolveRollout, validateSilentPaths } from "../scripts/rollout.mjs";

test("same compatibility allows any number of silent build changes; legacy rollback remains safe", () => {
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "build-b", compatibilityId: "epoch-a" }), false);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "build-c", compatibilityId: "epoch-a" }), false);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "build-d", compatibilityId: "epoch-d" }), true);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", { buildId: "old-build" }), true);
  assert.equal(hasClientCompatibilityMismatch("epoch-a", {}), false);
});

test("silent path validation defaults to prohibiting runtime and release changes", () => {
  validateSilentPaths(["rollout.json", "public/silent-ui.css", "components/application/SiteNavigation.module.css"]);
  for (const path of ["worker/index.ts", "lib/game.ts", "app/api/version/route.ts", "release.json", "package.json", "public/sw.js", "public/assets/cards/changed.webp", "migrations/0099.sql"]) {
    assert.throws(() => validateSilentPaths([path]), /Silent rollout blocked/);
  }
});

test("runtime assets, including lazy chunks, must be identical without retaining history", () => {
  const root = mkdtempSync(join(tmpdir(), "bbp-rollout-"));
  try {
    mkdirSync(join(root, "chunks"));
    writeFileSync(join(root, "chunks/late.js"), "export const value = 1");
    writeFileSync(join(root, "silent-ui.css"), "a { color: red }");
    const digest = clientAssetDigest(root);
    writeFileSync(join(root, "silent-ui.css"), "a { color: blue }");
    assert.equal(clientAssetDigest(root), digest);
    writeFileSync(join(root, "chunks/late.js"), "export const value = 2");
    assert.notEqual(clientAssetDigest(root), digest);
    writeFileSync(join(root, "chunks/late.js"), "export const value = 1");
    rmSync(join(root, "chunks/late.js"));
    assert.notEqual(clientAssetDigest(root), digest);
    const live = { buildId: "base", compatibilityId: "epoch", assetDigest: digest };
    const candidate = { mode: "silent", buildId: "next", baseBuildId: "base", compatibilityId: "epoch", assetDigest: digest };
    assert.doesNotThrow(() => assertSilentBaseline(candidate, live, live));
    assert.throws(() => assertSilentBaseline(candidate, {...live, buildId: "different"}, live), /base build/);
    assert.throws(() => assertSilentBaseline(candidate, live, {...live, compatibilityId: "different"}), /compatibility ID/);
    assert.throws(() => assertSilentBaseline(candidate, live, {...live, assetDigest: "different"}), /asset set changed/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("silent rollout declaration is single-use and bound to the exact reviewed parent", () => {
  const root = mkdtempSync(join(tmpdir(), "bbp-rollout-git-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    git("init", "-q"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.invalid");
    writeFileSync(join(root, "rollout.json"), '{"mode":"standard"}');
    git("add", "."); git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    const standard = resolveRollout(root, { NODE_ENV: "test" });
    assert.equal(standard.compatibilityId, base.slice(0, 24));
    writeFileSync(join(root, "rollout.json"), JSON.stringify({ mode: "silent", baseCommit: base, compatibilityId: standard.compatibilityId }));
    mkdirSync(join(root, "public")); writeFileSync(join(root, "public/silent-ui.css"), "body {} ");
    git("add", "."); git("commit", "-qm", "silent");
    const silent = resolveRollout(root, { NODE_ENV: "test" });
    assert.equal(silent.mode, "silent"); assert.equal(silent.compatibilityId, standard.compatibilityId); assert.notEqual(silent.buildId, standard.buildId);
    writeFileSync(join(root, "public/silent-ui.css"), "body {color:red}");
    git("add", "."); git("commit", "-qm", "undeclared");
    assert.equal(resolveRollout(root, { NODE_ENV: "test" }).mode, "standard");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("client registers the service worker with compatibility identity and reports mismatches only", () => {
  const client = readFileSync(new URL("../components/AssetFreshness.tsx", import.meta.url), "utf8");
  assert.match(client, /sw\.js\?compatibility=\$\{encodeURIComponent\(COMPATIBILITY_ID\)\}/);
  assert.match(client, /if \(!active \|\| !hasClientCompatibilityMismatch\(COMPATIBILITY_ID, result\)\) return;/);
  assert.ok(client.indexOf("hasClientCompatibilityMismatch(COMPATIBILITY_ID, result)") < client.indexOf("await clearOldApplicationCaches()"));
});
