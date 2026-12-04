import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isInspectedDeckPlayCardPlayable } from "../components/game-screen-v2/deckInspectionPresentation";

const css = readFileSync(
  new URL("../app/gameplay-card-presentation.css", import.meta.url),
  "utf8",
);

const handCss = readFileSync(
  new URL("../components/game-screen-v2/CardHandLayer.module.css", import.meta.url),
  "utf8",
);

const layer = readFileSync(
  new URL("../components/game-screen-v2/GameplayCardPresentationLayer.tsx", import.meta.url),
  "utf8",
);
const layerCss = readFileSync(
  new URL("../components/game-screen-v2/GameplayCardPresentationLayer.module.css", import.meta.url),
  "utf8",
);
const gameScreen = readFileSync(
  new URL("../components/game-screen-v2/GameScreen.tsx", import.meta.url),
  "utf8",
);
const gameScreenCss = readFileSync(
  new URL("../components/game-screen-v2/GameScreen.module.css", import.meta.url),
  "utf8",
);
const bakuGearCss = gameScreenCss.match(/\.bakuGearCard\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
const heldCoreCss = readFileSync(
  new URL("../components/game-screen-v2/HeldBakuCoreZone.module.css", import.meta.url),
  "utf8",
);
const discardOrientationCss = readFileSync(
  new URL("../app/discard-flip-orientation.css", import.meta.url),
  "utf8",
);
const discardPileCss = readFileSync(
  new URL("../components/game-screen-v2/DiscardPileLayer.module.css", import.meta.url),
  "utf8",
);
const previewController = readFileSync(
  new URL("../components/game-screen-v2/cardPreviewController.ts", import.meta.url),
  "utf8",
);
const cardArt = readFileSync(
  new URL("../components/cards/CardArt.tsx", import.meta.url),
  "utf8",
);
const cardArtCss = readFileSync(
  new URL("../components/cards/CardArt.module.css", import.meta.url),
  "utf8",
);

test("deck inspection permits a legal Flip Hero play while ordinary Flips remain damage-only", () => {
  assert.equal(isInspectedDeckPlayCardPlayable("Flip Hero", true), true);
  assert.equal(isInspectedDeckPlayCardPlayable("Flip Hero", false), false);
  assert.equal(isInspectedDeckPlayCardPlayable("Flip", true), false);
  assert.equal(isInspectedDeckPlayCardPlayable("Hero", true), true);
});

test("discard browser is approximately twenty percent narrower at desktop and mobile scales", () => {
  assert.match(css, /width:\s*min\(54\.4rem,\s*calc\(80vw\s*-\s*1\.6rem\)\)\s*!important/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)[\s\S]*width:\s*calc\(80vw\s*-\s*0\.8rem\)\s*!important/);
});

test("discard browser keeps card rows at content height so large piles scroll", () => {
  const gridRule = discardPileCss.match(
    /\.discardModalGrid\s*\{([\s\S]*?)\n\}/,
  )?.[1] ?? "";
  const imageRule = discardPileCss.match(
    /\.discardModalCard img\s*\{([\s\S]*?)\n\}/,
  )?.[1] ?? "";

  assert.match(gridRule, /grid-auto-rows:\s*max-content/);
  assert.match(gridRule, /align-content:\s*start/);
  assert.match(gridRule, /overflow:\s*auto/);
  assert.match(imageRule, /height:\s*auto/);
  assert.match(imageRule, /aspect-ratio:\s*5\s*\/\s*7/);
});

test("Flip art rotates once within the existing hand slot", () => {
  assert.match(cardArt, /presentation\s*=\s*"physical"/);
  assert.match(cardArt, /data-card-art-presentation=\{presentation\}/);
  assert.match(cardArtCss, /data-card-art-presentation="readable"/);
  assert.ok(cardArt.includes("cardArtworkRotation(cardType)"));
  assert.doesNotMatch(cardArtCss, /rotate:\s*-90deg/);
  assert.match(cardArtCss, /scale:\s*0\.7142857143/);
  assert.doesNotMatch(css, /data-art-orientation/);
  assert.match(layer, /element\.dataset\.cardType\s*=\s*card\.type/);
});

test("cards that cannot be played remain at full visual opacity", () => {
  const nonActionableRule = handCss.match(
    /\.playerHandLayer\[data-action-mode\][\s\S]*?\.handCard\[data-actionable="false"\][\s\S]*?\{([\s\S]*?)\}/,
  )?.[1] ?? "";
  assert.doesNotMatch(nonActionableRule, /opacity\s*:\s*(?:0|\.[0-9])/);
  assert.doesNotMatch(handCss, /data-actionable="false"[^}]*grayscale/);
});

test("the active Character halo is drawn on the unclipped slot", () => {
  assert.match(layer, /slot\.dataset\.characterActive\s*=\s*active\s*\?\s*"true"\s*:\s*"false"/);
  assert.match(layer, /slot\.dataset\.faction\s*=\s*bakugan\.faction/);
  assert.match(css, /\[data-character-slot\]::after[\s\S]*aspect-ratio:\s*5\s*\/\s*7/);
  assert.match(css, /data-character-slot\]\[data-character-active="true"\]::after[\s\S]*box-shadow/);
  assert.doesNotMatch(css, /data-zone-kind="character-card"\]\[data-character-active="true"\][\s\S]*box-shadow/);
  for (const faction of ["Pyrus", "Aquos", "Darkus", "Haos", "Ventus", "Aurelus"]) {
    assert.match(css, new RegExp(`data-faction="${faction}"`));
  }
});

