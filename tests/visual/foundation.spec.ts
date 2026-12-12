import {seedDecks} from "./fixtures/decks";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const routes = [
  { name: "decks", path: "/decks" },
  { name: "deck-detail", path: "/decks/deck-pyrus" },
  { name: "public-decks", path: "/decks/public" },
  { name: "public-deck-detail", path: "/decks/public/public-aquos-control" },
  { name: "deck-builder", path: "/builder/deck-pyrus" },
  { name: "play-setup", path: "/play" },
  { name: "compendium", path: "/compendium" },
  { name: "rules", path: "/compendium/rules" },
  { name: "rulings", path: "/compendium/rulings" },
  { name: "profile", path: "/profile" },
  { name: "achievements", path: "/profile/achievements" },
  { name: "records", path: "/profile/records" },
] as const;

const ready: Record<typeof routes[number]["name"], string> = {
  decks: 'a[aria-label="View deck Pyrus Fury"]',
  "deck-detail": "#view-deck-team",
  "public-decks": 'a[aria-label="View deck Aquos Control"]',
  "public-deck-detail": "#view-deck-team",
  "deck-builder": '[data-ui="deck-builder"]',
  "play-setup": '[aria-label="Battle mode"]',
  compendium: "[data-cards-gallery]",
  rules: "[data-rulebook-reader]",
  rulings: "[data-compendium-reference-layout]",
  profile: '[data-account-required="profile"]',
  achievements: '[data-account-required="achievements"]',
  records: '[data-account-required="records"]',
};

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
});

test("mobile primary navigation has the four current destinations", async ({page},testInfo)=>{
  test.skip(testInfo.project.name!=="mobile","Mobile shell contract");
  await page.goto("/");
  const nav=page.getByRole("navigation",{name:"Primary navigation"});
  await expect(nav).toBeVisible({timeout:15000});
  await expect(nav.getByRole("link")).toHaveText(["HOME","PLAY","DECKS","COMPENDIUM"]);
});

async function attachViewport(page: Page, testInfo: TestInfo, routeName: string) {
  await testInfo.attach(`${routeName}-${testInfo.project.name}`, {
    body: await page.screenshot({ animations: "disabled", fullPage: false }),
    contentType: "image/png",
  });
}

for (const route of routes) {
  test(`${route.name} satisfies the responsive visual contracts`, async ({ page }, testInfo) => {
    if (route.name.includes("deck")) await seedDecks(page);
    await page.goto(route.path);
    await expect(page.locator("#main-content").locator(ready[route.name])).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const overflow = await page.evaluate(() => ({
      body: document.body.scrollWidth - document.body.clientWidth,
      html: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    expect(overflow.body, "body must not overflow horizontally").toBeLessThanOrEqual(1);
    expect(overflow.html, "document must not overflow horizontally").toBeLessThanOrEqual(1);

    const undersizedMetadata = await page.evaluate(() => {
      const selector = "#main-content :is(small,dt,time,[role='status'])";
      return Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter((element) => {
          const style = getComputedStyle(element);
          return style.display !== "none"
            && style.visibility !== "hidden"
            && element.getClientRects().length > 0
            && Boolean(element.textContent?.trim());
        })
        .map((element) => ({
          selector: element.className || element.tagName.toLowerCase(),
          text: element.textContent?.trim().slice(0, 60),
          size: Number(getComputedStyle(element).fontSize.replace("px", "")),
        }))
        .filter(({ size }) => size < 12);
    });
    expect(undersizedMetadata, "metadata must remain at least 12px").toEqual([]);

    const enlargedFullScans = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLImageElement>("img[src*='/assets/cards/full/']"))
        .filter((image) => image.complete && image.naturalWidth > 0)
        .map((image) => ({
          alt: image.alt,
          source: image.currentSrc,
          naturalWidth: image.naturalWidth,
          renderedWidth: image.getBoundingClientRect().width,
        }))
        .filter(({ naturalWidth, renderedWidth }) => renderedWidth > naturalWidth + 1),
    );
    expect(enlargedFullScans, "full scans must not be enlarged beyond source width").toEqual([]);

    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", {name:"Skip to content"});
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await expect(skip).toHaveAttribute("href","#main-content");
    await expect(skip).toHaveCSS("outline-style","solid");

    if (route.name === "decks" || route.name === "public-decks") {
      const title = page.locator('#main-content a[title]').filter({hasText:/Pyrus Fury|Aquos Control/}).first();
      await expect(title).toBeVisible();
      await expect(title).toHaveCSS("overflow","hidden");
      await expect(title).toHaveCSS("text-overflow","ellipsis");
      await expect(title).toHaveCSS("white-space","nowrap");
    }

    await attachViewport(page, testInfo, route.name);
  });
}
