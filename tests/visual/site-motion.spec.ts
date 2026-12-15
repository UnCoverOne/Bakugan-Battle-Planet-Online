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


test("Play artwork crossfades directionally and settles on the latest mode", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto("/play");
  const art=page.locator("[data-mode-art]");
  const training=page.getByRole("button",{name:"Training",exact:true});
  const ranked=page.getByRole("button",{name:"Ranked",exact:true});
  await expect(art).toHaveCount(3);
  const artworkLayer=page.locator('[data-site-motion="art"]:has([data-mode-art])');
  const controls=page.getByRole("heading",{name:"Choose Your Mode"}).locator("..");
  await expect(artworkLayer.locator("..")).toHaveCSS("isolation","isolate");
  await expect(artworkLayer).toHaveCSS("z-index","0");
  await expect(artworkLayer).toHaveCSS("pointer-events","none");
  await expect(controls).toHaveCSS("z-index","1");
  await expect.poll(()=>art.evaluateAll(nodes=>nodes.every(node=>(node as HTMLImageElement).complete&&(node as HTMLImageElement).naturalWidth>0))).toBe(true);
  await expect(page.locator('[data-mode-art="casual"]')).toHaveCSS("opacity","1");
  const distance=page.viewportSize()!.width<=720?"8px":"14px";
  await expect(page.locator('[data-mode-art="training"]')).toHaveCSS("translate",new RegExp("^"+distance+"(?: 0px)?$"));
  await expect(page.locator('[data-mode-art="casual"]')).toHaveCSS("transition-duration","0.36s, 0.36s");
  await training.click();
  await expect(training).toHaveAttribute("aria-pressed","true");
  await expect(page.locator('[data-mode-art="training"]')).toHaveAttribute("data-artwork-state","active");
  await ranked.click();
  await expect(ranked).toHaveAttribute("aria-pressed","true");
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveAttribute("data-artwork-state","active");
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveCSS("opacity","1");
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveCSS("translate",/^0px(?: 0px)?$/);
  await expect(artworkLayer).toHaveCSS("z-index","0");
  await expect(controls).toHaveCSS("z-index","1");
  await expect.poll(()=>artworkLayer.evaluate(layer=>Array.from(layer.querySelectorAll("img")).every(img=>img.getBoundingClientRect().width<=layer.getBoundingClientRect().width+1))).toBe(true);
  await expect(page.locator('[data-artwork-state="outgoing"]')).toHaveCount(0);
  await expect(page.locator('[data-mode-art="casual"]')).toHaveCSS("opacity","0");
  await expect(page.locator('[data-mode-art="training"]')).toHaveCSS("opacity","0");

  await page.emulateMedia({reducedMotion:"reduce"});
  await training.click();
  await expect(page.locator('[data-mode-art="training"]')).toHaveCSS("opacity","1");
  await expect(page.locator('[data-mode-art="training"]')).toHaveCSS("transition-duration",/^(?:0s|1e-05s)$/);
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveCSS("opacity","0");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.evaluate(()=>{document.documentElement.dataset.motion="reduced";});
  await ranked.click();
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveCSS("opacity","1");
  await expect(page.locator('[data-mode-art="ranked"]')).toHaveCSS("transition-duration",/^(?:0s|1e-05s)$/);
});