test("Haos uses a light-blue active Character glow", () => {
  const haosRule = css.match(
    /data-faction="Haos"\][\s\S]*?\{([\s\S]*?)\}/,
  )?.[1] ?? "";
  assert.match(haosRule, /rgba\(189,\s*232,\s*255/);
  assert.match(haosRule, /rgba\(92,\s*188,\s*255/);
});

test("Evo presentation hides the base Character and owns the top layer", () => {
  assert.match(layer, /bakugan\.evoStack\.at\(-1\)\s*\?\?[\s\S]*bakugan\.fusionCharacter[\s\S]*\?\?\s*bakugan\.character/);
  assert.match(layer, /zone\.dataset\.cardId\s*=\s*topCard\.id/);
  assert.match(layer, /zone\.dataset\.evoCount\s*=\s*String\(bakugan\.evoStack\.length\)/);
  assert.match(layer, /bakugan\.evoStack\.map/);
  assert.match(css, /data-evo-count\]:not\(\[data-evo-count="0"\]\)\s*>\s*img[\s\S]*visibility:\s*hidden\s*!important/);
  assert.match(layerCss, /\.evoStack[\s\S]*z-index:\s*var\(--character-evo-layer,\s*120\)/);
});

test("attached Baku-Gear is rendered beneath its Character slot and remains previewable", () => {
  assert.match(gameScreen, /data-zone-kind="baku-gear"/);
  assert.match(gameScreen, /bakugan\?\.bakuGear/);
  assert.match(gameScreen, /className=\{styles\.bakuGearCards\}/);
  assert.match(gameScreen, /gear\.map\(\(card, index\)/);
  assert.match(previewController, /\.\.\.\(bakugan\.bakuGear \?\? \[\]\)/);
  assert.match(previewController, /case "baku-gear"/);
  assert.match(gameScreenCss, /\.characterCardLayer\s*\{[\s\S]*?--card-art-inset:\s*5%;[\s\S]*?--card-art-size:\s*90%;[\s\S]*?--character-zone-border-width:\s*2px;[\s\S]*?--gear-base-offset:\s*28%;/);
  assert.match(gameScreenCss, /\.characterCardImage,[\s\S]*?width:\s*var\(--card-art-size,\s*90%\);[\s\S]*?height:\s*var\(--card-art-size,\s*90%\);/);
  assert.match(gameScreenCss, /\.bakuGearZone\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*var\(--character-zone-border-width,\s*2px\);[\s\S]*?z-index:\s*1;/);
  assert.match(gameScreenCss, /\.bakuGearCard\s*\{[\s\S]*?top:\s*calc\(var\(--gear-base-offset,\s*28%\)\s*\+\s*var\(--gear-stagger/);
  assert.match(gameScreenCss, /\.bakuGearCard\s*\{[\s\S]*?left:\s*var\(--card-art-inset,\s*5%\);[\s\S]*?width:\s*var\(--card-art-size,\s*90%\);/);
  assert.doesNotMatch(bakuGearCss, /clip-path/);
  assert.match(gameScreenCss, /\.characterCardZone\s*\{[\s\S]*?overflow:\s*visible;/);
  assert.match(gameScreenCss, /\.characterCardZone\s*\{[\s\S]*?z-index:\s*2;/);
  assert.match(gameScreen, /"--gear-stagger":\s*`\$\{index \* 15\}%`/);
  assert.match(heldCoreCss, /\.characterCardSlot\s*\{[\s\S]*?grid-template-rows:\s*clamp\(1\.3rem,\s*2\.35vw,\s*2\.5rem\)\s+auto;/);
});

test("Baku-Gear is a sibling layer inside the existing Character row", () => {
  assert.match(
    gameScreen,
    /className=\{styles\.characterCardLayer\}[\s\S]*?<BakuGearZone owner=\{owner\} bakugan=\{bakugan\} \/>[\s\S]*?data-zone-kind="character-card"/,
  );
  assert.doesNotMatch(
    gameScreen,
    /data-zone-kind="character-card"[\s\S]*?<BakuGearZone owner=\{owner\} bakugan=\{bakugan\} \/>/,
  );
});

test("discard counter keeps its shared placement while its zone paints above adjacent zones", () => {
  assert.match(
    gameScreenCss,
    /\.cardStackZone\[data-zone-kind="discard-pile"\]\s*\{[\s\S]*?z-index:\s*3;/,
  );
  assert.doesNotMatch(
    gameScreenCss,
    /\.cardStackZone\[data-zone-kind="discard-pile"\]\s+\.zoneCount\s*\{/,
  );
  assert.match(gameScreenCss, /\.zoneCount\s*\{[\s\S]*?transform:\s*translate\(50%,\s*50%\);/);
});

test("discard animation styling does not clip the counter outside its zone", () => {
  assert.doesNotMatch(
    discardOrientationCss,
    /\[data-zone-kind="discard-pile"\]\s*\{[\s\S]*?overflow:\s*hidden\s*!important;/,
  );
  assert.match(
    gameScreenCss,
    /\.cardStackZone\s*\{[\s\S]*?overflow:\s*visible;/,
  );
});
