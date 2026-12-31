import { expect, test, type Page } from "@playwright/test";

async function waitForCompendium(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  await page.locator("main").waitFor({ state: "visible" });
  await expect(page.getByRole("heading", { name: "Compendium" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
});


test("search accepts spaces immediately and debounces its shareable URL", async ({ page }) => {
  await page.goto("/compendium");
  await waitForCompendium(page);
  const search = page.getByPlaceholder("Search cards…");
  await search.fill("Light's");
  await search.press("Space");
  await search.type("Courage");
  await expect(search).toHaveValue("Light's Courage");
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("Light's Courage");
});

test("selected cards preserve result state and use the modal inspector", async ({ page }) => {
  await page.goto("/compendium?faction=Pyrus&sort=name-asc&density=compact&card=bb-1&tab=overview");
  await waitForCompendium(page);
  const inspector = page.locator('[data-ui="card-inspector"]');
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("tab")).toHaveCount(2);
  const header = inspector.locator('[data-ui="inspector-header"]');
  await expect(header.getByRole("button", { name: "Administrator actions" })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Close card inspector" })).toBeVisible();
  const toolbarBounds = (await header.getByRole("group", { name: "Inspector controls" }).boundingBox())!;
  const headerBounds = (await header.boundingBox())!;
  expect(toolbarBounds.x + toolbarBounds.width).toBeLessThanOrEqual(headerBounds.x + headerBounds.width + 1);
  if (headerBounds.width <= 620) {
    const titleBounds = (await header.getByRole("heading").boundingBox())!;
    expect(toolbarBounds.y + toolbarBounds.height).toBeLessThanOrEqual(titleBounds.y);
  }
  await inspector.getByRole("tab", { name: "References" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe("references");
  const url = new URL(page.url());
  expect(url.searchParams.get("faction")).toBe("Pyrus");
  expect(url.searchParams.get("sort")).toBe("name-asc");
  expect(url.searchParams.get("density")).toBe("compact");
  expect(url.searchParams.get("card")).toBe("bb-1");

  const viewport = page.viewportSize()!;
  const geometry = await inspector.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { position: getComputedStyle(element).position, width: rect.width, height: rect.height };
  });
  const backdrop = page.locator('[data-ui="card-inspector-backdrop"]');
  await expect(backdrop).toBeVisible();
  const backdropGeometry = await backdrop.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { position: getComputedStyle(element).position, width: rect.width, height: rect.height };
  });
  expect(backdropGeometry.position).toBe("fixed");
  expect(Math.abs(backdropGeometry.width - viewport.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(backdropGeometry.height - viewport.height)).toBeLessThanOrEqual(1);
  if (viewport.width <= 900) {
    expect(geometry.position).toBe("relative");
    expect(Math.abs(geometry.width - viewport.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.height - viewport.height)).toBeLessThanOrEqual(1);
  } else {
    expect(geometry.position).toBe("relative");
    expect(geometry.width).toBeGreaterThan(900);
    expect(geometry.width).toBeLessThanOrEqual(1056);
  }
});

test("opening an inspector preserves the current result scroll position", async ({ page }) => {
  await page.goto("/compendium?page=2");
  await waitForCompendium(page);
  const card = page.locator('[data-ui="card-grid"] > button').last();
  await card.evaluate(el => el.scrollIntoView({block:"center", behavior:"instant"}));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore).toBeGreaterThan(0);
  await card.click();
  await expect(page.locator('[data-ui="card-inspector"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-ui="card-inspector"]')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBefore);
});

async function openFilters(page: Page) {
  const mobile = page.viewportSize()!.width <= 900;
  if (mobile) await page.getByRole("button", {name:"Show filters and sorting"}).click();
  const panel = page.getByRole(mobile ? "dialog" : "complementary", {name:"Filters & Sort"});
  await expect(panel).toBeVisible();
  return panel;
}

test("Filters fit the desktop rail or fill the mobile viewport", async ({page}) => {
  await page.goto("/compendium");
  await waitForCompendium(page);
  const panel = await openFilters(page);
  const {width, height} = page.viewportSize()!;
  const bounds = (await panel.boundingBox())!;
  expect(bounds.width).toBeCloseTo(width <= 900 ? width : 240, 0);
  if (width <= 900) expect(bounds.height).toBeCloseTo(height, 0);
  else expect(bounds.height).toBeLessThanOrEqual(height);
  await expect(panel.getByRole("button",{name:/^Faction:/})).toBeVisible();
});

