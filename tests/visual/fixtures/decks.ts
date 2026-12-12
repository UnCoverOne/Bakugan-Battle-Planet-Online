import type {Page} from "@playwright/test";
import {execFileSync} from "node:child_process";
import type {DeckRecord} from "../../../lib/data";
let cache: DeckRecord[];

export async function seedDecks(page: Page) {
  // Keep the catalogue JSON out of Playwright's native ESM loader.
  const decks = cache ??= JSON.parse(execFileSync(process.execPath, [
    "--import", "tsx", "--input-type=module", "-e",
    "import {STARTER_DECKS} from './lib/data.ts'; console.log(JSON.stringify(STARTER_DECKS.slice(0,2)))",
  ], {encoding:"utf8"})) as DeckRecord[];
  await page.addInitScript(decks => {
    const key = "bbp-decks-complete-set-v4";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(decks));
  }, decks);
  const deck = {...decks[1], id:"public-aquos-control", visibility:"Public"};
  await page.route(url => url.pathname === "/api/public-decks", route =>
    route.fulfill({json:{decks:[deck], favorites:{}}}));
}
