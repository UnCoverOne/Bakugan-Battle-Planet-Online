import assert from "node:assert/strict";
import test from "node:test";
import { normalizePatch } from "../lib/patch-notes-server";
import { WEBSITE_UPDATE, websitePatchHref } from "../lib/content/website-updates";

test("bundled patch has a stable detail URL",()=>{
  assert.equal(websitePatchHref(WEBSITE_UPDATE),`/updates/${WEBSITE_UPDATE.version}`);
});

test("structured patch normalizes rich change entries",()=>{
  const patch=normalizePatch({
    version:"0.4.1",title:"Balance changes",summary:"Examples",status:"draft",
    sections:[{id:"balance",title:"Balance",changes:[{
      id:"a",type:"card",title:"Adjust card",elementId:"card-1",
      before:"600 B",after:"800 B",explanation:"Improved balance.",classification:"buff",
    }]}],
  });
  assert.equal(patch.sections[0].changes[0].type,"card");
  assert.equal(patch.sections[0].changes[0].before,"600 B");
  assert.equal(patch.sections[0].changes[0].classification,"buff");
});

test("publishing empty patch entries is rejected",()=>{
  assert.throws(()=>normalizePatch({
    version:"0.4.2",title:"No changes",status:"published",
    sections:[{title:"Changes",changes:[]}],
  }),/at least one described change/i);
});

test("invalid version identifiers are rejected",()=>{
  assert.throws(()=>normalizePatch({version:"../../admin",title:"Nope"}),/semantic version/);
});

test("unknown change types are safely normalized",()=>{
  const patch=normalizePatch({
    version:"0.4.1",title:"Unknown",status:"draft",
    sections:[{title:"General",changes:[{type:"something-else",title:"Example",classification:"bad"}]}],
  });
  assert.equal(patch.sections[0].changes[0].type,"general");
  assert.equal(patch.sections[0].changes[0].classification,"adjustment");
});

import { readFileSync } from "node:fs";
import { adjacentPatches, matchesPatch, numericPatchComparison, patchDate, patchSearchText } from "../lib/patch-notes-presentation";

test("patch archive search includes historical change text and catalogue names", () => {
  const patch = normalizePatch({ version: "0.4.1", title: "Balance", sections: [{ title: "Cards", changes: [{ title: "Adjust effect", before: "Draw three", after: "Draw two" }] }] });
  const search = patchSearchText(patch, () => "Dragonoid");
  assert.ok(matchesPatch(search, "dragonoid draw"));
  assert.ok(matchesPatch(search, "v0.4.1"));
  assert.ok(!matchesPatch(search, "unrelated"));
  assert.equal(patchDate(null), null);
  assert.equal(patchDate("invalid"), null);
});

test("adjacent patch links follow the supplied public release order", () => {
  const patches = ["0.5.0", "0.4.2", "0.4.1"].map(version => normalizePatch({ version, title: version }));
  assert.equal(adjacentPatches(patches, "0.4.2").newer?.version, "0.5.0");
  assert.equal(adjacentPatches(patches, "0.4.2").older?.version, "0.4.1");
  assert.equal(adjacentPatches(patches, "0.5.0").newer, undefined);
  assert.deepEqual(adjacentPatches(patches, "9.0.0"), {});
});

