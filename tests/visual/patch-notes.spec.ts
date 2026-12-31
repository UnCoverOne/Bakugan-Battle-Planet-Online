import { expect, test } from "@playwright/test";
import { hydrateAdministrator } from "./fixtures/admin-hydration";
import type { ManagedPatch } from "../../lib/patch-notes-server";

test("patch archive uses one non-wrapping preview per release and opens a separate article", async ({ page }) => {
  await page.goto("/updates");
  await expect(page.getByRole("heading", { name: "Website Updates", exact: true })).toBeVisible();
  const previews = page.locator("a[data-latest]");
  await expect(previews.first()).toBeVisible();
  await expect(page.locator('a[data-latest="true"]')).toHaveCount(1);
  const heading = previews.first().locator("h3");
  expect(await heading.evaluate(node => getComputedStyle(node).whiteSpace)).toBe("nowrap");
  const href = await previews.first().getAttribute("href");
  expect(href).toMatch(/^\/updates\/[^/]+$/);
  await previews.first().click();
  await expect(page).toHaveURL(url => url.pathname === href);
  await expect(page.getByRole("link", { name: "All updates", exact: true })).toBeVisible();
  await expect(page.locator("article")).toBeVisible();
});

test("patch article shares the Compendium desktop rail and mobile contents dialog", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/updates");
  await page.locator('a[data-latest="true"]').click();
  const panel = page.locator("[data-compendium-sidebar]");
  const mobile = page.viewportSize()!.width <= 900;
  const trigger = page.getByRole("button", { name: /^(Show|Hide) contents$/ });
  if (mobile) {
    await expect(panel).not.toBeVisible();
    await trigger.click();
    await expect(page.getByRole("dialog", { name: "Contents" })).toBeVisible();
  } else {
    await expect(panel).toBeVisible();
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await expect(panel).toBeVisible();
  }
  const link = panel.locator("[data-contents-link]").first();
  const hash = await link.getAttribute("href");
  await link.click();
  await expect.poll(() => new URL(page.url()).hash).toBe(hash);
  if (mobile) await expect(panel).not.toBeVisible();
});

test("article image viewer stays in place, navigates and returns focus",async({page})=>{
  await page.goto("/updates/1.0.0");
  const trigger=page.locator("[data-image-viewer-trigger]").first();
  await expect(trigger).toBeVisible();
  await trigger.scrollIntoViewIfNeeded();
  const url=page.url(),tabs=page.context().pages().length;
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Image viewer"});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("img")).toBeVisible();
  const firstSrc=await dialog.getByRole("img").getAttribute("src");
  await expect(dialog.getByRole("button",{name:"Zoom in",exact:true})).toBeEnabled();
  await dialog.getByRole("button",{name:"Zoom in",exact:true}).click();
  await expect(dialog.locator("[data-image-viewport]")).toHaveAttribute("data-zoomed","true");
  await dialog.getByRole("button",{name:"Fit",exact:true}).click();
  await expect(dialog.locator("[data-image-viewport]")).not.toHaveAttribute("data-zoomed","true");
  await dialog.getByRole("button",{name:"Next image",exact:true}).click();
  await expect(dialog.getByRole("img")).not.toHaveAttribute("src",firstSrc!);
  await page.keyboard.press("ArrowLeft");
  await expect(dialog.getByRole("img")).toHaveAttribute("src",firstSrc!);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(page.url()).toBe(url);
  expect(page.context().pages()).toHaveLength(tabs);
});

test("update archive offers independent article type filters",async({page})=>{
  await page.goto("/updates");
  const release=page.getByRole("button",{name:"Release Notes",exact:true});
  const patch=page.getByRole("button",{name:"Patch Notes",exact:true});
  await release.click();await expect(release).toHaveAttribute("aria-pressed","true");
  await patch.click();await expect(patch).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"All Updates",exact:true}).click();
  await expect(page.getByRole("button",{name:"All Updates",exact:true})).toHaveAttribute("aria-pressed","true");
});


