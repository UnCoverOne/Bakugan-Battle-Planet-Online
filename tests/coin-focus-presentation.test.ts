import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {COIN_FACES, COIN_FLIP_ANIMATION_MS, coinFlipDuration, coinFlipPose, liveCoinElapsed, openingCoinAssignments} from "../components/gameplay/coinFlipPresentationState";
import {FOCUS_OPACITY, FOCUS_FADE_IN_MS, FOCUS_FADE_OUT_MS, GameplayFocusLeases} from "../components/gameplay/gameplayFocusState";
import {AnimationScheduler} from "../components/gameplay/animation/core/scheduler";

test("one coin lands on the authoritative symbol, with a settled reduced-motion pose", () => {
  assert.equal(COIN_FACES.heads.symbol, "B-Power");
  assert.equal(COIN_FACES.tails.symbol, "Damage");
  assert.equal(coinFlipPose("heads", 0).revealed, false);
  assert.equal(coinFlipPose("heads", 2599).revealed, false);
  assert.match(coinFlipPose("heads", COIN_FLIP_ANIMATION_MS).transform, /rotateX\(1800deg\)/);
  assert.match(coinFlipPose("tails", COIN_FLIP_ANIMATION_MS).transform, /rotateX\(1980deg\)/);
  assert.deepEqual(coinFlipPose("tails", 0, true), coinFlipPose("tails", COIN_FLIP_ANIMATION_MS));
  assert.equal(coinFlipPose("heads", Number.NaN).revealed, true);
});
test("live reconnect seeds elapsed time without replaying an already settled toss", () => {
  const flip = {id:"opening", result:"heads" as const, createdAt:1000, resolveAt:3500};
  assert.equal(coinFlipDuration(flip), 2500);
  assert.equal(liveCoinElapsed(flip, 900), 0);
  assert.equal(liveCoinElapsed(flip, 1900), 900);
  assert.equal(liveCoinElapsed(flip, 9000), 2500);
  assert.equal(coinFlipPose(flip.result, liveCoinElapsed(flip, 9000), false, coinFlipDuration(flip)).revealed, true);
});
test("opening assignments are text-only, seat-stable and include both names", () => {
  const assignments = openingCoinAssignments({heads:"a", tails:"b"}, [{id:"b",name:"Beta"},{id:"a",name:"Alpha"}]);
  assert.deepEqual(assignments.map(({label,symbol,name})=>[label,symbol,name]), [["Heads","B-Power","Alpha"],["Tails","Damage","Beta"]]);
});
test("focus leases use the strongest level, release exactly once and clear independently", () => {
  const changes:number[]=[];
  const leases = new GameplayFocusLeases(value => changes.push(value));
  const other = new GameplayFocusLeases(()=>undefined);
  const subtle = leases.acquire("phase", "subtle");
  const standard = leases.acquire("coin", "standard");
  const strong = leases.acquire("win", "strong");
  const same = leases.acquire("another", "standard");
  assert.equal(leases.opacity, FOCUS_OPACITY.strong);
  assert.equal(other.opacity, 0);
  strong(); strong(); standard();
  assert.equal(leases.opacity, FOCUS_OPACITY.standard);
  same(); subtle(); leases.clear();
  assert.deepEqual(changes,[FOCUS_OPACITY.subtle,FOCUS_OPACITY.standard,FOCUS_OPACITY.strong,FOCUS_OPACITY.standard,FOCUS_OPACITY.subtle,0]);
  const release = leases.acquire("coin", "standard");
  leases.clear(); release();
  assert.equal(leases.opacity, 0);
  assert.equal(FOCUS_FADE_IN_MS,150); assert.equal(FOCUS_FADE_OUT_MS,180);
});
test("coin toss and hold use logical elapsed time across replay pause and rate changes", () => {
  const scheduler = new AnimationScheduler<string>();
  let settled=0;
  scheduler.advance(0);
  scheduler.add({id:"coin",resource:"gameplay:coin-flip",duration:2200,payload:"coin",settle:()=>settled++});
  scheduler.advance(700);
  scheduler.setPaused(true,700);
  scheduler.advance(2000);
  assert.equal(scheduler.frames()[0].progress,700/2200);
  scheduler.setPaused(false,2000); scheduler.setRate(2,2000);
  scheduler.advance(2500);
  assert.equal(coinFlipPose("tails",scheduler.frames()[0].progress*2200, false, 2200).revealed,true);
  assert.equal(settled,0);
  scheduler.advance(2750); scheduler.cancelAll();
  assert.equal(settled,1);
});
test("visual focus is scoped and pointer-through; replay never submits live acknowledgements", () => {
  const focus=readFileSync("components/gameplay/GameplayFocusLayer.tsx","utf8");
  const css=readFileSync("components/gameplay/GameplayFocusLayer.module.css","utf8");
  const coin=readFileSync("components/gameplay/CoinFlipLayer.tsx","utf8");
  const coinCss=readFileSync("components/gameplay/CoinFlipLayer.module.css","utf8");
  const screen=readFileSync("components/gameplay/GameScreen.tsx","utf8");
  const replay=readFileSync("components/replay/ReplayBattlefield.tsx","utf8");
  const theatre=readFileSync("components/replay/ReplayTheatre.tsx","utf8");
  assert.doesNotMatch(focus,/showModal|aria-modal|<dialog/);
  assert.match(css,/\.scrim[\s\S]*?pointer-events: none/);
  assert.match(css,/\.foreground[\s\S]*?pointer-events: none/);
  assert.match(focus,/createPortal\(<div ref=\{scrim\}[\s\S]*?, surface\)/);
  assert.match(screen,/ref=\{registerFocusSurface\}[^>]*data-gameplay-surface/);
  assert.match(coin,/dispatchPresentation\(runtime,coinDefinition/);
  assert.doesNotMatch(coinCss,/@keyframes|animation:/);
  assert.match(coin,/if \(mode !== "live" \|\| !onComplete\) return/);
  assert.match(replay,/<CoinFlipLayer[^>]*mode="replay"/);
  assert.match(theatre,/onBlockingChange=\{handlePresentationBlocking\}/);
});

test("silver coin holds, lifts in place, and settles deterministically", () => {
  assert.deepEqual(coinFlipPose("heads", 0), coinFlipPose("tails", 800));
  assert.equal(coinFlipPose("heads", 1550).scale, 1.6);
  assert.equal(coinFlipPose("tails", 2300).rotation, 1980);
  assert.equal(coinFlipPose("heads", 2600).scale, 1);
  assert.equal(coinFlipPose("heads", 2600).revealed, true);
  assert.doesNotMatch(coinFlipPose("heads", 1550).transform, /translate/);
});
