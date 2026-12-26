import {seedDecks} from "./fixtures/decks";
import {execFileSync} from "node:child_process";
import type {DeckRecord} from "../../lib/data";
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
      Array.from(document.querySelectorAll<HTMLImageElement>("img[src*='/assets/cards/sets/bb/full/']"))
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

test("public deck creator portraits are circular, faction-coloured and leave room for names", async ({page})=>{
  const base=JSON.parse(execFileSync(process.execPath,["--import","tsx","--input-type=module","-e","import {STARTER_DECKS} from './lib/data.ts'; console.log(JSON.stringify(STARTER_DECKS[0]))"],{encoding:"utf8"})) as DeckRecord;
  const decks=[{...base,id:"creator-portrait",name:"Portrait deck",visibility:"Public",creator:"Kai",creatorUserId:"kai"},{...base,id:"creator-initials",name:"Initials deck",visibility:"Public",creator:"Mira",creatorUserId:"mira"}];
  await page.route(url=>url.pathname==="/api/auth",route=>route.fulfill({json:{user:null}}));
  await page.route(url=>url.pathname==="/api/public-decks",route=>route.fulfill({json:{decks,favorites:{}}}));
  await page.route(url=>url.pathname==="/api/profile",route=>{
    const id=new URL(route.request().url()).searchParams.get("userId");
    const profile={userId:id,displayName:id==="kai"?"Kai":"Mira",faction:id==="kai"?"Aquos":"Ventus",avatar:id==="kai"?"preset:shun-kazami":"",stats:{gamesPlayed:0,gamesWon:0,winRate:0},ranked:null};
    return route.fulfill({json:{profile}});
  });
  await page.goto("/decks/public");
  const check=async(name:string,faction:string,token:string,tag:string)=>{
    const identity=page.locator('[data-deck-creator-identity]').filter({has:page.getByRole("button",{name,exact:true})});
    await expect(identity).toHaveAttribute("data-faction",faction,{timeout:15000});
    const avatar=identity.locator(":scope > "+tag).first();
    await expect(avatar).toHaveCSS("border-radius","50%");
    await expect(avatar).toHaveCSS("border-top-width","2px");
    const metrics=await avatar.evaluate((el,token)=>{
      const r=el.getBoundingClientRect(),css=getComputedStyle(el);
      const probe=document.createElement("span");probe.style.color="var("+token+")";el.parentElement!.appendChild(probe);
      const expected=getComputedStyle(probe).color;probe.remove();
      return {width:r.width,height:r.height,border:css.borderTopColor,expected};
    },token);
    expect(metrics.width).toBeCloseTo(28,0);
    expect(metrics.height).toBeCloseTo(metrics.width,0);
    expect(metrics.border).toBe(metrics.expected);
    const text=identity.getByRole("button",{name,exact:true}).locator("strong");
    await expect(text).toHaveText(name);
    expect(await text.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  };
  await check("Kai","Aquos","--bb-aquos","img");
  await check("Mira","Ventus","--bb-ventus","span");
  await page.getByRole("button",{name:"Kai",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Kai profile preview"}).getByRole("link",{name:"VIEW PROFILE"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});
