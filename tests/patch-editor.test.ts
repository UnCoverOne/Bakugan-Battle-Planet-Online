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
} from "../lib/patch-notes-server";
import { WEBSITE_PATCHES } from "../lib/content/website-updates";
import {articleKey,articleVersionKey,articleHref} from "../lib/patch-notes-presentation";
import { acknowledgeDraftSave, upgradeArticle } from "../lib/patch-editor-model";
import {coverFraming,coverGeometry,framingVariables} from "../lib/article-framing";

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
  // Deployment versions and administrator-authored articles are independent.
  assert.deepEqual(managed.map(patch => patch.version), WEBSITE_PATCHES.map(patch => patch.version));
  assert.equal(managed[0].version, WEBSITE_PATCHES[0].version);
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
  const archived=(await listManagedPatches(db)).find(p=>p.version===original.version)!;
  await deleteManagedArticle(db,original.version,archived.revision,"admin");
  assert.equal((await listManagedPatches(db)).find(p=>p.version===original.version),undefined);
  assert.equal(await live(),undefined);
  assert.equal((await patchHistory(db,original.version)).history?.length,0);
  await assert.rejects(save(archived),/changed elsewhere/);
  const release=await saveManagedPatch(db,{...original,articleId:undefined,articleType:"release",title:"Release",status:"draft",version:"1.0.1"},"admin",0);
  const published=await saveManagedPatch(db,{...release,status:"published"},"admin",release.revision);
  assert.equal((await listPublishedPatches(db)).filter(p=>p.version==="1.0.1").length,2);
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
  // A published article may be reassigned without changing its resource ID,
  // URLs, publication date, or the live copy until explicitly published.
  const base={...original,articleId:undefined,articleType:"release" as const,version:"2.0.0",
    status:"draft" as const,title:"Reassign me",publishedAt:"2026-01-02T00:00:00.000Z",
    sections:[{id:"section",title:"Overview",changes:[{...original.sections[0].changes[0],explanation:"Details"}]}]};
  const first=await saveManagedPatch(db,base,"admin",0);
  const firstLive=await saveManagedPatch(db,{...first,status:"published"},"admin",first.revision);
  const moved=await saveManagedPatch(db,{...firstLive,status:"draft",articleType:"patch",version:"2.0.1"},"admin",firstLive.revision);
  assert.equal(articleKey(moved),articleKey(firstLive));
  assert.equal(articleHref(moved),articleHref(firstLive));
  assert.equal(articleVersionKey(moved),"2.0.1");
  assert.equal((await listPublishedPatches(db)).find(p=>articleKey(p)===articleKey(moved))?.version,"2.0.0");
  assert.equal((await listManagedPatches(db)).find(p=>articleKey(p)===articleKey(moved))?.version,"2.0.1");
  await assert.rejects(saveManagedPatch(db,base,"admin",0),/already exists/);
  await assert.rejects(saveManagedPatch(db,{...base,articleType:"patch",version:"2.0.1"},"admin",0),/already exists/);
  await assert.rejects(saveManagedPatch(db,{...moved,version:"1.0.1"},"admin",moved.revision),/already exists/);
  const movedLive=await saveManagedPatch(db,{...moved,status:"published"},"admin",moved.revision);
  assert.equal(movedLive.publishedAt,firstLive.publishedAt);
  assert.deepEqual(movedLive.sections,firstLive.sections);
  assert.equal((await listPublishedPatches(db)).find(p=>articleKey(p)===articleKey(movedLive))?.version,"2.0.1");
  const oldRevision=await patchHistory(db,articleKey(movedLive),firstLive.revision);
  assert.equal(oldRevision.patch?.version,"2.0.0");
  assert.equal(oldRevision.patch?.articleType,"release");
  assert.equal(articleKey(oldRevision.patch!),articleKey(movedLive));
  const reuse=await saveManagedPatch(db,base,"admin",0);
  assert.notEqual(articleKey(reuse),articleKey(movedLive),"The old link must not be reassigned.");
  assert.equal(articleVersionKey(reuse),"release-2.0.0");
  sql.close();
});

