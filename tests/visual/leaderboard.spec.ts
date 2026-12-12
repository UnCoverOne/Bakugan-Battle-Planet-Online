import { expect, test } from "@playwright/test";

test("leaderboard preserves global positions, locates viewer and fits the viewport", async ({ page }) => {
  const entry = (position: number, displayName: string) => ({position, displayName, userId: "player-"+position, faction:"Aquos",rank:"Gold",bp:1280,wins:4,losses:2,winRate:67});
  await page.route(url => url.pathname === "/api/ranked", async route => {
    const url = new URL(route.request().url());
    const search = url.searchParams.get("search");
    const number = Number(url.searchParams.get("page") || 1);
    const entries = search ? [entry(42,"ProfileTester")] : number === 2 ? [entry(42,"ProfileTester")] : [entry(1,"Champion")];
    await route.fulfill({json:{entries,total:search?1:50,page:number,pageSize:25,viewerPosition:42,viewerUserId:"player-42"}});
  });
  await page.goto("/leaderboard");
  await expect(page.getByRole("heading",{name:"Leaderboard",exact:true})).toBeVisible();
  await expect(page.getByText("Champion",{exact:true})).toBeVisible();
  await page.getByRole("textbox",{name:"Search Brawlers"}).fill("ProfileTester");
  await expect(page.getByRole("cell",{name:"42",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Find my position"}).click();
  await expect(page.getByRole("textbox",{name:"Search Brawlers"})).toHaveValue("");
  await expect(page.getByRole("row").filter({hasText:"ProfileTester"})).toBeFocused();
  await expect(page.getByRole("button",{name:"Previous page"})).toBeEnabled();
  await page.getByRole("button",{name:"Ranking rules"}).click();
  await expect(page.getByRole("dialog",{name:"Ranking Rules"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Ranking rules"})).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
