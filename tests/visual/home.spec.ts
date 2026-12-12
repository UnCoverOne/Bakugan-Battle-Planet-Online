import { expect, test, type Page } from "@playwright/test";

import {seedDecks} from "./fixtures/decks";

async function checkHome(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const featured = page.getByRole("region", {name: "Featured Deck"});
  const hero = page.locator('section[aria-labelledby="battle-planet-title"]');
  await expect(hero).toBeVisible();
  for (const [section, path] of [
    [hero, "/play"], [hero, "/decks"],
    [featured, "/decks/public"], [featured, "/decks/public/public-aquos-control"],
    [page.getByRole("region", {name: "Achievements"}), "/profile/achievements"],
  ] as const) {
    const link = section.locator('a[href="' + path + '"]').first();
    await expect(link).toBeVisible();
    await expect.poll(async () => link.evaluate(element => {
      const box = element.getBoundingClientRect();
      const bounds = element.closest("section")!.getBoundingClientRect();
      return Math.max(bounds.left-box.left, bounds.top-box.top, box.right-bounds.right, box.bottom-bounds.bottom);
    })).toBeLessThanOrEqual(1);
  }
  await expect(hero.locator("img")).toHaveJSProperty("complete",true);
  expect(await hero.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
}

test("Home keeps hero actions and dashboard links inside their sections", async ({ page }, info) => {
  await seedDecks(page);
  await checkHome(page);
  if (info.project.name === "laptop") {
    for (const [width, height] of [[1250,1200],[1366,768],[1700,864]]) {
      await page.setViewportSize({width,height});
      await checkHome(page);
    }
  }
});
