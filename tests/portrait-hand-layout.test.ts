import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {boundedHandFanGeometry,handCardLayout,handFanRenderedWidth,handFanSpanDegrees,portraitHandCardWidth,portraitHandEdgeGap} from "../components/gameplay/cardHandState";

test("portrait hand preference increases with width while retaining the existing vertical cap",()=>{
  for(const [width,preferred] of [[320,76],[360,76],[390,78],[430,86],[600,100],[760,100]]){
    assert.equal(portraitHandCardWidth(width,180),preferred);
    const shortLane=90;
    assert.equal(portraitHandCardWidth(width,shortLane),(shortLane-8)/1.43);
    assert.ok(portraitHandEdgeGap(width)>=6&&portraitHandEdgeGap(width)<=8);
  }
  assert.equal(portraitHandCardWidth(390,8),1);
});

test("portrait fan uses the solved span without resizing cards or exceeding the lane",()=>{
  for(const width of [320,360,390,430,600,760])for(const lane of [65,90,120,180])for(let count=1;count<=20;count++){
    const cardWidth=portraitHandCardWidth(width,lane);
    const safeWidth=width-2*portraitHandEdgeGap(width);
    const fan=boundedHandFanGeometry({cardCount:count,safeWidth,desiredCardWidth:cardWidth,radiusRatio:5.4,renderedWidthScale:1.4});
    const cards=handCardLayout(count,fan.spanDegrees);
    const actualSpan=cards.at(-1)!.rotationDegrees-cards[0].rotationDegrees;
    assert.equal(fan.cardWidth,cardWidth);
    assert.ok(Math.abs(actualSpan-fan.spanDegrees)<1e-8);
    assert.ok(Math.abs(handFanRenderedWidth(cardWidth,fan.fanRadius,actualSpan)-fan.renderedWidth)<1e-7);
    assert.ok(fan.renderedWidth<=safeWidth+1e-7);
    assert.ok(actualSpan<=42);
  }
  const expanded=boundedHandFanGeometry({cardCount:2,safeWidth:400,desiredCardWidth:76,radiusRatio:5.4,renderedWidthScale:1.4});
  assert.ok(expanded.spanDegrees>handFanSpanDegrees(2));
  assert.equal(handCardLayout(2,expanded.spanDegrees)[1].rotationDegrees,expanded.spanDegrees/2);
});

test("ordinary fans retain their natural span or compress to the corridor",()=>{
  for(let count=1;count<=20;count++)for(const safeWidth of [250,500,1200]){
    const fan=boundedHandFanGeometry({cardCount:count,safeWidth,desiredCardWidth:100,radiusRatio:8.35});
    assert.ok(fan.spanDegrees<=handFanSpanDegrees(count)+1e-8);
    assert.ok(fan.renderedWidth<=safeWidth+1e-7);
  }
});

test("portrait card and fan sizing use measured bounds without changing anchors or hover lift",()=>{
  const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const view=read("components/gameplay/CardHandLayer.tsx"),css=read("components/gameplay/CardHandLayer.module.css");
  assert.match(view,/portraitHandCardWidth\(width, handLane\)/);
  assert.match(view,/portraitHandEdgeGap\(playRect.width\)/);
  assert.match(view,/playRect.bottom - characterArea.getBoundingClientRect\(\).bottom/);
  assert.match(view,/left: bounds.centerX/);
  assert.match(view,/width: bounds.safeWidth/);
  assert.doesNotMatch(css,/width: 96vw !important|left: 50% !important/);
  assert.match(css,/aspect-ratio: 5 \/ 7/);
  assert.match(css,/translateY\(calc\(0px - var\(--hand-hover-lift\)\)\)/);
});
