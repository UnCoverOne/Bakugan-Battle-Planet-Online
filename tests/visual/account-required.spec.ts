import {expect,test} from "@playwright/test";

const routes=[
  {path:"/profile",feature:"profile",title:"Profile"},
  {path:"/profile/achievements?category=battle",feature:"achievements",title:"Achievements"},
  {path:"/profile/records/example/replay?mode=ranked",feature:"records",title:"Match Records"},
  {path:"/collection?collectionTab=cores&page=99&corePage=99",feature:"collection",title:"Collection"},
];
for(const item of routes)test("guest gate preserves "+item.path,async({page})=>{
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto(item.path);
  const gate=page.locator("[data-account-required='"+item.feature+"']");
  await expect(gate.getByRole("heading",{name:item.title,exact:true})).toBeVisible();
  expect(new URL(page.url()).pathname+new URL(page.url()).search).toBe(item.path);
  await expect(page.getByRole("navigation",{name:"Primary navigation"}).first()).toBeAttached();
  await gate.getByRole("button",{name:"Log In",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Log In",exact:true})).toBeVisible();
  const intent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("bbp-account-intent-v1")||"null"));
  expect(intent.returnTo).toBe(item.path);
  await page.keyboard.press("Escape");
  await expect(gate.getByRole("button",{name:"Log In",exact:true})).toBeFocused();
  await gate.getByRole("button",{name:"Create Account",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Create Account",exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test("legacy gateway redirects to the requested feature; Ranked uses actionable inline gate",async({page})=>{
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto("/account?feature=achievements");
  await expect(page.locator('[data-account-required="achievements"]')).toBeVisible();
  await expect(page).toHaveURL(/\/profile\/achievements$/);
  await page.goto("/play?mode=ranked");
  const gate=page.locator('[data-account-required="ranked"]');
  await expect(gate).toBeVisible();
  await expect(page.getByRole("button",{name:"Create Lobby",exact:true})).toHaveCount(0);
  await gate.getByRole("button",{name:"Log In",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Log In",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("bbp-account-intent-v1")||"null").returnTo)).toBe("/play?mode=ranked");
});