test("draft autosave keeps paragraph styling, focus, selection and subsequent edits", async ({page}) => {
  test.setTimeout(45000);
  await page.setViewportSize({width:1440,height:900});
  await hydrateAdministrator(page);
  const draft: ManagedPatch = {
    articleId:"9.9.9", articleType:"patch", version:"9.9.9", title:"Autosave fixture", summary:"", summaryRich:[],
    status:"draft", revision:1, format:2, publishedAt:null, updatedAt:1, updatedBy:"admin",
    sections:[{id:"section",title:"Changes",changes:[{id:"text",type:"richText",title:"",elementId:"",before:"",after:"",explanation:"",classification:"adjustment",
      rich:[{tag:"p",children:[{tag:"text",text:"Paragraph"}]},{tag:"ul",children:[{tag:"li",children:[{tag:"text",text:"List item"}]}]}]}]}]
  };
  const requests: {patch:ManagedPatch;expectedRevision:number}[] = [];
  let releaseFirst = () => {};
  const firstResponse = new Promise<void>(resolve => { releaseFirst = resolve; });
  await page.route(url=>url.pathname==="/api/admin/patch-notes",async route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{patches:[draft],elements:[]}});
    const body=route.request().postDataJSON() as {patch:ManagedPatch;expectedRevision:number};
    requests.push(body);
    if(requests.length===1)await firstResponse;
    return route.fulfill({json:{patch:{...body.patch,revision:body.expectedRevision+1,updatedAt:Date.now(),updatedBy:"admin"}}});
  });
  await page.goto("/updates");
  await page.getByRole("button",{name:"Manage Articles"}).click();
  const dialog=page.getByRole("dialog",{name:"Website Updates"});
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el=>el.parentElement===document.body)).toBe(true);
  await dialog.getByRole("button",{name:/Autosave fixture/}).click();
  await dialog.getByRole("button",{name:"Edit sections"}).click();
  await dialog.getByRole("button",{name:"Edit Section text"}).click();
  const editor=dialog.getByRole("textbox",{name:"Section text"});
  const status=dialog.locator("[data-save-state]");
  // Tiptap wraps list text in its own paragraph and may add a trailing paragraph.
  const paragraph=editor.locator(":scope > p").first();
  await expect(paragraph).toHaveText("Paragraph");
  const typography=(el:Element)=>{const style=getComputedStyle(el);return [style.color,style.fontSize,style.fontFamily,style.lineHeight];};
  expect(await paragraph.evaluate(typography)).toEqual(await editor.locator("li > p").evaluate(typography));
  await paragraph.click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" first");
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
  const before=await editor.boundingBox();
  try {
    await expect.poll(()=>requests.length).toBe(1);
    await expect(status).toHaveAttribute("data-save-state","saving");
    await expect(editor).toBeFocused();
    await expect(editor).toHaveAttribute("contenteditable","true");
    await page.keyboard.insertText(" second");
    expect(await editor.boundingBox()).toEqual(before);
  } finally { releaseFirst(); }
  await expect.poll(()=>requests.length).toBe(2);
  await expect(status).toHaveAttribute("data-save-state","saved");
  expect(requests[1].expectedRevision).toBe(2);
  expect(JSON.stringify(requests[1].patch.sections)).toContain("Paragraph first second");
  await expect(editor).toBeFocused();
  await expect(paragraph).toHaveText("Paragraph first second");
  expect(await editor.boundingBox()).toEqual(before);
  const expectedTypography=await paragraph.evaluate(typography);
  await dialog.getByRole("button",{name:"Preview",exact:true}).click();
  const rendered=dialog.getByText("Paragraph first second",{exact:true});
  await expect(rendered).toBeVisible();
  expect(await rendered.evaluate(typography)).toEqual(expectedTypography);
});

