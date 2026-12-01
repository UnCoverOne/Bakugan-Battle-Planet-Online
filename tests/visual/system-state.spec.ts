import {expect,test,type Route} from "@playwright/test";

test("startup and account requirement use borderless shared states with reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  let release!:()=>void;
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  await page.route(url=>url.pathname==="/api/auth"&&url.search==="",async route=>{
    await waiting;await route.fulfill({json:{user:null}});
  });
  await page.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  try{
    await page.goto("/profile",{waitUntil:"domcontentloaded"});
    const loading=page.locator('[data-ui="loading-screen"][data-variant="viewport"]');
    await expect(loading).toBeVisible();
    await expect(loading.locator('[data-size="lg"]')).toHaveCSS("animation-name","none");
    await expect(loading).toHaveCSS("border-top-width","0px");
    release();
    const gate=page.locator('[data-account-required="profile"]');
    await expect(gate).toBeVisible();
    await expect(gate).toHaveCSS("border-top-width","0px");
    await expect(gate.getByRole("button",{name:"Log In",exact:true})).toHaveCSS("border-top-color","rgba(0, 0, 0, 0)");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{release();}
});

test("a different tab changing authentication invalidates the displayed identity",async({page,context})=>{
  const authRoute=(route:Route)=>route.fulfill({json:{user:null}});
  await context.route(url=>url.pathname==="/api/auth"&&url.search==="",authRoute);
  await context.route(url=>url.pathname==="/api/lobby/session",route=>route.fulfill({json:{status:"none",accountId:null}}));
  await page.goto("/profile");
  await expect(page.locator('[data-account-required="profile"]')).toBeVisible();
  const other=await context.newPage();
  try{
    await other.goto("/");
    await other.evaluate(()=>localStorage.setItem("bbp-auth-changed-v1",crypto.randomUUID()));
    await expect(page.getByRole("heading",{name:"Account session changed",exact:true})).toBeVisible();
    await expect(page.locator('[data-account-required="profile"]')).toHaveCount(0);
    await page.getByRole("button",{name:"Refresh",exact:true}).click();
    await expect(page.locator('[data-account-required="profile"]')).toBeVisible();
  }finally{await other.close();}
});
