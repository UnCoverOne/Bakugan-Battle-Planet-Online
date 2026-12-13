import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AccountDatabase } from "../lib/account-server";
import {
  defaultAsManaged,
  listPublishedPatches,
  normalizePatch,
  saveManagedPatch,
  patchHistory,
  listManagedPatches,
} from "../lib/patch-notes-server";
import { WEBSITE_PATCHES } from "../lib/content/website-updates";
import { APPLICATION_VERSION } from "../lib/content/versions";

const original = defaultAsManaged(WEBSITE_PATCHES.find((p) => p.version === "1.0.0")!);
test("imported images survive renames and reordering, but never return after removal", () => {
  const patch = structuredClone(original);
  assert.equal(patch.sections.flatMap((s) => s.changes.flatMap((c) => c.images ?? [])).length, 6);
  patch.sections[0].title = "Renamed";
  patch.sections.reverse();
  const saved = normalizePatch(patch);
  const home = saved.sections.at(-1)!;
  assert.equal(home.changes.at(-1)?.images?.[0].src, "/updates/1.0.0/home-legacy.webp");
  home.changes.pop();
  assert.deepEqual(normalizePatch(saved).sections, saved.sections);
});
test("block validation rejects unsafe sources, incomplete comparisons and truncation", () => {
  const article = (change: object) =>
    normalizePatch({ ...original, sections: [{ title: "Overview", changes: [change] }] });
  assert.throws(
    () => article({ type: "image", images: [{ src: "javascript:alert(1)" }] }),
    /Invalid patch image/,
  );
  assert.throws(() => article({ type: "comparison", images: [] }), /alternative text/);
  assert.throws(() => article({ type: "paragraph", explanation: "X".repeat(8001) }), /8000/);
  assert.throws(() => article({ type: "textComparison", before: "a" }), /both/);
  for (const type of ["paragraph", "notice", "list", "heading", "textComparison"])
    assert.equal(
      article({ type, explanation: "body", title: "Title", before: "a", after: "b" }).sections[0].changes[0]
        .type,
      type,
    );
});

test("draft isolation, optimistic revisions, archive and restoration use real SQLite statements", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT)");
  function prepare(query: string) {
    const stmt = () => sql.prepare(query);
    let values: SQLInputValue[] = [];
    return {
      bind(...args: SQLInputValue[]) {
        values = args;
        return this;
      },
      first: async () => stmt().get(...values),
      all: async () => ({ results: stmt().all(...values) }),
      run: () => ({ meta: stmt().run(...values) }),
    };
  }
  const db = {
    prepare,
    batch: async (items: ReturnType<typeof prepare>[]) => items.map((s) => s.run()),
  } as unknown as AccountDatabase;
  const live = async () => (await listPublishedPatches(db)).find((p) => p.version === "1.0.0");
  const save = (value: typeof original) => saveManagedPatch(db, value, "admin", value.revision);
  const draft = await save({ ...original, title: "Private", status: "draft" });
  assert.equal((await live())?.title, original.title);
  const managed = await listManagedPatches(db);
  assert.equal(managed[0].version, APPLICATION_VERSION);
  assert.equal(managed.find((patch) => patch.version === original.version)?.title, "Private");
  const revised = await save({ ...draft, title: "Revised" });
  assert.equal((await live())?.title, original.title);
  await assert.rejects(save(draft), /changed elsewhere/);
  const publicPost = await save({ ...revised, status: "published" });
  assert.equal((await live())?.title, "Revised");
  const history = await patchHistory(db, original.version, 0);
  assert.ok(history.patch);
  const restore = await save({ ...history.patch, revision: publicPost.revision, status: "draft" });
  assert.equal((await live())?.title, "Revised");
  const restored = await save({ ...restore, status: "published" });
  assert.equal((await live())?.title, original.title);
  await save({ ...restored, status: "archived" });
  assert.equal(await live(), undefined);
  assert.equal((await patchHistory(db, original.version)).history?.length, 6);
  sql.close();
});