test("patch notes reuse Compendium contents and enforce single-line preview headings", () => {
  const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const article = read("components/routes/PatchArticleContents.tsx");
  assert.match(article, /<CompendiumSidebar/);
  assert.match(article, /<ContentsNavigation/);
  assert.match(article, /ReferenceChrome\.module\.css/);
  const css = read("app/(workspace)/updates/page.module.css");
  assert.match(css, /\.previewHeading h3\{[^}]*white-space:nowrap/);
  assert.match(css, /\.previewTitle\{[^}]*text-overflow:ellipsis/);
  const archive = read("components/routes/PatchArchive.tsx");
  assert.match(archive, /visible\.map\(patch => <Link/);
  assert.match(archive, /data-latest=\{patch.latest\}/);
});

test("numeric comparisons only interpret matching scalar values", () => {
  assert.deepEqual(numericPatchComparison("B-Power: 400 B", "B-Power: 500 B"), { label: "B-Power", before: "400 B", after: "500 B" });
  assert.equal(numericPatchComparison("Draw 3 cards.", "Draw 2 cards."), null);
  assert.equal(numericPatchComparison("400 B", "4 damage"), null);
  assert.equal(numericPatchComparison("400", ""), null);
});

import {constrainView,fitScale,zoomImage,swipeDirection} from "../components/media/imageViewerGeometry";
test("image viewer fits original pixels, bounds pan, zooms around the cursor and detects horizontal swipes",()=>{
  const image={width:1600,height:900},viewport={width:800,height:450};
  assert.equal(fitScale(image,viewport),.5);
  assert.equal(fitScale({width:10,height:10},viewport),1);
  assert.deepEqual(constrainView({scale:.1,x:100,y:-100},image,viewport),{scale:.5,x:0,y:0});
  assert.deepEqual(constrainView({scale:1,x:900,y:-900},image,viewport),{scale:1,x:400,y:-225});
  assert.deepEqual(zoomImage({scale:.5,x:0,y:0},1,{x:100,y:50},image,viewport),{scale:1,x:-100,y:-50});
  assert.equal(constrainView({scale:12,x:0,y:0},image,viewport).scale,4);
  assert.equal(swipeDirection({x:100,y:0},{x:20,y:10}),1);
  assert.equal(swipeDirection({x:20,y:0},{x:100,y:10}),-1);
  assert.equal(swipeDirection({x:20,y:0},{x:100,y:100}),0);
});

import {articleKey,articleHref,articleTypeLabel} from "../lib/patch-notes-presentation";
test("release and patch notes have independent identities and stable legacy URLs",()=>{
  const base={version:"1.2.0",title:"New release"};
  const patch=normalizePatch(base),release=normalizePatch({...base,articleType:"release"});
  assert.equal(articleKey(patch),"1.2.0");
  assert.equal(articleHref(patch),"/updates/1.2.0");
  assert.equal(articleKey(release),"release-1.2.0");
  assert.equal(articleHref(release),"/updates/release-1.2.0");
  assert.equal(articleTypeLabel(release.articleType),"Release Notes");
  assert.throws(()=>normalizePatch({...base,articleType:"other"}),/Invalid article type/);
  assert.throws(()=>normalizePatch({...base,cover:{src:"javascript:alert(1)"}}),/Invalid patch image/);
});

import {compareArticleVersions,hotfixParentVersion,nextHotfixVersion} from "../lib/patch-notes-presentation";
test("hotfix articles have their own URL, parent and numbering",()=>{
  const hotfix=normalizePatch({articleType:"hotfix",parentVersion:"1.2.0",version:"1.2.0.1",title:"Corrections"});
  assert.equal(articleKey(hotfix),"hotfix-1.2.0.1");
  assert.equal(articleHref(hotfix),"/updates/hotfix-1.2.0.1");
  assert.equal(articleTypeLabel(hotfix.articleType),"Hotfix");
  assert.equal(hotfixParentVersion(hotfix.version),"1.2.0");
  assert.equal(hotfix.parentVersion,"1.2.0");
  assert.ok(compareArticleVersions("1.2.0.10","1.2.0.9")>0);
  assert.equal(nextHotfixVersion("1.2.0",[hotfix,{...hotfix,version:"1.2.0.3"}]),"1.2.0.4");
  assert.throws(()=>normalizePatch({...hotfix,parentVersion:"1.2.1"}),/parent Patch/);
  assert.throws(()=>normalizePatch({...hotfix,version:"1.2.0.0"}),/semantic version/);
  assert.throws(()=>normalizePatch({...hotfix,version:"1.2.0-hf.1"}),/semantic version/);
  assert.throws(()=>normalizePatch({version:"1.2.0.1",title:"Ordinary patch"}),/semantic version/);
});
test("hotfixes are distinct in archive filtering and excluded from homepage featuring",()=>{
  const archive=readFileSync(new URL("../components/routes/PatchArchive.tsx",import.meta.url),"utf8");
  const homepage=readFileSync(new URL("../app/api/updates/route.ts",import.meta.url),"utf8");
  assert.match(archive,/\["all","release","patch","hotfix"\]/);
  assert.match(homepage,/articleType!=="hotfix"/);
});

import {articleValueComparison,partitionArticleComparisons} from "../lib/article-change-layout";
import type {ArticleComparison} from "../lib/patch-rich-text";
const statComparison:ArticleComparison={title:"B-Power",mode:"value",before:"300 B",after:"700 B",beforeLabel:"Before",afterLabel:"After",highlight:true};
test("catalogue stat comparisons resolve native symbol units and retain custom values",()=>{
  const b={title:"B-Power",before:"300",after:"700",token:"[B]"};
  assert.deepEqual(articleValueComparison(statComparison),b);
  assert.deepEqual(articleValueComparison({...statComparison,mode:"text",title:""}),b);
  assert.deepEqual(articleValueComparison({...statComparison,title:"",before:"300 [B]",after:"700 [B]"}),b);
  assert.deepEqual(articleValueComparison({...statComparison,title:"Damage Rating",before:"3 D",after:"4 D"}),{title:"Damage",before:"3",after:"4",token:"[Damage Rating]"});
  assert.deepEqual(articleValueComparison({...statComparison,title:"Energy cost",before:"3",after:"2"}),{title:"Energy cost",before:"3",after:"2",token:"[Energy]"});
  assert.deepEqual(articleValueComparison({...statComparison,title:"Publication",before:"Draft",after:"Live"}),{title:"Publication",before:"Draft",after:"Live",token:undefined});
  assert.equal(articleValueComparison({...statComparison,mode:"text",before:"Draw 1 card",after:"Draw 2 cards"}),null);
  assert.equal(articleValueComparison({...statComparison,mode:"image"}),null);
  assert.equal(articleValueComparison({...statComparison,mode:"text",beforeRich:[{tag:"text",text:"300 B"}]}),null);
  assert.equal(articleValueComparison({...statComparison,before:""}),null);
  assert.equal(articleValueComparison({...statComparison,before:"Long description ".repeat(8)}),null);
});
test("mixed catalogue changes separate stats and details without changing image indices",()=>{
  const effect:ArticleComparison={...statComparison,title:"",mode:"text",before:"Draw one card.",after:"Draw two cards."};
  const image:ArticleComparison={...statComparison,mode:"image",images:[{src:"/before.webp",alt:"Before",caption:""}]};
  const damage:ArticleComparison={...statComparison,title:"Damage",before:"3 D",after:"4 D"};
  const result=partitionArticleComparisons([effect,statComparison,image,damage]);
  assert.deepEqual(result.values.map(e=>e.index),[1,3]);
  assert.deepEqual(result.details.map(e=>e.index),[0,2]);
  assert.deepEqual(partitionArticleComparisons([statComparison]).details,[]);
  assert.deepEqual(partitionArticleComparisons([effect]).values,[]);
  assert.deepEqual(partitionArticleComparisons([]),{values:[],details:[]});
});