test("Card and BakuCore panels keep their last filter reachable on short screens", async ({page}) => {
  await page.setViewportSize({...page.viewportSize()!, height: 600});
  for (const [url, last] of [["/compendium", /^Keyword:/], ["/compendium/cores", /^Conditional Factions:/]] as const) {
    await page.goto(url);
    await waitForCompendium(page);
    const panel = await openFilters(page);
    const field = panel.getByRole("button",{name:last});
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeInViewport({ratio:0.95});
    await field.click();
    await expect(page.getByRole("dialog",{name:/^(Keyword|Conditional Factions)$/})).toBeVisible();
  }
});

test("Long filter selections remain accessible without overflowing the panel", async ({page}) => {
  await page.goto("/compendium?set=BB&set=BR&faction=Pyrus&faction=Haos");
  await waitForCompendium(page);
  const panel = await openFilters(page);
  const trigger = panel.getByRole("button", {name:"Set: Battle Brawlers, Bakugan Resurgence"});
  await expect(trigger).toBeVisible();
  const bounds = (await panel.boundingBox())!;
  for (const field of await panel.locator('button[aria-haspopup="dialog"]').all()) {
    const box = (await field.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(bounds.x);
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    expect(await field.locator('[class*="summary"]').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await trigger.click();
  await expect(page.getByRole("checkbox",{checked:true})).toHaveCount(2);
});

test("Faction drafts update the shared URL only when applied", async ({page}) => {
  await page.goto("/compendium");
  await waitForCompendium(page);
  const panel = await openFilters(page);
  const factions = () => new URL(page.url()).searchParams.getAll("faction");
  for (const selecting of [true,false]) {
    await panel.getByRole("button",{name:/^Faction:/}).click();
    const picker = page.getByRole("dialog",{name:"Faction",exact:true});
    for (const name of ["Aquos","Darkus"]) {
      const option = picker.getByRole("checkbox",{name});
      await option.click();
      await expect(option).toHaveAttribute("aria-checked", String(selecting));
    }
    expect(factions()).toEqual(selecting ? [] : ["Aquos","Darkus"]);
    await picker.getByRole("button",{name:/^Apply/}).click();
    await expect.poll(factions).toEqual(selecting ? ["Aquos","Darkus"] : []);
  }
});

test("BakuCore gallery filters by Set and opens the corresponding printing", async ({ page }) => {
  await page.goto("/compendium/cores");
  await waitForCompendium(page);
  await expect(page.locator('[data-ui="core-grid"]')).toBeVisible();
  const panel = await openFilters(page);
  await panel.getByRole("button", { name: /^Set:/ }).click();
  const picker = page.getByRole("dialog", { name: "Set" });
  await picker.getByRole("checkbox", { name: /Armored Alliance/ }).click();
  await picker.getByRole("button", { name: /Apply/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("coreSet")).toEqual(["Armored Alliance"]);
  if (page.viewportSize()!.width <= 900) await panel.getByRole("button",{name:"Close Filters & Sort"}).click();
  const tile = page.locator('[data-ui="core-grid"] > button').first();
  await expect(tile.locator('[data-core-meta]')).toContainText("AA #");
  await tile.click();
  await expect(page.locator('[data-ui="card-inspector"]')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("core")).toMatch(/^(aa-core-|core-)/);
});

test("BakuCore detailed previews have uniform single-line effects and artwork-only compact mode", async ({ page }) => {
  await page.goto("/compendium/cores");
  await waitForCompendium(page);
  const gallery = page.locator('[data-ui="core-grid"]');
  const tile = gallery.locator("> button").first();
  await expect(tile.locator('[data-core-details] strong')).toHaveText("Fist");
  await expect(tile.locator('[data-core-meta]')).toContainText("BB #1");
  await expect(tile.locator('[data-core-meta] > [class*="effectStrip"] > [class*="effectTag"]')).toHaveCount(1);
  const metrics = await tile.locator('[data-core-meta]').evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    nowrap: getComputedStyle(element).whiteSpace === "nowrap",
  }));
  expect(metrics.height).toBe(24);
  expect(metrics.nowrap).toBe(true);

  // The set boundary follows the complete 52-core BB collector run.
  await page.goto("/compendium/cores?corePage=3");
  await waitForCompendium(page);
  const labels = page.locator('[data-ui="core-grid"] [class*="setTag"]');
  await expect(labels.nth(0)).toHaveText("BB #49");
  await expect(labels.nth(3)).toHaveText("BB #52");
  await expect(labels.nth(4)).toHaveText("AA #1");

  await page.goto("/compendium/cores?coreDensity=compact");
  await waitForCompendium(page);
  await expect(page.locator('[data-ui="core-grid"]')).toHaveAttribute("data-cores-view", "compact");
  await expect(page.locator('[data-core-details]')).toHaveCount(0);
});

test("BakuCore effect and numeric filters can be combined and shared", async ({ page }) => {
  await page.goto("/compendium/cores");
  await waitForCompendium(page);
  await openFilters(page);
  await page.getByRole("button", { name: /^Effects:/ }).click();
  const effects = page.getByRole("dialog", { name: "Effects" });
  await effects.getByRole("checkbox", { name: /Fusion Damage/ }).click();
  await effects.getByRole("button", { name: /Apply/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("coreEffect")).toEqual(["fusion-damage"]);
  await expect(page.locator('[data-ui="core-grid"] > button').first()).toHaveAttribute("aria-label", /While fused/);
  await page.getByRole("button", { name: /^Core Type:/ }).click();
  const coreTypes = page.getByRole("dialog", { name: "Core Type" });
  await coreTypes.getByRole("checkbox", { name: /^Fist$/ }).click();
  await coreTypes.getByRole("button", { name: /Apply/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("coreType")).toEqual(["Fist"]);
  await page.getByRole("button", { name: /^B Power:/ }).click();
  const power = page.getByRole("dialog", { name: "B Power" });
  await power.getByRole("checkbox", { name: "0", exact: true }).click();
  await power.getByRole("button", { name: /Apply/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.getAll("corePower")).toEqual(["0"]);
});

test("desktop cards and BakuCore controls live in their filter rails", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1000) <= 900, "Desktop filter rail contract");
  await page.goto("/compendium");
  await waitForCompendium(page);
  const cardRail = page.getByRole("complementary", { name: "Filters & Sort" });
  await expect(cardRail).toBeVisible();
  await expect(cardRail.getByRole("button", { name: /^Sort By:/ })).toBeVisible();
  await cardRail.getByRole("button", { name: /^Card Type:/ }).click();
  const cardTypePicker = page.getByRole("dialog", { name: "Card Type" });
  await cardTypePicker.getByRole("checkbox", { name: /Character/ }).click();
  await cardTypePicker.getByRole("button", { name: /^Apply/ }).click();
  await expect(cardRail.getByRole("button", { name: /^Cost:/ })).toHaveCount(0);
  await expect(cardRail.getByRole("button", { name: /^Rarity:/ })).toHaveCount(0);
  await expect(cardRail.getByRole("button", { name: /^BakuCores:/ })).toBeVisible();
  await cardRail.getByRole("button", { name: /^Sort By:/ }).click();
  const sortPicker = page.getByRole("dialog", { name: "Sort By" });
  const characterSorts = await sortPicker.getByRole("radio").allTextContents();
  expect(characterSorts).toEqual(expect.arrayContaining(["Roll Accuracy high–low","Double Core Chance high–low"]));
  expect(characterSorts.some((label) => label.includes("B-Power high–low"))).toBe(true);
  expect(characterSorts.some((label) => label.includes("Damage high–low"))).toBe(true);
  expect(characterSorts.some((label) => label.includes("Energy low–high"))).toBe(false);
  expect(characterSorts.some((label) => label.includes("Energy high–low"))).toBe(false);
  await sortPicker.getByRole("button", { name: /^Apply/ }).click();

  await page.goto("/compendium/cores");
  await waitForCompendium(page);
  const coreRail = page.getByRole("complementary", { name: "Filters & Sort" });
  await expect(coreRail).toBeVisible();
  await expect(coreRail.getByRole("button", { name: /^Set:/ })).toBeVisible();
  await expect(coreRail.getByRole("button", { name: /^Core Type:/ })).toBeVisible();
  await expect(coreRail.getByRole("button", { name: /^Sort By:/ })).toBeVisible();
});

test("mobile reference contents slide in from the left and collapse after navigation", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1000) > 900, "Mobile reference navigation");
  for (const section of ["rules", "glossary", "rulings"]) {
    await page.goto(`/compendium/${section}`);
    await waitForCompendium(page);
    const contents = page.getByRole("dialog",{name:"Contents"});
    const toggle = page.getByRole("button", { name: "Show contents" });
    await expect(toggle).toBeVisible();
    await expect(contents).toBeHidden();
    await toggle.click();
    await expect(contents).toBeVisible();
    expect(await contents.evaluate((element) => getComputedStyle(element).position)).toBe("fixed");
    expect((await contents.boundingBox())?.x).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(contents).toBeHidden();
    await toggle.click();
    await contents.getByRole("link").first().click();
    await expect(contents).toBeHidden();
  }
});

