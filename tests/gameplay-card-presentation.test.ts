import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gearOffsets } from "../components/gameplay/boardZoneGeometry";
import { isInspectedDeckPlayCardPlayable } from "../components/gameplay/deckInspectionPresentation";

const css = readFileSync(
  new URL("../app/gameplay-presentation.css", import.meta.url),
  "utf8",
);

const handCss = readFileSync(
  new URL("../components/gameplay/CardHandLayer.module.css", import.meta.url),
  "utf8",
);

const hand=readFileSync(new URL("../components/gameplay/CardHandLayer.tsx",import.meta.url),"utf8");
const layerCss=readFileSync(new URL("../components/gameplay/CharacterCardPresentation.module.css",import.meta.url),"utf8");
const gameScreen = readFileSync(
  new URL("../components/gameplay/GameScreen.tsx", import.meta.url),
  "utf8",
);
const gameScreenCss = readFileSync(
  new URL("../components/gameplay/GameScreen.module.css", import.meta.url),
  "utf8",
);
const bakuGearCss = gameScreenCss.match(/\.bakuGearCard\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
const heldCoreCss = readFileSync(
  new URL("../components/gameplay/HeldBakuCoreZone.module.css", import.meta.url),
  "utf8",
);
const discardOrientationCss = readFileSync(
  new URL("../app/gameplay-presentation.css", import.meta.url),
  "utf8",
);
const browserCss = readFileSync(
  new URL("../components/gameplay/CardZoneBrowser.module.css", import.meta.url),
  "utf8",
);
const previewController = readFileSync(
  new URL("../components/gameplay/cardPreviewController.ts", import.meta.url),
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

test("the shared discard browser is viewport bounded and adapts on mobile",()=>{
  assert.match(browserCss,/width:min\(calc\(100vw - 24px\),calc\(var\(--zone-columns\)\*168px \+ 24px\)\)/);
  assert.match(browserCss,/@media\(max-width:650px\)[\s\S]*\.panel\{width:100%;height:100dvh/);
});
test("the card browser keeps rows aligned and large piles scroll",()=>{
  const grid=browserCss.match(/\.grid\{([^}]+)\}/)?.[1]??"";
  assert.match(grid,/overflow:auto/);assert.match(grid,/align-items:start/);
  assert.match(browserCss,/\.card\{[^}]*aspect-ratio:744\/1039/);
  assert.match(browserCss,/\.card img\{[^}]*object-fit:contain/);
});
test("Flip artwork fills its physical hand and board slot without rotation", () => {
  assert.match(cardArt, /presentation\s*=\s*"physical"/);
  assert.match(cardArt, /data-card-art-presentation=\{presentation\}/);
  assert.match(cardArtCss, /data-card-art-presentation="readable"/);
  assert.ok(cardArt.includes("cardArtworkRotation(cardType, presentation)"));
  assert.doesNotMatch(cardArtCss, /rotate:\s*-90deg/);
  assert.match(cardArtCss, /\[data-card-art-presentation="readable"\]\s*\{\s*scale:\s*0\.7142857143/);
  assert.match(handCss, /\.handCard\s*\{[^}]*aspect-ratio:\s*5\s*\/\s*7/);
  assert.doesNotMatch(css, /data-art-orientation/);
  assert.match(hand, /data-card-type=\{card\.type\}/);
});

test("cards that cannot be played remain at full visual opacity", () => {
  const nonActionableRule = handCss.match(
    /\.playerHandLayer\[data-action-mode\][\s\S]*?\.handCard\[data-actionable="false"\][\s\S]*?\{([\s\S]*?)\}/,
  )?.[1] ?? "";
  assert.doesNotMatch(nonActionableRule, /opacity\s*:\s*(?:0|\.[0-9])/);
  assert.doesNotMatch(handCss, /data-actionable="false"[^}]*grayscale/);
});

test("the active Character halo is drawn around the Character artwork", () => {
  assert.match(gameScreen, /data-character-active=\{active\?"true":"false"\}/);
  assert.match(gameScreen, /data-faction=\{bakugan\?\.faction\}/);
  assert.match(css, /\[data-character-slot\] \[data-character-presentation\]::after\s*\{[^}]*inset:\s*5%/);
  assert.match(css, /data-character-slot\]\[data-character-active="true"\] \[data-character-presentation\]::after\s*\{[^}]*box-shadow/);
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

test("Evo deployment renders each physical card once in the permanent Character stack",()=>{
  const stateSource = readFileSync(new URL("../components/gameplay/gameScreenState.ts", import.meta.url), "utf8");
  assert.match(stateSource,/const baseCard = fusionCard \?\? characterCard/);
  assert.match(stateSource,/const card = evoCard \?\? baseCard/);
  assert.match(gameScreen,/characterCardFaces\(bakugan\)/);
  assert.match(previewController,/resolveCharacterCardPreview\(match, playerId, metadata.zoneOwner/);
  assert.match(gameScreen,/data-card-id=\{card\?\.id\}/);
  assert.match(gameScreen,/bakugan\.evoStack\.map/);
  assert.match(gameScreen,/dataCardId=\{baseCard\.id\}/);
  assert.match(gameScreen,/dataCardId=\{evo\.id\}/);
  assert.doesNotMatch(css,/data-evo-count[^\n]*> img/);
  assert.match(layerCss,/\.evoStack[\s\S]*z-index:var\(--character-evo-layer,120\)/);
});

test("attached Baku-Gear is rendered beneath its Character slot and remains previewable", () => {
  assert.match(gameScreen, /data-zone-kind="baku-gear"/);
  assert.match(gameScreen, /bakugan\?\.bakuGear/);
  assert.match(gameScreen, /className=\{styles\.bakuGearCards\}/);
  assert.match(gameScreen, /gear\.map\(\(card, index\)/);
  assert.match(previewController, /\.\.\.\(bakugan\.bakuGear \?\? \[\]\)/);
  assert.match(previewController, /case "baku-gear"/);
  assert.match(gameScreenCss,/\.characterCardLayer \{ position:relative; width:var\(--board-card-width\); height:var\(--board-card-height\)/);
  assert.match(gameScreenCss,/\.characterCardImage,[\s\S]*?width:var\(--board-art-width\); height:var\(--board-art-height\)/);
  assert.match(gameScreenCss,/\.bakuGearZone \{ position:absolute; inset:0; z-index:1/);
  assert.match(gameScreenCss,/\.bakuGearCard \{[^}]*var\(--gear-stagger\)[^}]*pointer-events:auto/);
  assert.doesNotMatch(bakuGearCss,/clip-path/);
  assert.match(gameScreenCss,/\.characterCardZone \{ z-index:2/);
  assert.match(gameScreen, /const offsets = gearOffsets\(gear.length\)/);
  assert.match(gameScreen, /"--gear-stagger":\s*`calc\(var\(--board-card-width\) \* \$\{offsets\[index\]\}\)`/);
  for(const count of [1,2,3,8,20]){
    const offsets=gearOffsets(count);
    assert.equal(offsets.length,count);
    assert.equal(offsets[0],.18);
    assert.ok(offsets.every((offset,i)=>offset<=.420000001&&(i===0||offset>offsets[i-1])));
  }
  assert.match(heldCoreCss, /\.characterCardSlot\s*\{[^}]*grid-template-rows:\s*var\(--board-core-height\) var\(--board-card-height\) var\(--board-gear-reserve\)/);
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

test("the discard counter uses the shared in-zone position and remains visible above artwork",()=>{
  assert.match(gameScreenCss,/\.zoneCount \{ right:2px; bottom:2px;/);
  assert.match(gameScreenCss,/\.cardStackZone\[data-zone-kind=discard-pile\] \.zoneCount\{z-index:30\}/);
  assert.doesNotMatch(discardOrientationCss,/\[data-zone-kind="discard-pile"\]\s*\{[^}]*overflow:\s*hidden/);
});

test("physical and readable artwork consumers retain their respective orientation",()=>{
  const read=(name:string)=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
  const physical=read("components/gameplay/ResponsiveCardImage.tsx");
  assert.match(physical,/presentation\s*=\s*"physical"/);
  assert.match(physical,/presentation=\{presentation\}/);
  assert.match(read("components/gameplay/CardDragInteractionLayer.tsx"),/<ResponsiveCardImage[^>]*cardType=/);
  assert.match(read("components/gameplay/animation/GameplayAnimationProvider.tsx"),/<ResponsiveCardImage[^>]*cardType=\{face.type\}/);
  assert.match(read("components/gameplay/TieBreakLayer.tsx"),/cardType=\{card.type\} presentation="physical"/);
  assert.match(read("components/gameplay/GameplayPreviewArtwork.tsx"),/presentation="landscape"/);
  assert.match(read("components/gameplay/CardZoneBrowser.tsx"),/presentation="readable"/);
  assert.match(read("components/cards/ResponsiveCardImage.tsx"),/presentation="readable"/);
  assert.match(read("components/cards/CardToken.tsx"),/presentation="crop"/);
});
