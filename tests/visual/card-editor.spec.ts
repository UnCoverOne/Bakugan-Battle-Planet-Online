import {test,expect} from "@playwright/test";
import {hydrateAdministrator} from "./fixtures/admin-hydration";
import {readFile} from "node:fs/promises";

test("authenticated Compendium editor keeps printed symbols and authored rules in a local draft",async({page,context,baseURL},testInfo)=>{
 test.setTimeout(90000);
 // The local vinext/workerd bridge has returned compressed JSON without a
 // usable content-encoding header. Prefer identity encoding for this test.
 await context.setExtraHTTPHeaders({"Accept-Encoding":"identity"});
 await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
 await hydrateAdministrator(page);
 await page.goto("/compendium?card=bb-93");
 await page.getByRole("button",{name:"Edit Card",exact:true}).click({timeout:30000});
 const editor=page.getByRole("dialog",{name:/Edit Card/});
 await expect(editor.locator('[data-card-editor="bb-93"]')).toBeVisible({timeout:30000});
 await expect(editor.getByRole("tab",{name:"Properties",exact:true})).toBeVisible();
 await expect(editor.getByRole("img",{name:/Original scan/})).toBeVisible();
 const bounds=await editor.boundingBox();expect(bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);
 await editor.getByRole("tab",{name:"Printed Text"}).click();
 const text=editor.getByLabel("Printed effect",{exact:true});
 await text.fill("Fury: Draw 1. ");
 await text.evaluate((field:HTMLTextAreaElement)=>field.setSelectionRange(field.value.length,field.value.length));
 await editor.getByRole("button",{name:"Insert B-Power symbol",exact:true}).click();
 await expect(text).toHaveValue("Fury: Draw 1. [B]");
 await expect(editor.locator('[aria-label="Printed text discrepancies"]')).toContainText("Printed text differs");
 await editor.getByRole("tab",{name:"Rules",exact:true}).click();
 await expect(editor.getByRole("button",{name:"Add ability",exact:true})).toBeVisible();
 await editor.getByRole("button",{name:"Add ability",exact:true}).click();
 await editor.getByRole("region",{name:"Abilities",exact:true}).locator(":scope > details").nth(1).locator("summary").click();
 await expect(editor.getByRole("button",{name:"Remove ability 2",exact:true})).toBeVisible();
 const download=page.waitForEvent("download");
 await editor.getByRole("button",{name:"Export review bundle"}).click();
 const file=await download;
 const exported=JSON.parse(await readFile((await file.path())!,"utf8"));
 expect(exported.card.id).toBe("bb-93");expect(exported.card.effect).toContain("[B]");
 expect(exported.authoredRules.provenance.reviewed).toBe(false);
 expect(exported.authoredRules.abilities.length).toBeGreaterThan(1);
 await editor.getByRole("button",{name:"Save draft",exact:true}).click();
 await expect(editor.getByRole("status")).toContainText("Development draft saved");
 await testInfo.attach("card-editor-"+testInfo.project.name,{body:await page.screenshot(),contentType:"image/png"});
 await editor.getByRole("button",{name:"Close dialog"}).click();
 await page.getByRole("button",{name:"Edit Card",exact:true}).click();
 await expect(page.getByRole("dialog",{name:/Edit Card/}).getByRole("status")).toContainText("Restored local draft");
 const actual=await page.request.get("/api/admin?section=card-editor&id=bb-93",{headers:{"Accept-Encoding":"identity"}});expect(actual.ok()).toBe(true);
 expect((await actual.json()).card.effect).not.toBe("Fury: Draw 1. [B]");
 await page.goto("/tools/card-editor");await expect(page).toHaveURL(/\/compendium(?:\/)?$/);
 await context.clearCookies();
 expect((await page.request.get("/api/admin?section=card-editor&id=bb-93")).ok()).toBe(false);
});
