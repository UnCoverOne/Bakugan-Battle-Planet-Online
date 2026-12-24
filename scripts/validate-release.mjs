import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const release = read("release.json");
const parse = value => {
  assert.match(value, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.([1-9]\d*))?$/);
  return value.split(".").map(Number);
};
const [a,b,c,h=0] = parse(release.version);
const [x,y,z,k=0] = parse(release.previousVersion);
const base = [a,b,c].join(".");
assert.equal(read("package.json").version, base);
const lock = read("package-lock.json");
assert.equal(lock.version, base);
assert.equal(lock.packages[""].version, base);
const valid = {
  hotfix: a===x && b===y && c===z && h===k+1,
  patch: a===x && b===y && c===z+1 && h===0,
  release: h===0 && c===0 && ((a===x && b===y+1) || (a===x+1 && b===0)),
};
assert.equal(valid[release.type], true, "Invalid release increment");
if (process.env.GITHUB_EVENT_NAME === "pull_request") {
  const event = read(process.env.GITHUB_EVENT_PATH);
  const pr = event.pull_request;
  if (pr.base.ref === "main") {
    const git = path => execFileSync("git", ["show", pr.base.sha+":"+path], {encoding:"utf8"});
    let previous;
    try { previous = JSON.parse(git("release.json")).version; }
    catch { previous = JSON.parse(git("package.json")).version; }
    assert.equal(release.previousVersion, previous);
    assert.equal(pr.head.ref, release.type+"/v"+release.version);
    const title = {hotfix:"Hotfix",patch:"Patch",release:"Major Update"}[release.type]+" v"+release.version;
    assert.equal(pr.title, title);
  }
}
console.log("Release validated:", release.version);
