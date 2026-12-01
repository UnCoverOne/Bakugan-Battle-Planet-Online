import assert from "node:assert/strict";
import test from "node:test";
import { BOARD_ZONE, boardStackPositions, gearOffsets, deckOffsets } from "../components/game-screen-v2/boardZoneGeometry";
test("approved zone proportions",()=>{
 assert.equal(BOARD_ZONE.wide,2+BOARD_ZONE.gap);
 assert.equal(BOARD_ZONE.artworkWidth*1.4,BOARD_ZONE.artworkHeight);
});
test("stack footprints fit for upright and tapped cards",()=>{
 for(let n=1;n<=40;n++)for(const pattern of [Array(n).fill(false),Array(n).fill(true),Array.from({length:n},(_,i)=>i%2===0)]){
  const pos=boardStackPositions(pattern);
  assert.equal(pos.length,n);
  for(let i=0;i<n;i++){const center=pos[i]/100*BOARD_ZONE.wide+BOARD_ZONE.artworkWidth/2;const half=(pattern[i]?BOARD_ZONE.artworkHeight:BOARD_ZONE.artworkWidth)/2;assert.ok(center-half>=0);assert.ok(center+half<=BOARD_ZONE.wide);}
 }
});
test("deck and gear spread remain bounded",()=>{
 for(let n=1;n<=40;n++){assert.ok(gearOffsets(n).every(x=>x<=BOARD_ZONE.gearReserve+1e-9));assert.ok(deckOffsets(n).every(x=>Math.abs(x)<=.04));}
});
