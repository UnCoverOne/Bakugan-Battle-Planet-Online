import { expect, test } from "@playwright/test";

test("patch archive uses one non-wrapping preview per release and opens a separate article", async ({ page }) => {
  await page.goto("/updates");
  await expect(page.getByRole("heading", { name: "Patch Notes", exact: true })).toBeVisible();
  const previews = page.locator("a[data-latest]");
  await expect(previews.first()).toBeVisible();
  await expect(page.locator('a[data-latest="true"]')).toHaveCount(1);
  const heading = previews.first().locator("h3");
  expect(await heading.evaluate(node => getComputedStyle(node).whiteSpace)).toBe("nowrap");
  const href = await previews.first().getAttribute("href");
  expect(href).toMatch(/^\/updates\/[^/]+$/);
  await previews.first().click();
  await expect(page).toHaveURL(url => url.pathname === href);
  await expect(page.getByRole("link", { name: "All patch notes", exact: true })).toBeVisible();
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