test("article framing previews reference dimensions and saves independent thumbnail crops",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await hydrateAdministrator(page);
  const coverSrc="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456078"/></svg>');
  const draft:ManagedPatch={articleId:"9.9.9",articleType:"patch",version:"9.9.9",title:"Cover framing fixture",summary:"",summaryRich:[],status:"draft",revision:1,format:2,publishedAt:null,updatedAt:1,updatedBy:"admin",sections:[],cover:{src:coverSrc,alt:"Cover artwork",caption:""},bannerMode:"overlay",bannerPosition:20,bannerPositionX:75};
  const requests:ManagedPatch[]=[];
  await page.route(url=>url.pathname==="/api/admin/patch-notes",async route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{patches:[draft],elements:[]}});
    const body=route.request().postDataJSON() as {patch:ManagedPatch;expectedRevision:number};
    requests.push(body.patch);
    return route.fulfill({json:{patch:{...body.patch,revision:body.expectedRevision+1,updatedAt:Date.now(),updatedBy:"admin"}}});
  });
  await page.goto("/updates");
  await page.getByRole("button",{name:"Manage Articles"}).click();
  const editor=page.getByRole("dialog",{name:"Website Updates"});
  await editor.getByRole("button",{name:/Cover framing fixture/}).click();
  await editor.getByRole("button",{name:"Edit framing"}).click();
  const framing=page.getByRole("dialog",{name:"Frame cover artwork"});
  await expect(framing).toBeVisible();
  const frame=framing.locator("[data-article-image-frame]");
  await expect.poll(()=>frame.evaluate(el=>el.clientWidth)).toBe(1248);
  await framing.getByRole("button",{name:"Mobile",exact:true}).click();
  await expect.poll(()=>frame.evaluate(el=>el.clientWidth)).toBe(358);
  await framing.getByRole("slider",{name:"Zoom"}).press("End");
  await expect.poll(()=>frame.evaluate(el=>el.style.getPropertyValue("--frame-zoom"))).toBe("250%");
  await framing.getByRole("button",{name:"Article thumbnail"}).click();
  await expect(framing.getByRole("checkbox",{name:"Use banner framing"})).toBeChecked();
  await framing.getByRole("button",{name:"Reset framing"}).click();
  await expect(framing.getByRole("checkbox",{name:"Use banner framing"})).not.toBeChecked();
  await expect.poll(()=>frame.evaluate(el=>el.style.getPropertyValue("--frame-zoom"))).toBe("100%");
  await framing.getByRole("button",{name:"Apply framing"}).click();
  await expect(framing).not.toBeVisible();
  await expect.poll(()=>requests.at(-1)?.bannerZoom).toBe(250);
  expect(requests.at(-1)?.thumbnailFraming).toEqual({x:50,y:50,zoom:100});
  await editor.getByRole("button",{name:"Edit framing"}).click();
  await framing.getByRole("button",{name:"Reset framing"}).click();
  await framing.getByRole("button",{name:"Cancel",exact:true}).click();
  await editor.getByRole("button",{name:"Edit framing"}).click();
  await expect.poll(()=>framing.locator("[data-article-image-frame]").evaluate(el=>el.style.getPropertyValue("--frame-zoom"))).toBe("250%");
});

