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
  deleteManagedArticle,
  getHomeUpdateArticles,
  listArticleAdministration,
  setHomeShowcase,
} from "../lib/patch-notes-server";
import { WEBSITE_PATCHES } from "../lib/content/website-updates";
import { APPLICATION_VERSION } from "../lib/content/versions";
import { articleKey } from "../lib/patch-notes-presentation";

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
  assert.equal((await getHomeUpdateArticles(db)).showcase?.version, APPLICATION_VERSION);
  await setHomeShowcase(db, original.version, "admin");
  assert.equal((await getHomeUpdateArticles(db)).showcase?.version, original.version);
  assert.equal((await getHomeUpdateArticles(db)).latest?.version, APPLICATION_VERSION);
  const draft = await save({ ...original, title: "Private", status: "draft" });
  assert.equal((await live())?.title, original.title);
  assert.equal((await getHomeUpdateArticles(db)).showcase?.title, original.title);
  const administration = await listArticleAdministration(db);
  assert.equal(administration.homeShowcaseArticleKey, original.version);
  assert.equal(administration.showcaseOptions.find((option) => articleKey(option) === original.version)?.title, original.title);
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
  assert.equal((await getHomeUpdateArticles(db)).showcase?.version, APPLICATION_VERSION);
  assert.equal((await listArticleAdministration(db)).homeShowcaseArticleKey, null);
  await assert.rejects(setHomeShowcase(db, original.version, "admin"), /published article/);
  assert.equal((await patchHistory(db, original.version)).history?.length, 6);
  const archived=(await listManagedPatches(db)).find(p=>p.version===original.version)!;
  await deleteManagedArticle(db,original.version,archived.revision,"admin");
  assert.equal((await listManagedPatches(db)).find(p=>p.version===original.version),undefined);
  assert.equal(await live(),undefined);
  assert.equal((await patchHistory(db,original.version)).history?.length,0);
  await assert.rejects(save(archived),/changed elsewhere/);
  const release=await saveManagedPatch(db,{...original,articleType:"release",title:"Release",status:"draft",version:"1.0.1"},"admin",0);
  await assert.rejects(setHomeShowcase(db, articleKey(release), "admin"), /published article/);
  const published=await saveManagedPatch(db,{...release,status:"published"},"admin",release.revision);
  assert.equal((await listPublishedPatches(db)).filter(p=>p.version==="1.0.1").length,2);
  await setHomeShowcase(db, articleKey(published), "admin");
  assert.equal((await getHomeUpdateArticles(db)).showcase?.articleType, "release");
  await setHomeShowcase(db, null, "admin");
  assert.equal((await getHomeUpdateArticles(db)).showcase?.articleType, "patch");
  await assert.rejects(deleteManagedArticle(db,"release-1.0.1",published.revision,"admin"),/Archive/);
  const liveDraft=await saveManagedPatch(db,{...published,status:"draft"},"admin",published.revision);
  await assert.rejects(deleteManagedArticle(db,"release-1.0.1",liveDraft.revision,"admin"),/Archive/);
  const releaseArchive=await saveManagedPatch(db,{...liveDraft,status:"archived"},"admin",liveDraft.revision);
  await assert.rejects(deleteManagedArticle(db,"release-1.0.1",liveDraft.revision,"admin"),/changed/);
  await deleteManagedArticle(db,"release-1.0.1",releaseArchive.revision,"admin");
  assert.equal((await listPublishedPatches(db)).filter(p=>p.version==="1.0.1").length,1);
  assert.equal((await patchHistory(db,"release-1.0.1")).history?.length,0);
  const recreated=await saveManagedPatch(db,{...release,status:"draft"},"admin",0);
  assert.ok(recreated.revision>releaseArchive.revision);
  await deleteManagedArticle(db,"release-1.0.1",recreated.revision,"admin");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM admin_audit_events WHERE action='Deleted article'").get()?.count,3);
  sql.close();
});