test("hotfix requires an existing published parent before publication",async()=>{
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT)");
  function prepare(query:string){let values:SQLInputValue[]=[];return {bind(...args:SQLInputValue[]){values=args;return this;},first:async()=>sql.prepare(query).get(...values),all:async()=>({results:sql.prepare(query).all(...values)}),run:()=>({meta:sql.prepare(query).run(...values)})};}
  const db={prepare,batch:async(items:ReturnType<typeof prepare>[])=>items.map(x=>x.run())} as unknown as AccountDatabase;
  const base={articleType:"hotfix",parentVersion:"1.0.0",version:"1.0.0.1",title:"Correct issue",status:"draft",sections:[{title:"Bug Fixes",changes:[{type:"fix",title:"Correct issue",explanation:"Resolved.",classification:"fix"}]}]};
  await assert.rejects(saveManagedPatch(db,{...base,parentVersion:"2.0.0",version:"2.0.0.1"},"admin",0),/Parent Patch does not exist/);
  const saved=await saveManagedPatch(db,base,"admin",0);
  assert.equal(saved.parentVersion,"1.0.0");
  const live=await saveManagedPatch(db,{...saved,status:"published"},"admin",saved.revision);
  assert.ok((await listPublishedPatches(db)).some(p=>p.articleType==="hotfix"));
  await assert.rejects(saveManagedPatch(db,{...original,version:"1.0.2",status:"draft"},"admin",0),/Reassign this Patch/);
  const archived=await saveManagedPatch(db,{...live,status:"archived"},"admin",live.revision);
  await deleteManagedArticle(db,"hotfix-1.0.0.1",archived.revision,"admin");
  sql.close();
});

test("version two editorial blocks preserve rich text, references and galleries", () => {
  const img={src:"/updates/1.0.0/home-legacy.webp",alt:"Home screen",caption:"Before"};
  const result=normalizePatch({...original,format:2,summaryRich:[{tag:"p",children:[{tag:"text",text:"Summary"}]}],bannerMode:"cover",sections:[{title:"Overview",changes:[
    {type:"richText",rich:[{tag:"p",children:[{tag:"strong",children:[{tag:"text",text:"Update"}]},{tag:"a",href:"javascript:alert(1)",children:[{tag:"text",text:" Safe text"}]}]}]},
    {type:"references",references:[{kind:"card",id:"av-5"},{kind:"card",id:"av-5"},{kind:"core",id:"core-1"}],presentation:"artwork"},
    {type:"media",images:[img,img,img,img],columns:4,uniform:true},
    {type:"catalogueChange",references:[{kind:"card",id:"av-5"}],comparisons:[{mode:"text",before:"Old ability",after:"New ability",highlight:true}]},
  ]}]});
  assert.equal(result.format,2);
  assert.equal(result.summary,"Summary");
  assert.equal(result.sections[0].changes[1].references?.length,2);
  assert.equal(result.sections[0].changes[2].images?.length,4);
  assert.equal(result.sections[0].changes[3].comparisons?.[0].before,"Old ability");
  assert.equal(JSON.stringify(result).includes("javascript:"),false);
  assert.deepEqual(normalizePatch(result).sections,result.sections);
  assert.throws(()=>normalizePatch({...original,format:2,sections:[{title:"Empty",changes:[{type:"richText",rich:[{tag:"h3",children:[{tag:"text",text:"Heading only"}]}]}]}]}),/described change/);
});

test("formatted before and after text persists as independent snapshots",()=>{
  const rich=[{tag:"p",children:[{tag:"strong",children:[{tag:"text",text:"Historical effect"}]}]}];
  const result=normalizePatch({...original,format:2,sections:[{title:"Comparison",changes:[{type:"compare",comparisons:[{mode:"text",beforeRich:rich,after:"New effect"}]}]}]});
  assert.equal(result.sections[0].changes[0].comparisons?.[0].before,"Historical effect");
  assert.deepEqual(result.sections[0].changes[0].comparisons?.[0].beforeRich,rich);
});


test("background draft acknowledgement preserves live editor content and advances revision", () => {
  const submitted = upgradeArticle(structuredClone(original));
  const current = { ...submitted, title: "Typed while saving", sections: [...submitted.sections, {id:"new", title:"New section", changes:[]}] };
  const saved = { ...submitted, articleId:"1.0.0", revision:7, status:"draft" as const, hasLive:true, updatedAt:123, updatedBy:"admin" };
  const acknowledged = acknowledgeDraftSave(current, saved);
  assert.equal(acknowledged.title, current.title);
  assert.equal(acknowledged.sections, current.sections, "editor content must retain its identity");
  assert.equal(acknowledged.summaryRich, current.summaryRich);
  assert.equal(acknowledged.revision,7);
  assert.equal(acknowledged.articleId,"1.0.0");
  assert.equal(acknowledged.status,"draft");
  assert.equal(acknowledged.hasLive,true);
  assert.equal(acknowledged.updatedAt,123);
  assert.equal(acknowledged.updatedBy,"admin");
});