test("rich editor uses compact groups and stable anchored menus at desktop and mobile widths",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await hydrateAdministrator(page);
  const draft:ManagedPatch={articleId:"9.9.9",articleType:"patch",version:"9.9.9",title:"Toolbar fixture",summary:"Summary",summaryRich:[{tag:"p",children:[{tag:"text",text:"Summary"}]}],status:"draft",revision:1,format:2,publishedAt:null,updatedAt:1,updatedBy:"admin",sections:[{id:"section",title:"Changes",changes:[{id:"text",type:"richText",title:"",elementId:"",before:"",after:"",explanation:"",classification:"adjustment",rich:[{tag:"p",children:[{tag:"text",text:"Formatting fixture"}]}]}]}]};
  let current=draft;
  await page.route(url=>url.pathname==="/api/admin/patch-notes",async route=>{
    if(route.request().method()==="GET")return route.fulfill({json:{patches:[current],elements:[]}});
    const body=route.request().postDataJSON() as {patch:ManagedPatch;expectedRevision:number};
    current={...body.patch,revision:body.expectedRevision+1,updatedAt:Date.now(),updatedBy:"admin"};
    return route.fulfill({json:{patch:current}});
  });
  await page.goto("/updates");await page.getByRole("button",{name:"Manage Articles"}).click();
  const dialog=page.getByRole("dialog",{name:"Website Updates"});
  await dialog.getByRole("button",{name:/Toolbar fixture/}).click();
  await dialog.getByRole("button",{name:"Edit sections"}).click();
  await dialog.getByRole("button",{name:"Edit Section text"}).click();
  const editor=dialog.getByRole("textbox",{name:"Section text"});
  const toolbar=dialog.getByRole("toolbar",{name:"Text formatting"});
  await expect(toolbar).toBeVisible();
  expect(await toolbar.locator("select").count()).toBe(0);
  expect((await toolbar.boundingBox())!.height).toBeLessThan(110);
  await editor.click();await page.keyboard.press("Home");await page.keyboard.press("Shift+End");
  await toolbar.getByRole("button",{name:"Bold",exact:true}).click();
  await expect(editor.locator("strong")).toHaveText("Formatting fixture");
  const before=await editor.boundingBox();
  await toolbar.getByRole("button",{name:"Insert content"}).click();
  const insert=page.getByRole("dialog",{name:"Insert content"});
  await expect(insert).toBeVisible();
  await expect(insert.getByRole("button",{name:"Insert table"})).toBeVisible();
  expect(await editor.boundingBox()).toEqual(before);
  await page.keyboard.press("Escape");await expect(insert).not.toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(toolbar).toBeVisible();
  expect(await toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect((await toolbar.boundingBox())!.height).toBeLessThan(165);
  await editor.click();await page.keyboard.press("Home");await page.keyboard.press("Shift+End");
  await toolbar.getByRole("button",{name:"More formatting"}).click();
  const more=page.getByRole("dialog",{name:"More formatting"});
  await expect(more.getByRole("button",{name:"Font size"})).toBeVisible();
  await more.getByRole("button",{name:"Font size"}).click();
  const size=page.getByRole("dialog",{name:"Font size"});
  await size.getByRole("button",{name:"24px",exact:true}).click();
  await expect(size).not.toBeVisible();
  await expect(editor.locator("span[style*='font-size']")).toHaveText("Formatting fixture");
  await toolbar.getByRole("button",{name:"Expand editor"}).click();
  await expect(toolbar.getByRole("button",{name:"Exit expanded editor"})).toBeVisible();
  await toolbar.getByRole("button",{name:"Exit expanded editor"}).click();
  await expect(toolbar.getByRole("button",{name:"Expand editor"})).toBeVisible();
  await dialog.getByLabel("Navigate to section").selectOption("");
  await dialog.getByRole("button",{name:"Edit Article summary"}).click();
  const compactToolbar=dialog.locator("[data-editor-compact=true]").getByRole("toolbar",{name:"Text formatting"});
  await expect(compactToolbar).toBeVisible();
  await compactToolbar.getByRole("button",{name:"More formatting"}).click();
  await expect(page.getByRole("dialog",{name:"More formatting"}).getByRole("button",{name:"Font family"})).toBeVisible();
});

