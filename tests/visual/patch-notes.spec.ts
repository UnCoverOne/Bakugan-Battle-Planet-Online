import { expect, test } from "@playwright/test";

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