test("mobile glossary terms stack in one column", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1000) > 700, "Portrait mobile glossary layout");
  await page.goto("/compendium/glossary");
  await waitForCompendium(page);
  const grid = page.locator('[id^="glossary-category-"] > div:has(article)').first();
  await expect(grid).toBeVisible();
  const columns = await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(1);
});

test("Cards Detailed and Compact views differ in metadata and preview density", async ({ page }) => {
  await page.goto("/compendium");
  const gallery = page.locator("[data-cards-gallery]");
  await expect(gallery).toHaveAttribute("data-cards-view", "detailed");
  const first = gallery.locator(":scope > button").first();
  await expect(first.locator("[data-card-preview] img")).toBeVisible();
  await expect(first.locator("[data-card-name]")).toBeVisible();
  await expect(first.locator("[data-card-meta]")).toBeVisible();
  expect(await first.locator("[data-card-name]").evaluate(el => getComputedStyle(el).whiteSpace)).toBe("nowrap");
  expect(await first.locator("[data-card-meta]").evaluate(el => getComputedStyle(el).flexWrap)).toBe("nowrap");
  const detailedWidth = (await first.boundingBox())!.width;

  await page.getByRole("button", { name: "Switch to compact view" }).click();
  await expect(gallery).toHaveAttribute("data-cards-view", "compact");
  await expect(gallery.locator("[data-card-details]")).toHaveCount(0);
  const compactFirst = gallery.locator(":scope > button").first();
  await expect(compactFirst.locator("[data-card-preview] img")).toBeVisible();
  const compactWidth = (await compactFirst.boundingBox())!.width;
  expect(compactWidth).toBeLessThan(detailedWidth);
  await compactFirst.click();
  await expect(page.locator('[data-ui="card-inspector"]')).toBeVisible();
});

