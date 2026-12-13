import { expect, test } from "@playwright/test";

test("gallery tiles follow reading order before artwork arrives, including pagination", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (animation.id === "bb-list-reveal") {
        this.setAttribute("data-test-delay", String(animation.effect?.getTiming().delay));
        this.setAttribute("data-test-motion", String(animation.effect?.getTiming().duration));
      }
      return animation;
    };
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/cards/**", async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto("/compendium", { waitUntil: "domcontentloaded" });
    const grid = page.locator("[data-cards-gallery]");
    const first = grid.locator("[data-card-preview]").first();
    await expect(first).toHaveAttribute("data-artwork-state", "loading");
    const box = await first.evaluate((node) => [node.clientWidth, node.clientHeight]);
    const wave = grid.locator(":scope > [data-test-delay]");
    await expect(wave.first()).toHaveAttribute("data-test-motion", "180");
    const times = await wave.evaluateAll((nodes) =>
      nodes.map((node) => Number(node.getAttribute("data-test-delay"))),
    );
    expect(times.length).toBeGreaterThan(1);
    expect(times[0]).toBe(0);
    expect(times.every((t, i) => t <= 240 && (!i || t > times[i - 1]))).toBe(true);
    release();
    await expect(first).toHaveAttribute("data-artwork-state", "ready");
    expect(await first.evaluate((node) => [node.clientWidth, node.clientHeight])).toEqual(box);
    const previous = await first.locator("img").getAttribute("src");
    await page.getByRole("button", { name: "Next page", exact: true }).first().click();
    await expect(first.locator("img")).not.toHaveAttribute("src", previous!);
    await expect(wave.first()).toHaveAttribute("data-test-delay", "0");
  } finally {
    release();
  }
});

test("reduced motion keeps BakuCore placeholders static and releases failed images", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "image") return route.continue();
    await gate;
    await route.abort();
  });
  try {
    await page.goto("/compendium/cores", { waitUntil: "domcontentloaded" });
    const slot = page.locator("[data-core-preview]").first();
    await expect(slot).toHaveAttribute("data-artwork-state", "loading");
    await expect(slot.locator("i")).toHaveCSS("animation-name", "none");
    expect(
      await page
        .locator("[data-cores-gallery]")
        .evaluate(
          (el) => el.getAnimations({ subtree: true }).filter((a) => a.id === "bb-list-reveal").length,
        ),
    ).toBe(0);
    release();
    await expect(slot).toHaveAttribute("data-artwork-state", "ready");
  } finally {
    release();
  }
});
