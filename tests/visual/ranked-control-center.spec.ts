import {test,expect} from "@playwright/test";
import {hydrateAdministrator} from "./fixtures/admin-hydration";

test("Ranked administration keeps compact responsive controls, shared card inspection and neutral activity",async({page,context,baseURL})=>{
  test.setTimeout(90_000);
  await context.addCookies([{name:"bbp_session",value:"control-center-local-fixture",url:baseURL!}]);
  await hydrateAdministrator(page);
  // A real catalogue entry; avoid importing generated JSON into Node's Playwright runner.
  const restriction={catalogId:"bb-1",constructionIdentity:"fixture:bb-1",limit:1,reason:"Test restriction"};
  const active={version:2,deckSize:40,copyLimit:3,restrictions:[restriction],publishedAt:1734000000000};
  await page.route(url=>url.pathname==="/api/admin"&&url.searchParams.get("section")==="ranked",
    route=>route.fulfill({json:{
      active,draft:active,draftUpdatedAt:1734000000000,
      history:[active,{...active,version:1,restrictions:[],publishedAt:0}],
      cards:[{catalogId:"bb-1",name:"Absorb",constructionIdentity:restriction.constructionIdentity}],
      indicators:[{firstName:"Alpha",secondName:"Beta",seriesCount:5,lastSeen:1734000000000,reason:"Repeated opponents"}],
    }}));
  await page.goto("/admin?tab=ranked");
  const ranked=page.getByRole("region",{name:"Ranked management"});
  const tabs=page.getByRole("navigation",{name:"Ranked sections"});
  await expect(ranked.getByRole("heading",{name:"Ruleset",exact:true})).toBeVisible();
  await expect(ranked.getByText("Matches published rules")).toBeVisible();
  await expect(ranked.getByRole("heading",{name:"Restricted Cards"})).toBeVisible();
  await expect(ranked.locator('[data-ui="card-grid"]')).toBeVisible();
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const name of ["Main Deck size","Default card copy limit"]){
      const field=ranked.locator('[data-ui="field"]').filter({hasText:name});
      await expect(field).toBeVisible();
      const bounds=await field.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(-1);
      expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width+1);
    }
    await expect(tabs.getByRole("button",{name:"History"})).toBeVisible();
  }
  const sets=ranked.locator("[data-meta-set-selector]");
  const battlePlanet=sets.getByRole("checkbox",{name:"Battle Planet",exact:true});
  const disclosure=sets.getByRole("button",{name:/Battle Planet/});
  await expect(battlePlanet).toBeChecked();
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded","true");
  await expect(battlePlanet).toBeChecked();
  const firstSet=sets.getByRole("checkbox",{name:/Battle Brawlers/});
  await firstSet.uncheck();
  await expect(battlePlanet).toHaveJSProperty("indeterminate",true);
  await battlePlanet.check();
  await expect(firstSet).toBeChecked();
  await disclosure.click();
  await expect(disclosure).toHaveAttribute("aria-expanded","false");
  await expect(battlePlanet).toBeChecked();
  await ranked.locator('[data-ui="card-grid"]').getByRole("button",{name:/^Inspect /}).first().click();
  const inspector=page.locator('[data-ui="card-inspector"]');
  await expect(inspector).toBeVisible();
  await inspector.getByRole("button",{name:"Administrator actions"}).click();
  await inspector.getByRole("button",{name:"Manage restriction"}).click();
  const editor=page.getByRole("dialog",{name:"Ranked restriction"});
  await expect(editor).toBeVisible();
  await editor.getByRole("combobox",{name:"Maximum copies"}).selectOption("0");
  await editor.getByRole("button",{name:"Apply to Draft"}).click();
  await expect(ranked.getByText("Unsaved changes")).toBeVisible();
  await tabs.getByRole("button",{name:"History"}).click();
  await expect(ranked.getByRole("heading",{name:"Version history"})).toBeVisible();
  await ranked.getByText("Version 2",{exact:true}).click();
  await expect(ranked.getByRole("button",{name:"Use as Draft"})).toBeVisible();
  await tabs.getByRole("button",{name:"Activity"}).click();
  await expect(ranked.getByText("Alpha ↔ Beta")).toBeVisible();
  await expect(ranked.getByText("Repeated opponents")).toBeVisible();
  await expect(ranked.getByText("REVIEW",{exact:true})).toHaveCount(0);
});