test("rich formatting round trips through the editor document and sanitizer", async () => {
  const {toTiptapDocument,fromTiptapDocument}=await import("../lib/patch-tiptap-format");
  const {cleanRichText,richPlainText}=await import("../lib/patch-rich-text");
  const input=cleanRichText([
    {tag:"h3",children:[{tag:"text",text:"Title"}]},
    {tag:"p",attrs:{align:"center",lineHeight:1.5,indent:2},children:[
      {tag:"span",attrs:{color:"#4389e8",fontSize:18,fontFamily:"serif"},children:[{tag:"strong",children:[{tag:"text",text:"Hello"}]}]},
      {tag:"reference",reference:{kind:"card",id:"BB-001"}},
    ]},
    {tag:"aside",attrs:{notice:"warning"},children:[{tag:"p",children:[{tag:"text",text:"Warning"}]}]},
  ]);
  const output=fromTiptapDocument(toTiptapDocument(input));
  assert.deepEqual(output,input);
  assert.equal(richPlainText(output),richPlainText(input));
  assert.deepEqual(cleanRichText([{tag:"span",attrs:{color:"url(javascript:bad)",fontSize:200,fontFamily:"evil"},children:[{tag:"text",text:"Safe"}]}]),[{tag:"span",children:[{tag:"text",text:"Safe"}]}]);
});

test("cover framing preserves both axes and clamps invalid ranges", () => {
  const framed=normalizePatch({...original,bannerPosition:25,bannerPositionX:75});
  assert.equal(framed.bannerPosition,25);
  assert.equal(framed.bannerPositionX,75);
  assert.equal(normalizePatch({...original,bannerPositionX:150}).bannerPositionX,100);
  assert.equal(normalizePatch({...original,bannerPositionX:-10}).bannerPositionX,0);
  assert.equal(normalizePatch({...original,bannerPositionX:NaN}).bannerPositionX,undefined);
  assert.equal(normalizePatch(original).bannerPositionX,undefined);
});

test("article framing stores independent thumbnail controls and inherits legacy banner positions",()=>{
  const inherited=normalizePatch({...original,bannerPosition:20,bannerPositionX:90});
  assert.deepEqual(coverFraming(inherited,"thumbnail"),{x:90,y:20,zoom:100});
  const framed=normalizePatch({...inherited,bannerZoom:175,thumbnailFraming:{x:10,y:30,zoom:140}});
  assert.deepEqual(coverFraming(framed),{x:90,y:20,zoom:175});
  assert.deepEqual(coverFraming(framed,"thumbnail"),{x:10,y:30,zoom:140});
  assert.deepEqual(normalizePatch({...framed,bannerZoom:500,thumbnailFraming:{x:-2,y:200,zoom:1}}).thumbnailFraming,{x:0,y:100,zoom:100});
  assert.equal(normalizePatch({...framed,bannerZoom:NaN}).bannerZoom,undefined);
  assert.equal(normalizePatch({...framed,thumbnailFraming:{x:50,y:"invalid",zoom:100}}).thumbnailFraming,undefined);
  assert.equal(normalizePatch({...framed,bannerZoom:500}).bannerZoom,250);
  assert.deepEqual(framingVariables(coverFraming(framed)),{"--frame-x":"90%","--frame-y":"20%","--frame-zoom":"175%"});
});
test("cover geometry never leaves blank image edges at any supported crop",()=>{
  for(const image of [{width:1800,height:600},{width:600,height:1800}])
    for(const frame of [{width:1248,height:380},{width:358,height:180},{width:297,height:124}])
      for(const x of [0,50,100])for(const y of [0,50,100])for(const zoom of [100,150,250]){
        const g=coverGeometry(image,frame,{x,y,zoom});
        assert.ok(g.left<=0&&g.top<=0&&g.left+g.width>=frame.width-1e-8&&g.top+g.height>=frame.height-1e-8);
      }
});