test("Cards mobile layout shows two Detailed and three Compact previews per row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/compendium");
  const gallery = page.locator("[data-cards-gallery]");
  await expect(gallery).toBeVisible();
  const columns = () => gallery.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(await columns()).toBe(2);
  await page.getByRole("button", { name: "Switch to compact view" }).click();
  await expect(gallery).toHaveAttribute("data-cards-view", "compact");
  expect(await columns()).toBe(3);
});

test("Cards previews illuminate on hover without moving or scaling", async ({ page }) => {
  await page.goto("/compendium");
  const first = page.locator("[data-cards-gallery] > button").first();
  const preview = first.locator("[data-card-preview]");
  const before = await preview.evaluate(el => getComputedStyle(el, "::after").opacity);
  expect(before).toBe("0");
  await first.hover();
  await expect.poll(() => preview.evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
  expect(await first.evaluate(el => getComputedStyle(el).transform)).toBe("none");
});

test("Card and BakuCore hover highlights respect artwork silhouettes", async ({ page }) => {
  await page.goto("/compendium");
  const card = page.locator("[data-cards-gallery] > button").first();
  const cardArt = card.locator("[data-card-preview]");
  await expect(cardArt).toBeVisible();
  const cardClip = await cardArt.evaluate(el => ({
    overlay: getComputedStyle(el, "::after").clipPath,
    image: getComputedStyle(el.querySelector("img")!).clipPath,
  }));
  expect(cardClip.overlay).toContain("inset(0.85% round 4.6% / 3.3%)");
  expect(cardClip.overlay).toBe(cardClip.image);
  await card.hover();
  await expect.poll(() => cardArt.evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");

  await page.goto("/compendium/cores");
  const core = page.locator("[data-cores-gallery] > button").first();
  const coreArt = core.locator("[data-core-preview]");
  await expect(coreArt).toBeVisible();
  await expect.poll(() => coreArt.evaluate(el => getComputedStyle(el, "::after").clipPath))
    .toContain("polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)");
  await core.hover();
  await expect.poll(() => coreArt.evaluate(el => getComputedStyle(el, "::after").opacity)).toBe("1");
});
