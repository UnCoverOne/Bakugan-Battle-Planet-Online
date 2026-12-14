import assert from "node:assert/strict";
import test from "node:test";
import { BOARD_ZONE, PORTRAIT_BOARD_ZONE, boardStackPositions, gearOffsets, deckOffsets } from "../components/gameplay/boardZoneGeometry";
test("approved zone proportions",()=>{
 for(const zone of [BOARD_ZONE,PORTRAIT_BOARD_ZONE]){
  assert.equal(zone.wide,2+zone.gap);
  assert.ok(Math.abs(zone.artworkWidth*1.4-zone.artworkHeight)<1e-9);
 }
});
test("stack footprints fit for upright and tapped cards",()=>{
 for(const zone of [BOARD_ZONE,PORTRAIT_BOARD_ZONE])for(let n=1;n<=40;n++)for(const pattern of [Array(n).fill(false),Array(n).fill(true),Array.from({length:n},(_,i)=>i%2===0)]){
  const pos=boardStackPositions(pattern,zone);
  assert.equal(pos.length,n);
  for(let i=0;i<n;i++){const center=pos[i]/100*zone.wide+zone.artworkWidth/2;const half=(pattern[i]?zone.artworkHeight:zone.artworkWidth)/2;assert.ok(center-half>=-1e-9);assert.ok(center+half<=zone.wide+1e-9);}
 }
});
test("deck and gear spread remain bounded",()=>{
 for(let n=1;n<=40;n++){assert.ok(gearOffsets(n).every(x=>x<=BOARD_ZONE.gearReserve+1e-9));assert.ok(deckOffsets(n).every(x=>Math.abs(x)<=.04));}
});
