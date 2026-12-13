import { expect, test } from "@playwright/test";

test("site motion follows both preferences and releases the profile menu", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const art = page.locator('[data-site-motion="art"]');
  await expect(art).toHaveCSS("animation-name", "bb-art");
  const trigger = page.getByRole("button", {name:"Open profile menu"});
  const menu = page.locator("#site-profile-menu");
  for (let i=0; i<2; i++) {
    await trigger.click();
    await expect(menu).toHaveCSS("animation-name", "bb-surface");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(art).toHaveCSS("animation-name", "none");
  await page.evaluate(() => {document.documentElement.dataset.motion="reduced";});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await expect(art).toHaveCSS("animation-name", "none");
});

test("route motion leaves navigation usable and excludes immersive surfaces", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  await page.locator('nav a[href="/compendium"]:visible').first().click();
  await expect(page.getByPlaceholder("Search cards…")).toBeVisible();
  const route = page.locator('#main-content > :is(div,main,article,section)').first();
  await expect(route).toHaveCSS("animation-name", "bb-fade");
  await page.locator('nav a[href="/"]:visible').first().click();
  const art = page.locator('[data-site-motion="art"]');
  await expect(art).toHaveCSS("animation-name", "bb-art");
  await page.locator(".blank-shell").evaluate(shell => shell.classList.add("immersive-shell"));
  await expect(art).toHaveCSS("animation-name", "none");
});