test("catalogue entries use single rows with compact stat and plain effect comparisons on desktop and mobile",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await hydrateAdministrator(page);
  const stat={title:"B-Power",mode:"value" as const,before:"300 B",after:"700 B",beforeLabel:"Before",afterLabel:"After",highlight:false};
  const damage={...stat,title:"Damage",mode:"text" as const,before:"3 D",after:"4 D"};
  const effect={title:"",mode:"text" as const,before:"When this Bakugan opens, it gets +100 [B].",after:"When this Bakugan opens, it gets +200 [B].",beforeLabel:"Before",afterLabel:"After",highlight:true};
  const changes=["bb-300","bb-251","sg-209"].map((id,i)=>({
    id:"card-"+i,type:"catalogueChange" as const,title:"",elementId:"",before:"",after:"",explanation:"",
    classification:i===1?"buff" as const:"fix" as const,references:[{kind:"card" as const,id}],showArt:true,showClassification:true,rich:[],
    comparisons:i===0?[stat]:i===1?[stat,damage,effect]:[{...effect,beforeRich:[{tag:"p" as const,children:[{tag:"text" as const,text:"[Victor]: Draw a card."}]}],afterRich:[{tag:"p" as const,children:[{tag:"text" as const,text:"[Victor]: Draw 2 cards."}]}]}]
  }));
  const draft:ManagedPatch={articleId:"9.9.9",articleType:"patch",version:"9.9.9",title:"Catalogue row fixture",summary:"",summaryRich:[],status:"draft",revision:1,format:2,publishedAt:null,updatedAt:1,updatedBy:"admin",sections:[{id:"section",title:"Character Card Stats",changes}]};
  await page.route(url=>url.pathname==="/api/admin/patch-notes",route=>route.fulfill({json:{patches:[draft],elements:[]}}));
  await page.goto("/updates");await page.getByRole("button",{name:"Manage Articles"}).click();
  const dialog=page.getByRole("dialog",{name:"Website Updates"});
  await dialog.getByRole("button",{name:/Catalogue row fixture/}).click();
  await dialog.getByRole("button",{name:"Preview",exact:true}).click();
  const cards=dialog.locator("[data-catalogue-change]");
  await expect(cards).toHaveCount(3);
  const single=cards.nth(0),mixed=cards.nth(1),effectOnly=cards.nth(2);
  await expect(single).toHaveAttribute("data-faction","aurelus");
  await expect(single.locator("span[data-classification=fix]")).toHaveText("Correction");
  await expect(single.locator("[data-value-transition]")).toHaveCount(1);
  await expect(single.locator("[data-catalogue-details]")).toHaveCount(0);
  await expect(single.locator("[data-value-transition] img[alt='B-Power']")).toBeVisible();
  await expect(mixed.locator("[data-value-transition]")).toHaveCount(2);
  await expect(mixed.locator("[data-value-transition] img[alt='Damage Rating']")).toBeVisible();
  const comparison=mixed.locator("[data-catalogue-comparison]");
  await expect(comparison.locator("h4")).toHaveText(["Before","After"]);
  await expect(comparison.locator("mark,s,del,svg")).toHaveCount(0);
  await expect(comparison.locator("img[alt='B-Power']")).toHaveCount(2);
  await expect(effectOnly.locator("[data-catalogue-stats]")).toHaveCount(0);
  await expect(effectOnly.locator("[data-catalogue-comparison] img[alt='Victor']")).toHaveCount(2);
  const fontSizes=()=>single.locator("[data-value-transition] strong").evaluateAll(els=>els.map(el=>getComputedStyle(el).fontSize));
  await expect.poll(fontSizes).toEqual(["18px","18px"]);
  const rows=()=>cards.evaluateAll(els=>els.every((el,i)=>i===0||el.getBoundingClientRect().top>=els[i-1].getBoundingClientRect().bottom-1));
  await expect.poll(rows).toBe(true);
  const columns=()=>comparison.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length);
  await expect.poll(columns).toBe(2);
  await expect.poll(()=>single.evaluate(el=>el.clientWidth<=760)).toBe(true);
  await expect.poll(()=>single.evaluate(el=>{
    const identity=el.querySelector("[data-catalogue-identity]")!,stats=el.querySelector("[data-catalogue-stats]")!,tag=el.querySelector("span[data-classification]")!;
    return stats.getBoundingClientRect().left>=identity.getBoundingClientRect().right-1&&tag.getBoundingClientRect().left>=stats.getBoundingClientRect().right-1;
  })).toBe(true);
  await dialog.getByRole("button",{name:"Mobile",exact:true}).click();
  await expect.poll(columns).toBe(1);
  await expect.poll(rows).toBe(true);
  await expect.poll(()=>cards.evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);
  await expect.poll(()=>single.evaluate(el=>{
    const identity=el.querySelector("[data-catalogue-identity]")!,stats=el.querySelector("[data-catalogue-stats]")!;
    return stats.getBoundingClientRect().top>=identity.getBoundingClientRect().bottom-1;
  })).toBe(true);
  await expect.poll(fontSizes).toEqual(["18px","18px"]);
});
